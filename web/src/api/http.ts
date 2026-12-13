import type { ApiFocus, AppBloquee, CorpsDecalageSuite, CorpsDeplacement, ReponseConnecteurs, ReponseEngagements, ReponseGroupes, ReponseHistorique, SemaineDeSommeil, StatutAppareil, UsageClaudeCode } from './contrat';
import { ErreurFocus, estCorpsErreur } from './erreur';
import { prixNet } from './prix';
import {
  type PrixFil,
  type StatutFil,
  type TachesFil,
  corpsExceptionVersFil,
  prixDepuisFil,
  statutDepuisFil,
  tachesDepuisFil,
} from './fil';

interface BlocageFil {
  app: { id: string; nom: string } | null;
}

const REQUETES_PARALLELES = 4;

/**
 * 503 sur une lecture (12/12) : sur l'offre gratuite de Workers, Cloudflare coupe un calcul qui
 * dépasse son temps (« exceeded CPU ») et répond 503. Ce n'est pas une panne : le même appel passe
 * le plus souvent quelques instants après (résultat gardé 60 s une fois calculé). La page réessaie
 * donc d'elle-même, à ces intervalles, avant de montrer une erreur. Seules les lectures (GET) sont
 * rejouées : une écriture coupée a peut-être déjà été enregistrée.
 */
export const ATTENTES_APRES_503_MS = [500, 1500, 3000];
const patienter = (ms: number) => new Promise<void>((suite) => setTimeout(suite, ms));

type Methode = 'GET' | 'POST' | 'PUT';

/**
 * Client réel. `base` vide = même origine que la web app (le Worker sert les deux).
 * `jeton` null : pas d'en-tête Authorization ; l'API identifie alors l'utilisateur par le cookie
 * Cloudflare Access (en ligne) ou par l'utilisateur local (essai local).
 */
/** L'API lit un corps à plat : `type: 'deplace'`, les champs du déplacement, puis `raison`. */
function deplacementVersFil({ friction, ...champs }: CorpsDeplacement): Record<string, unknown> {
  return { type: 'deplace', ...champs, ...(friction?.raison !== undefined ? { raison: friction.raison } : {}) };
}

/** `type: 'decale_suite'` : mêmes champs à plat, puis `raison`. */
function decalageSuiteVersFil({ friction, ...champs }: CorpsDecalageSuite): Record<string, unknown> {
  return { type: 'decale_suite', ...champs, ...(friction?.raison !== undefined ? { raison: friction.raison } : {}) };
}

export function creerApiHttp(jeton: string | null, base = '', recuperer: typeof fetch = fetch, attendre: (ms: number) => Promise<void> = patienter): ApiFocus {
  async function requete<T>(methode: Methode, chemin: string, corps?: unknown): Promise<T> {
    const entetes: Record<string, string> = jeton ? { Authorization: `Bearer ${jeton}` } : {};
    if (corps !== undefined) entetes['Content-Type'] = 'application/json';

    let reponse: Response;
    for (let essai = 0; ; essai++) {
      try {
        reponse = await recuperer(base + chemin, {
          method: methode,
          headers: entetes,
          // Cookie CF_Authorization envoyé avec chaque appel (même origine).
          credentials: 'same-origin',
          body: corps === undefined ? undefined : JSON.stringify(corps),
        });
      } catch {
        throw new ErreurFocus('reseau', 'API injoignable. Vérifiez la connexion.');
      }
      const attente = ATTENTES_APRES_503_MS[essai];
      if (reponse.status !== 503 || methode !== 'GET' || attente === undefined) break;
      await attendre(attente);
    }

    const texte = await reponse.text();
    let donnees: unknown = null;
    if (texte) {
      try {
        donnees = JSON.parse(texte);
      } catch {
        donnees = null;
      }
    }

    if (!reponse.ok) {
      if (estCorpsErreur(donnees)) throw new ErreurFocus(donnees.erreur, donnees.message, reponse.status);
      // Toujours 503 après les nouveaux essais : dire ce qui se passe, la page relit d'elle-même ensuite.
      if (reponse.status === 503) throw new ErreurFocus('http_503', 'Le serveur est surchargé pour l’instant (503). La page réessaie toute seule.', 503);
      throw new ErreurFocus(`http_${reponse.status}`, `Erreur HTTP ${reponse.status}.`, reponse.status);
    }
    return donnees as T;
  }

  const id = encodeURIComponent;

  /**
   * /v1/statut ne donne que les domaines (ou identifiants iPhone) bloqués ; l'app de chacun se
   * retrouve par /v1/blocage. Les cibles d'une app déjà trouvée sont quand même interrogées :
   * l'API ne dit pas quels autres domaines elle couvre.
   */
  async function appsBloquees(appareil: StatutAppareil): Promise<AppBloquee[]> {
    if (appareil.apps_bloquees) return appareil.apps_bloquees;
    const actions = appareil.actions;
    if (!actions) return [];
    const iphone = 'bloquer_apps' in actions;
    const cibles = iphone ? actions.bloquer_apps : actions.bloquer_domaines;
    const parId = new Map<string, AppBloquee>();
    let suivante = 0;
    async function travailleur() {
      while (suivante < cibles.length) {
        const cible = cibles[suivante++]!;
        const parametre = iphone ? 'bundle' : 'domaine';
        const r = await requete<BlocageFil>(
          'GET',
          `/v1/blocage?appareil=${id(appareil.appareil)}&${parametre}=${id(cible)}`,
        );
        if (!r.app) continue;
        const app = parId.get(r.app.id) ?? { id: r.app.id, nom: r.app.nom, domaines: [] };
        if (!iphone) app.domaines.push(cible);
        parId.set(app.id, app);
      }
    }
    await Promise.all(Array.from({ length: Math.min(REQUETES_PARALLELES, cibles.length) }, travailleur));
    return [...parId.values()].sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  }

  return {
    statut: async () => statutDepuisFil(await requete<StatutFil>('GET', '/v1/statut')),
    // Même corps que GET /v1/statut, donc même conversion.
    synchroniser: (source) => requete<{ source: string; fait: boolean; motif?: string }>('POST', `/v1/synchroniser/${source}`),
    actualiser: async () => statutDepuisFil(await requete<StatutFil>('POST', '/v1/actualiser')),
    taches: async () => tachesDepuisFil(await requete<TachesFil>('GET', '/v1/taches')),
    appsBloquees,
    ouvrirSession: async (corps) => {
      await requete('POST', '/v1/sessions', corps);
    },
    ajouterApp: async (sessionId, app) => {
      await requete('POST', `/v1/sessions/${id(sessionId)}/apps`, { app });
    },
    repondre: async (sessionId, corps) => {
      await requete('POST', `/v1/sessions/${id(sessionId)}/reponse`, corps);
    },
    fermerSession: async (sessionId) => {
      await requete('POST', `/v1/sessions/${id(sessionId)}/fermer`);
    },
    prixException: async (corps) =>
      prixDepuisFil((await requete<{ prix: PrixFil }>('POST', '/v1/exceptions/prix', corpsExceptionVersFil(corps))).prix),
    enregistrerException: async (corps) => {
      await requete('POST', '/v1/exceptions', corpsExceptionVersFil(corps));
    },
    prixDeplacement: async (corps) => {
      const r = await requete<{ prix: PrixFil; prix_ajout: PrixFil }>('POST', '/v1/exceptions/prix', deplacementVersFil(corps));
      return { retrait: prixDepuisFil(r.prix), ajout: prixDepuisFil(r.prix_ajout) };
    },
    deplacer: async (corps) => {
      await requete('POST', '/v1/exceptions', deplacementVersFil(corps));
    },
    prixDecalageSuite: async (corps) => {
      const r = await requete<{ prix: PrixFil; prix_ajout: PrixFil }>('POST', '/v1/exceptions/prix', decalageSuiteVersFil(corps));
      return prixNet(prixDepuisFil(r.prix), prixDepuisFil(r.prix_ajout));
    },
    decalerSuite: async (corps) => {
      await requete('POST', '/v1/exceptions', decalageSuiteVersFil(corps));
    },
    engagements: (mois) => requete<ReponseEngagements>('GET', `/v1/engagements${mois ? `?mois=${id(mois)}` : ''}`),
    historiqueSessions: (jours = 7) => requete<ReponseHistorique>('GET', `/v1/sessions/historique?jours=${jours}`),
    usageClaudeCode: (debut) => requete<UsageClaudeCode>('GET', `/v1/claude-code/usage${debut ? `?debut=${debut}` : ''}`),
    semaineSommeil: (debut) => requete<SemaineDeSommeil>('GET', `/v1/sommeil/semaine?debut=${debut}`),
    etiquettesTodoist: () => requete<{ connecte: boolean; etiquettes: string[] }>('GET', '/v1/todoist/etiquettes'),
    groupesApps: () => requete<ReponseGroupes>('GET', '/v1/sessions/groupes'),
    enregistrerGroupesApps: (groupes) => requete<ReponseGroupes>('PUT', '/v1/sessions/groupes', { groupes }),
    choisirIcone: async (engagement, icone) => {
      await requete('POST', '/v1/engagements/icone', { engagement, icone });
    },
    connecteurs: () => requete<ReponseConnecteurs>('GET', '/v1/connecteurs'),
    connecterGoogle: () => requete<{ url: string }>('POST', '/v1/connecteurs/google/connecter'),
    deconnecterGoogle: () => requete<{ revoque: boolean }>('POST', '/v1/connecteurs/google/deconnecter'),
  };
}
