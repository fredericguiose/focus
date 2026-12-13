// Page affichée à la place d'un site bloqué : quelle app, quel mode, jusqu'à quand, pourquoi, puis
// les actions (ouvrir une session si le mode l'autorise, réessayer).
import { echeanceLisible, infoMode, initiale, raisonDetaillee } from './affichage.js';
import {
  ErreurApi,
  type Reglages,
  type ReponseRafraichir,
  type TacheSession,
  appeler,
  demanderBlocage,
  lireReglages,
  rafraichirPlanning,
  reveillerClientPc,
  versErreurApi,
} from './commun.js';
import { etatRaison, raisonMinimale } from './regles.js';

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const titre = element<HTMLHeadingElement>('titre');
const sousTitre = element<HTMLParagraphElement>('sous-titre');
const pastilleMode = element<HTMLSpanElement>('mode');
const zonePourquoi = element<HTMLDivElement>('pourquoi');
const zoneErreur = element<HTMLDivElement>('erreur');
const zoneInfo = element<HTMLDivElement>('info');
const boutonReessayer = element<HTMLButtonElement>('reessayer');
const sectionSession = element<HTMLElement>('session');
const aideSession = element<HTMLParagraphElement>('session-aide');
const listeTaches = element<HTMLDivElement>('taches');
const boutonOuvrir = element<HTMLButtonElement>('ouvrir');
const zoneSucces = element<HTMLDivElement>('succes');
const zoneRaison = element<HTMLDivElement>('raison-zone');
const libelleRaison = element<HTMLLabelElement>('raison-libelle');
const champRaison = element<HTMLTextAreaElement>('raison');
const compteRaison = element<HTMLSpanElement>('raison-compte');

/** Seules les adresses web sont rouvertes : jamais un `javascript:` venu de l'URL de la page. */
function urlDOrigine(): URL | null {
  const brute = new URLSearchParams(location.search).get('url');
  if (!brute) return null;
  try {
    const url = new URL(brute);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

function message(zone: HTMLElement, texte: string | null, code?: string) {
  zone.hidden = texte === null;
  zone.replaceChildren();
  if (texte === null) return;
  const corps = document.createElement('div');
  corps.className = 'corps';
  const t = document.createElement('span');
  t.textContent = texte;
  corps.append(t);
  if (code) {
    const c = document.createElement('code');
    c.textContent = code;
    corps.append(c);
  }
  zone.append(corps);
}

const afficherErreur = (e: ErreurApi | null) => message(zoneErreur, e ? e.message : null, e?.erreur);

// ─── Logo de l'app ──────────────────────────────────────────────────────────────────────────

/**
 * Icône du site depuis le cache de Chrome (API `_favicon`, permission `favicon`) : aucune requête
 * réseau, aucun service tiers. Chrome renvoie un globe générique quand il n'a rien : on le
 * reconnaît en le comparant à l'icône d'une adresse qui ne peut pas être en cache.
 */
async function afficherLogo(url: URL, nom: string) {
  const lettre = element<HTMLSpanElement>('lettre');
  lettre.textContent = initiale(nom);
  const favicon = (page: string) => {
    const u = new URL(chrome.runtime.getURL('/_favicon/'));
    u.searchParams.set('pageUrl', page);
    u.searchParams.set('size', '64');
    return u.href;
  };
  const octets = async (u: string) => new Uint8Array(await (await fetch(u)).arrayBuffer());
  try {
    const generique = await octets(favicon('https://focus-sans-icone.invalid/'));
    for (const page of [url.href, `${url.origin}/`]) {
      const lien = favicon(page);
      const icone = await octets(lien);
      if (icone.length === 0 || (icone.length === generique.length && icone.every((o, i) => o === generique[i]))) continue;
      const img = element<HTMLImageElement>('logo');
      img.src = lien;
      img.hidden = false;
      lettre.hidden = true;
      return;
    }
  } catch {
    // Pas d'icône : l'initiale reste.
  }
}

// ─── Mode, échéance, raison ─────────────────────────────────────────────────────────────────

function afficherMode(mode: string | null, jusqua: string | null) {
  if (!mode) {
    pastilleMode.hidden = true;
    return;
  }
  const info = infoMode(mode);
  pastilleMode.dataset.famille = info.famille;
  pastilleMode.replaceChildren(info.libelle);
  if (jusqua) {
    const fin = document.createElement('span');
    fin.className = 'jusqua';
    fin.textContent = `jusqu'à ${echeanceLisible(new Date(jusqua), new Date())}`;
    pastilleMode.append(fin);
  }
  pastilleMode.hidden = false;
}

function afficherRaison(raison: string | null) {
  const { objectif, manques } = raisonDetaillee(raison ?? '');
  zonePourquoi.hidden = manques.length === 0;
  element('pourquoi-titre').textContent = objectif ? `Pour passer en ${objectif}` : 'Pourquoi';
  const liste = element<HTMLUListElement>('manques');
  liste.classList.toggle('seul', manques.length === 1 && !objectif);
  liste.replaceChildren(
    ...manques.map((m) => {
      const li = document.createElement('li');
      li.textContent = m;
      return li;
    }),
  );
}

// ─── Session ────────────────────────────────────────────────────────────────────────────────

function afficherTaches(taches: TacheSession[], enSession: Map<string, string>, choisir: (id: string) => void) {
  listeTaches.replaceChildren();
  if (taches.length === 0) {
    const vide = document.createElement('p');
    vide.className = 'discret vide';
    vide.textContent = 'Aucune tâche du jour : pas de session possible.';
    listeTaches.append(vide);
    return;
  }
  const maintenant = Date.now();
  // Les tâches qui ont déjà une session ouverte d'abord : y ajouter l'app est le geste le plus courant.
  const triees = [...taches].sort((a, b) => Number(enSession.has(b.id)) - Number(enSession.has(a.id)));
  for (const t of triees) {
    const ouverte = enSession.has(t.id);
    const eligible = ouverte || Date.parse(t.eligible_le) <= maintenant;
    const ligne = document.createElement('label');
    if (!eligible) ligne.className = 'inactive';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'tache';
    radio.value = t.id;
    radio.disabled = !eligible;
    radio.addEventListener('change', () => choisir(t.id));
    const nom = document.createElement('span');
    nom.className = 'nom';
    nom.textContent = t.nom;
    const info = document.createElement('span');
    info.className = 'info';
    info.textContent = ouverte ? 'session en cours' : eligible ? t.priorite.toUpperCase() : `dès ${echeanceLisible(new Date(t.eligible_le), new Date())}`;
    ligne.append(radio, nom, info);
    listeTaches.append(ligne);
  }
}

/** Session ouverte sur cet appareil, par tâche, d'après le planning que garde le service worker. */
async function sessionsParTache(): Promise<Map<string, string>> {
  const resultat = new Map<string, string>();
  try {
    const lu = await chrome.storage.session.get('planning');
    const sessions = (lu.planning as { planning?: { sessions?: { id: string; tache?: { id: string } | null }[] } } | undefined)?.planning?.sessions ?? [];
    for (const s of sessions) if (s.tache) resultat.set(s.tache.id, s.id);
  } catch {
    // Planning illisible : tout s'ouvre comme une nouvelle session, l'API redirige vers l'ajout.
  }
  return resultat;
}

async function preparerSession(reglages: Reglages, app: { id: string; nom: string }, url: URL, domaine: string) {
  sectionSession.hidden = false;
  aideSession.textContent = `Débloque ${app.nom} le temps d'une tâche du jour. Une question viendra vérifier qu'elle avance.`;

  let tacheId: string | null = null;

  // Un seul bouton (12/12) : « Ouvrir la session », qui demande d'écrire pourquoi (à la place des
  // 10 s d'attente), ou « Ajouter à la session en cours » (gratuit, immédiat) quand la tâche
  // choisie a déjà une session sur cet appareil.
  const [{ taches, raison_min }, enSession] = await Promise.all([
    appeler<{ taches: TacheSession[]; raison_min?: number }>(reglages, 'GET', '/v1/taches'),
    sessionsParTache(),
  ]);
  const minimum = raisonMinimale(raison_min);
  const sessionChoisie = () => (tacheId ? (enSession.get(tacheId) ?? null) : null);
  libelleRaison.textContent = `Pourquoi ${app.nom} ?`;
  /** Le bouton s'ouvre quand une tâche est choisie et, pour une nouvelle session, que la raison suffit. */
  function mettreAJour() {
    const ajout = sessionChoisie() !== null;
    const raison = etatRaison(champRaison.value, minimum);
    zoneRaison.hidden = tacheId === null || ajout;
    compteRaison.textContent = raison.texte;
    compteRaison.classList.toggle('suffit', raison.suffit);
    boutonOuvrir.textContent = ajout ? `Ajouter ${app.nom} à la session en cours` : 'Ouvrir la session';
    boutonOuvrir.disabled = tacheId === null || (!ajout && !raison.suffit);
  }
  afficherTaches(taches, enSession, (id) => {
    tacheId = id;
    mettreAJour();
    if (!zoneRaison.hidden) champRaison.focus();
  });
  champRaison.addEventListener('input', mettreAJour);

  async function reussite(texte: string) {
    boutonOuvrir.disabled = true;
    champRaison.disabled = true;
    listeTaches.querySelectorAll('input').forEach((i) => (i.disabled = true));
    // Relire le planning tout de suite (l'extension cesse de rediriger) et demander au client PC
    // d'appliquer le sien sans attendre son prochain passage : la page se rouvre alors seule.
    message(zoneSucces, `${texte} Déblocage de ${app.nom}…`);
    const [r, applique] = await Promise.all([rafraichirPlanning(domaine), reveillerClientPc()]);
    const debloque = r.ok && r.bloque === false;
    if (debloque && applique) {
      location.replace(url.href);
      return;
    }
    message(zoneSucces, `${texte} ${debloque ? `${app.nom} est débloqué` : `${app.nom} sera débloqué`} : le PC l'applique dans la minute, puis « Réessayer ».`);
    boutonReessayer.classList.add('primaire');
  }

  async function ajouterALaSession(session: string) {
    await appeler(reglages, 'POST', `/v1/sessions/${encodeURIComponent(session)}/apps`, { app: app.id });
    await reussite(`${app.nom} ajouté à la session ouverte.`);
  }

  async function envoyer() {
    if (!tacheId) return;
    boutonOuvrir.disabled = true;
    try {
      try {
        await appeler(reglages, 'POST', '/v1/sessions', { appareil: reglages.appareil, tache_id: tacheId, apps: [app.id], raison: champRaison.value.trim() });
      } catch (e) {
        // Session déjà ouverte pour cette tâche (par Claude Code, la web app…) : l'ajout y est
        // gratuit, on le fait au lieu d'afficher une erreur et un second bouton (12/12).
        const erreur = versErreurApi(e);
        if (erreur.erreur !== 'session_deja_ouverte' || typeof erreur.details.session_id !== 'string') throw e;
        await ajouterALaSession(erreur.details.session_id);
        return;
      }
      await reussite('Session ouverte.');
    } catch (e) {
      afficherErreur(versErreurApi(e));
      mettreAJour();
    }
  }

  boutonOuvrir.addEventListener('click', () => {
    afficherErreur(null);
    const session = sessionChoisie();
    if (session) {
      boutonOuvrir.disabled = true;
      ajouterALaSession(session).catch((e: unknown) => {
        afficherErreur(versErreurApi(e));
        boutonOuvrir.disabled = false;
      });
      return;
    }
    void envoyer();
  });
}

// ─── Réessayer ──────────────────────────────────────────────────────────────────────────────

function brancherReessayer(url: URL | null, domaine: string) {
  boutonReessayer.addEventListener('click', async () => {
    if (!url) return;
    boutonReessayer.disabled = true;
    boutonReessayer.textContent = 'Vérification…';
    const r = await rafraichirPlanning(domaine);
    // Planning illisible : on retente la page ; la détection par erreur reprend la main si besoin.
    if (!r.ok || r.bloque !== true) {
      location.href = url.href;
      return;
    }
    afficherMode(r.mode, r.modeJusqua);
    message(zoneInfo, r.jusqua ? `Toujours bloqué, jusqu'à ${echeanceLisible(new Date(r.jusqua), new Date())}.` : 'Toujours bloqué.');
    boutonReessayer.disabled = false;
    boutonReessayer.textContent = 'Réessayer';
  });
}

// ─── Démarrage ──────────────────────────────────────────────────────────────────────────────

async function demarrer() {
  const url = urlDOrigine();
  const domaine = url?.hostname.toLowerCase() ?? '';
  brancherReessayer(url, domaine);
  if (!url) {
    titre.textContent = 'Adresse manquante';
    boutonReessayer.hidden = true;
    return;
  }
  const nomProvisoire = domaine.replace(/^www\./, '');
  titre.textContent = nomProvisoire;
  sousTitre.textContent = 'Vérification…';
  void afficherLogo(url, nomProvisoire);

  const reglages = await lireReglages();
  if (!reglages) {
    sousTitre.textContent = 'Extension non configurée';
    afficherErreur(new ErreurApi('non_configuree', "Renseignez l'adresse de l'API, le jeton et l'appareil dans les options de l'extension."));
    return;
  }

  const [planning, blocage] = await Promise.all([
    rafraichirPlanning(domaine),
    demanderBlocage(reglages, domaine).catch((e: unknown) => versErreurApi(e)),
  ]);
  const detail = blocage instanceof ErreurApi ? null : blocage;
  const plan: Extract<ReponseRafraichir, { ok: true }> | null = planning.ok ? planning : null;

  const nom = detail?.app?.nom ?? nomProvisoire;
  titre.textContent = nom;
  document.title = `${nom} bloqué — Focus`;
  if (detail?.app) void afficherLogo(url, nom);

  const bloque = plan?.bloque ?? detail?.bloque ?? null;
  if (bloque === false) {
    sousTitre.textContent = "n'est pas bloqué en ce moment.";
    afficherMode(plan?.mode ?? detail?.mode ?? null, null);
    boutonReessayer.textContent = 'Ouvrir la page';
    boutonReessayer.classList.add('primaire');
    return;
  }
  sousTitre.replaceChildren();
  const strong = document.createElement('strong');
  strong.textContent = domaine;
  const fin = plan?.jusqua ? ` jusqu'à ${echeanceLisible(new Date(plan.jusqua), new Date())}` : '';
  sousTitre.append(strong, ` est bloqué par Focus${fin}.`);
  afficherMode(plan?.mode ?? detail?.mode ?? null, plan?.modeJusqua ?? null);
  afficherRaison(plan?.raison ?? detail?.raison ?? null);

  if (!plan && !detail) {
    afficherErreur(blocage instanceof ErreurApi ? blocage : new ErreurApi(planning.ok ? 'inattendue' : planning.erreur, planning.ok ? '' : planning.message));
    return;
  }
  const sessions = plan?.sessions ?? detail?.sessions ?? null;
  if (sessions === 'interdites') {
    element('sessions-interdites').hidden = false;
  } else if (detail?.app && sessions === 'autorisees') {
    try {
      await preparerSession(reglages, detail.app, url, domaine);
    } catch (e) {
      afficherErreur(versErreurApi(e));
    }
  }
}

void demarrer();
