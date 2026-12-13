// Temps d'activité de Claude Code (13/12). Décision de Frédéric : Claude Code « ne doit pas se
// compter dans les sessions car de toute façon ça ouvre rien », son usage se voit à part, par
// semaine. La source est locale : un collecteur du PC lit les transcriptions (tous ses comptes) et
// envoie des intervalles, comme la montre envoie des nuits. Rangés dans `mesures` (type
// `activite`, source `claude_code`) ; rien du contenu des conversations n'arrive ici.
import { lundiDe } from '../../core/src/dette';
import { chargerContexte } from './contexte';
import type { Dependances, JetonAuthentifie } from './env';
import { requeteInvalide } from './erreurs';
import { ajouterJours, dateLocale, debutJourLocal, estInstant, versInstant } from './temps';
import type { Corps } from './validation';

export const INTERVALLES_PAR_ENVOI = 500;
/** Un intervalle plus long qu'une journée n'est pas une conversation suivie : refusé. */
const DUREE_MAX_MS = 24 * 3600_000;
/** Un message seul compte une minute : le temps de l'écrire et de lire la réponse. */
const QUEUE_MS = 60_000;
export const SEMAINES_D_USAGE = 26;

interface Intervalle {
  conversation: string;
  profil: string;
  dossier: string;
  debut: string;
  fin: string;
  messages: number;
}

function lireIntervalle(brut: unknown, i: number, maintenant: number): Intervalle {
  const refus = (quoi: string) => requeteInvalide(`intervalles[${i}] : ${quoi}.`, { champ: 'intervalles' });
  if (typeof brut !== 'object' || brut === null) throw refus('objet attendu');
  const o = brut as Record<string, unknown>;
  const texte = (cle: string, max: number, vide = false) => {
    const v = o[cle];
    if (typeof v !== 'string' || v.length > max || (!vide && v.trim() === '')) throw refus(`« ${cle} » : texte de ${max} caractères au plus`);
    return v;
  };
  const { debut, fin, messages } = o;
  if (!estInstant(debut) || !estInstant(fin)) throw refus('« debut » et « fin » : instants ISO 8601');
  const d = Date.parse(debut);
  const f = Date.parse(fin);
  if (f < d || f - d > DUREE_MAX_MS || f > maintenant + 10 * 60_000) throw refus('fin avant le début, intervalle de plus de 24 h, ou dans le futur');
  if (typeof messages !== 'number' || !Number.isInteger(messages) || messages < 0 || messages > 100_000) throw refus('« messages » : entier positif');
  return { conversation: texte('conversation', 100), profil: texte('profil', 60), dossier: texte('dossier', 400, true), debut: versInstant(new Date(d)), fin: versInstant(new Date(f)), messages };
}

/**
 * POST /v1/claude-code/activite { intervalles }. Idempotent : la clé est la conversation et le
 * début de l'intervalle ; un intervalle qui s'allonge (la conversation continue) met à jour sa fin.
 */
export async function enregistrerActiviteClaude(deps: Dependances, db: D1Database, jeton: JetonAuthentifie, corps: Corps) {
  const liste = corps.intervalles;
  if (!Array.isArray(liste) || liste.length > INTERVALLES_PAR_ENVOI) {
    throw requeteInvalide(`Champ « intervalles » : liste de ${INTERVALLES_PAR_ENVOI} éléments au plus.`, { champ: 'intervalles' });
  }
  const maintenant = deps.maintenant();
  const intervalles = liste.map((b, i) => lireIntervalle(b, i, maintenant.getTime()));
  if (intervalles.length === 0) return { recus: 0, ecrits: 0 };
  const recu = versInstant(maintenant);
  const resultats = await db.batch(
    intervalles.map((x) =>
      db
        .prepare(
          `INSERT INTO mesures (utilisateur, type, source, cle, debut, fin, valeur, details, recu_le)
           VALUES (?, 'activite', 'claude_code', ?, ?, ?, ?, ?, ?)
           ON CONFLICT (utilisateur, type, source, cle) DO UPDATE SET
             fin = excluded.fin, valeur = excluded.valeur, details = excluded.details, recu_le = excluded.recu_le
           WHERE mesures.fin IS NOT excluded.fin OR mesures.valeur IS NOT excluded.valeur OR mesures.details IS NOT excluded.details`,
        )
        .bind(jeton.utilisateur, `${x.conversation}@${x.debut}`, x.debut, x.fin, x.messages, JSON.stringify({ profil: x.profil, dossier: x.dossier }), recu),
    ),
  );
  return { recus: intervalles.length, ecrits: resultats.filter((r) => (r.meta.changes ?? 0) > 0).length };
}

/** Durée (ms) de la réunion d'intervalles : deux conversations en même temps comptent une fois. */
export function dureeReunie(intervalles: (readonly [number, number])[]): number {
  const tries = intervalles.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  let total = 0;
  let courant: [number, number] | null = null;
  for (const [a, b] of tries) {
    if (courant && a <= courant[1]) courant[1] = Math.max(courant[1], b);
    else {
      if (courant) total += courant[1] - courant[0];
      courant = [a, b];
    }
  }
  return courant ? total + courant[1] - courant[0] : total;
}

/** « /home/x/Documents/conversations/focus » → « conversations/focus » : assez pour se repérer. */
export function nomDuDossier(chemin: string): string {
  const morceaux = chemin.split('/').filter(Boolean);
  return morceaux.slice(-2).join('/') || '(sans dossier)';
}

/**
 * GET /v1/claude-code/usage?debut=AAAA-MM-JJ : l'usage d'une semaine (lundi → dimanche, la semaine
 * en cours par défaut). Par jour, par dossier et par compte ; chaque total réunit les intervalles
 * qui se chevauchent. `depuis` : la plus ancienne activité connue, pour ne pas remonter dans le vide.
 */
export async function usageClaude(deps: Dependances, db: D1Database, jeton: JetonAuthentifie, demande: string | undefined) {
  const maintenant = deps.maintenant();
  const { contexte } = await chargerContexte(db, jeton.utilisateur, maintenant);
  const fuseau = deps.moteur.journeeCourante(contexte).fuseau;
  const aujourdhui = dateLocale(maintenant, fuseau);
  const courante = lundiDe(aujourdhui);
  const debut = demande ?? courante;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(debut) || Number.isNaN(Date.parse(`${debut}T00:00:00Z`)) || lundiDe(debut) !== debut || debut > courante || debut < ajouterJours(courante, -7 * SEMAINES_D_USAGE)) {
    throw requeteInvalide('Paramètre « debut » : le lundi (AAAA-MM-JJ) d’une semaine commencée.', { champ: 'debut' });
  }
  const bornes = Array.from({ length: 8 }, (_, i) => debutJourLocal(ajouterJours(debut, i), fuseau).getTime());
  const [lignes, premiere] = await Promise.all([
    db
      .prepare(
        `SELECT debut, fin, valeur, details FROM mesures
         WHERE utilisateur = ? AND type = 'activite' AND source = 'claude_code' AND fin >= ? AND debut < ? ORDER BY debut`,
      )
      .bind(jeton.utilisateur, versInstant(new Date(bornes[0]! - QUEUE_MS)), versInstant(new Date(bornes[7]!)))
      .all<{ debut: string; fin: string; valeur: number | null; details: string | null }>(),
    db.prepare(`SELECT MIN(debut) AS depuis FROM mesures WHERE utilisateur = ? AND type = 'activite' AND source = 'claude_code'`).bind(jeton.utilisateur).first<{ depuis: string | null }>(),
  ]);
  const fin = Math.min(bornes[7]!, maintenant.getTime());
  const activites = lignes.results.map((l) => {
    let details: { profil?: unknown; dossier?: unknown } = {};
    try {
      details = JSON.parse(l.details ?? '{}') as typeof details;
    } catch {
      // Détails illisibles : l'intervalle compte, sans dossier ni compte.
    }
    return {
      a: Date.parse(l.debut),
      b: Math.min(Date.parse(l.fin) + QUEUE_MS, fin),
      messages: l.valeur ?? 0,
      profil: typeof details.profil === 'string' ? details.profil : '?',
      dossier: typeof details.dossier === 'string' ? nomDuDossier(details.dossier) : '(sans dossier)',
    };
  });
  const minutes = (ms: number) => Math.round(ms / 60_000);
  const dans = (x: { a: number; b: number }, de: number, a: number) => [Math.max(x.a, de), Math.min(x.b, a)] as const;
  const jours = Array.from({ length: 7 }, (_, i) => {
    const [de, a] = [bornes[i]!, bornes[i + 1]!];
    return {
      date: ajouterJours(debut, i),
      minutes: minutes(dureeReunie(activites.map((x) => dans(x, de, a)))),
      messages: activites.filter((x) => x.a >= de && x.a < a).reduce((t, x) => t + x.messages, 0),
    };
  });
  const groupes = (cle: 'dossier' | 'profil') => {
    const par = new Map<string, (readonly [number, number])[]>();
    for (const x of activites) par.set(x[cle], [...(par.get(x[cle]) ?? []), dans(x, bornes[0]!, bornes[7]!)]);
    return [...par.entries()].map(([nom, liste]) => ({ nom, minutes: minutes(dureeReunie(liste)) })).filter((g) => g.minutes > 0).sort((x, y) => y.minutes - x.minutes);
  };
  return {
    debut,
    fin: ajouterJours(debut, 6),
    fuseau,
    aujourdhui,
    /** Total réuni de la semaine : une minute partagée par deux conversations compte une fois. */
    total_min: minutes(dureeReunie(activites.map((x) => dans(x, bornes[0]!, bornes[7]!)))),
    messages: jours.reduce((t, j) => t + j.messages, 0),
    jours,
    par_dossier: groupes('dossier').slice(0, 8),
    par_profil: groupes('profil'),
    /** Faux : pas de semaine plus ancienne avec des données. */
    precedente_consultable: premiere?.depuis ? Date.parse(premiere.depuis) < bornes[0]! : false,
    derniere_activite: activites.length > 0 ? versInstant(new Date(Math.max(...activites.map((x) => x.b - QUEUE_MS)))) : null,
  };
}
