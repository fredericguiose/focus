// Planning d'un appareil (§4.3), statut pour l'interface, tâches du jour, raison d'un blocage.
import type { ActionsIphone, ActionsPc, Config, ConfigNuit, Contexte, DateLocale, FaitsTodoist, EngagementPrevu, JournalDesCouchers, JournalDesLevers, Journee, Mesure, Moteur, Segment, SortieMode, SuiviDesMesures } from '../../core/src/types';
import { tachesQuiRetiennent } from '../../core/src/conditions';
import { compteSemaine, dettesHebdomadaires, lundiDe, nuitsDeLaSemaine, SEMAINES_DE_BILAN, semaineAffichee } from '../../core/src/dette';
import { JOURS_DU_JOURNAL_DES_LEVERS } from '../../core/src/levers';
import { JOURS_SEMAINE, jourSemaine } from '../../core/src/temps';
import { citeSousPlancher } from '../../core/src/config';
import { etatSynchroAgenda } from './agenda';
import { arretsDepuis } from './arrets';
import { lireMesuresDesEngagements, lireSuiviDesMesures } from './coches';
import { etatSynchroHevy } from './hevy';
import { usagesDesEtiquettes } from './planifie';
import { CLES_CALCUL, ecrireCalcul, lireCalcul } from './cache';
import { CLES_CACHE, chargerContexte, exceptionsEntre, lireCache } from './contexte';
import type { Dependances, JetonAuthentifie } from './env';
import { ErreurApi, requeteInvalide } from './erreurs';
import {
  appareilAutorise,
  COMPTEUR_RECHERCHE,
  cumulsSessionsS,
  plafondMin,
  eligibleLe,
  possibiliteSession,
  sessionsOuvertes,
  tachesDuJour,
  type VueSession,
} from './sessions';
import { etatSynchro, type JourneeDeVeille, leversMesures, lireSommeil, rattacherAuxNuits, type Sieste, type SommeilMesure, separerSiestes } from './sommeil';
import { ajouterJours, dateLocale, debutJourLocal, decaler, heureLocale, ms, versInstant } from './temps';

export const HORIZON_H = 36;
export const VERSION_FORMAT_PLANNING = 1;

export interface Planning {
  version: number;
  appareil: string;
  heure_serveur: string;
  config_version: string;
  valable_jusqua: string;
  comptes_de_travail: string[];
  segments: Segment[];
  sessions: VueSession[];
  raison: string;
  /** 12/12 : présent seulement quand le coucher de la nuit est levé (mode « sous le plancher »). */
  sans_coucher?: { depuis: string; coucher_prevu: string; jusqua: string };
}

export function construirePlanning(p: {
  appareil: string;
  config: Config;
  version: string;
  maintenant: Date;
  segments: Segment[];
  sessions: VueSession[];
  raison: string;
  /** 12/12 : la journée en cours, pour dire au client que le coucher de la nuit est levé. */
  journee?: Journee;
}): Planning {
  const j = p.journee;
  return {
    version: VERSION_FORMAT_PLANNING,
    appareil: p.appareil,
    heure_serveur: versInstant(p.maintenant),
    config_version: p.version,
    // Au-delà, le client lève tout : chaque verrou porte son échéance.
    valable_jusqua: p.segments.at(-1)?.fin ?? decaler(p.maintenant, HORIZON_H * 3600),
    comptes_de_travail: p.config.appareils[p.appareil]?.comptesDeTravail ?? [],
    segments: p.segments.map(({ debut, fin, mode, sessions, actions }) => ({ debut, fin, mode, sessions, actions })),
    sessions: p.sessions,
    raison: p.raison,
    // 12/12 : mode « sous le plancher » en cours. Le client PC rappelle d'aller dormir et compte
    // le sommeil perdu depuis le coucher prévu ; au lever, le mode finit de toute façon.
    ...(j?.sousPlancherDepuis !== undefined && ms(j.sousPlancherDepuis) <= p.maintenant.getTime()
      ? { sans_coucher: { depuis: j.sousPlancherDepuis, coucher_prevu: j.coucherPrevu, jusqua: j.leverSuivant } }
      : {}),
  };
}

function appareilDeLaConfig(contexte: Contexte, appareil: string): void {
  if (!contexte.config.appareils[appareil]) {
    throw new ErreurApi(404, 'appareil_inconnu', `L'appareil « ${appareil} » n'existe pas dans la config active.`);
  }
}

/** Instants à venir d'un résultat (segments, sessions, journée) : le premier borne sa durée en cache. */
function prochainInstant(maintenant: Date, instants: (string | null | undefined)[]): number {
  const t = maintenant.getTime();
  return Math.min(Infinity, ...instants.filter((x): x is string => !!x).map(ms).filter((x) => x > t));
}

/**
 * Résultat gardé 60 s au plus (§4.7), et jamais au-delà de son prochain instant de bascule.
 * `heure_serveur` est toujours celle de la requête : les clients en tirent leur décalage d'horloge.
 */
async function garde<T extends { heure_serveur: string }>(
  deps: Dependances,
  db: D1Database,
  utilisateur: string,
  cle: string,
  calculer: (maintenant: Date) => Promise<{ valeur: T; bascule: number }>,
): Promise<T> {
  const valeur = await gardeBrut(deps, db, utilisateur, cle, calculer);
  return { ...valeur, heure_serveur: versInstant(deps.maintenant()) };
}

/**
 * Même cache que `garde`, pour une réponse sans `heure_serveur` (tâches, blocage). Ces routes
 * refaisaient contexte + moteur à chaque appel : 11 à 60 ms de CPU mesurés le 02/12 en
 * production, au-delà des 10 ms du plan gratuit (CDC §17, limite CPU).
 */
async function gardeBrut<T>(
  deps: Dependances,
  db: D1Database,
  utilisateur: string,
  cle: string,
  calculer: (maintenant: Date) => Promise<{ valeur: T; bascule: number }>,
): Promise<T> {
  const maintenant = deps.maintenant();
  if (!deps.cacheCalculs) return (await calculer(maintenant)).valeur;
  const lu = await lireCalcul<T>(db, utilisateur, cle, maintenant);
  if (lu.valeur) return lu.valeur;
  const { valeur, bascule } = await calculer(maintenant);
  await ecrireCalcul(db, utilisateur, cle, lu.generation, valeur, maintenant, bascule);
  return valeur;
}

export function planningAppareil(deps: Dependances, db: D1Database, jeton: JetonAuthentifie): Promise<Planning> {
  return garde(deps, db, jeton.utilisateur, CLES_CALCUL.planning(jeton.nom), async (maintenant) => {
    const valeur = await calculerPlanning(deps, db, jeton, maintenant);
    const bascule = prochainInstant(maintenant, [
      valeur.segments[0]?.fin,
      ...valeur.sessions.flatMap((s) => [s.fin_au_plus_tard, s.question?.posee_a, s.question?.expire_a]),
    ]);
    return { valeur, bascule };
  });
}

async function calculerPlanning(deps: Dependances, db: D1Database, jeton: JetonAuthentifie, maintenant: Date): Promise<Planning> {
  const { contexte, version } = await chargerContexte(db, jeton.utilisateur, maintenant);
  appareilDeLaConfig(contexte, jeton.nom);
  const segments = deps.moteur.planifier(contexte, jeton.nom, HORIZON_H);
  const etat = deps.moteur.etat(contexte, jeton.nom);
  const sessions = await sessionsOuvertes(db, deps.moteur, jeton.utilisateur, contexte, maintenant, jeton.nom);
  return construirePlanning({ appareil: jeton.nom, config: contexte.config, version, maintenant, segments, sessions, raison: etat.raison, journee: etat.journee });
}

function vueJournee(j: Journee) {
  return {
    date: j.date,
    routine: j.routine,
    fuseau: j.fuseau,
    engagements: j.engagements,
    lever: j.lever,
    lever_suivant: j.leverSuivant,
    coucher_prevu: j.coucherPrevu,
    coucher_applique: j.coucherApplique,
    ouverture: j.ouverture,
    prix_du_report_min: j.prixDuReportMin,
    dette_nuit_min: j.detteNuitMin,
    decision_de_nuit_prise: j.decisionDeNuitPrise,
    // 12/12 : coucher levé pour la nuit (mode « −6 h ») depuis cet instant ; null sinon.
    sous_plancher_depuis: j.sousPlancherDepuis ?? null,
  };
}

/** Apps du catalogue touchées par les actions du mode : celles qu'une session peut débloquer. */
export function appsBloquees(config: Config, actions: ActionsPc | ActionsIphone) {
  const pc = 'bloquer_domaines' in actions;
  const cibles = new Set(pc ? actions.bloquer_domaines : actions.bloquer_apps);
  return Object.entries(config.apps)
    .map(([id, app]) => ({
      id,
      nom: app.nom,
      domaines: pc ? app.domaines.filter((d) => cibles.has(d)) : [],
      iphone: app.iphone ?? null,
      bloquee: pc ? app.domaines.some((d) => cibles.has(d)) : app.iphone !== undefined && cibles.has(app.iphone),
    }))
    .filter((a) => a.bloquee)
    .map(({ bloquee: _, ...a }) => a)
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
}

/** Noms lisibles des groupes connus ; sinon l'identifiant mis en forme (« jeux_video » → « Jeux video »). */
const NOMS_GROUPES: Record<string, string> = {
  ia_conversationnelle: 'IA conversationnelle',
  divertissement: 'Divertissement',
  navigateurs: 'Navigateurs',
  matin: 'Apps du matin',
  reseaux_sociaux: 'Réseaux sociaux',
};

export function nomGroupe(id: string): string {
  const lisible = id.replace(/[_-]+/g, ' ');
  return NOMS_GROUPES[id] ?? lisible.charAt(0).toUpperCase() + lisible.slice(1);
}

/**
 * Groupes que le mode en vigueur bloque (cités dans `bloque`, ou tous pour `tout`), réduits aux apps
 * effectivement bloquées sur l'appareil (§4.6) ; un groupe sans app bloquée n'apparaît pas.
 */
export function groupesBloques(config: Config, mode: string, bloquees: { id: string }[]) {
  const ids = new Set(bloquees.map((a) => a.id));
  const bloque = config.modes[mode]?.effets.bloque;
  const cites = bloque === 'tout' ? null : new Set(bloque ?? []);
  return Object.entries(config.groupes)
    .filter(([id]) => cites === null || cites.has(id))
    .map(([id, apps]) => ({ id, nom: nomGroupe(id), apps: apps.filter((a) => ids.has(a)) }))
    .filter((g) => g.apps.length > 0)
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
}

function vueSortie(s: SortieMode) {
  return { texte: s.texte, certaine: s.certaine, au_plus_tard: s.auPlusTard };
}

/** Le premier PC qui a un compte de travail, sinon le premier appareil. */
export function appareilPrincipal(config: Config): string | null {
  const appareils = Object.entries(config.appareils);
  const pc = appareils.find(([, a]) => a.type !== 'iphone' && a.comptesDeTravail.length > 0);
  return (pc ?? appareils[0])?.[0] ?? null;
}

export const NUITS_DU_STATUT = 7;

/** `sans_coucher` (12/12) : le coucher de la nuit est levé (mode « −6 h »), jusqu'à « Je vais dormir » ou au lever. */
export type Phase = 'journee' | 'soiree' | 'nuit' | 'sans_coucher';

export function phaseDe(j: Journee, maintenant: Date): Phase {
  const t = maintenant.getTime();
  if (j.sousPlancherDepuis !== undefined && t >= ms(j.sousPlancherDepuis)) return 'sans_coucher';
  if (t >= ms(j.coucherApplique)) return 'nuit';
  if (t >= ms(j.ouverture)) return 'soiree';
  return 'journee';
}

/** Ce que l'interface peut proposer maintenant ; les règles restent celles du moteur (§3.4). */
/** Ce que renoncer au coucher impose au PC : lu dans le mode de la routine du jour qui cite `sous_plancher`. */
function effetsSansCoucher(config: Config, j: Journee) {
  const mode = (config.routines[j.routine]?.modes ?? []).map((m) => config.modes[m]).find((m) => m !== undefined && citeSousPlancher(m.quand));
  const apps = (mode?.effets.fermeProgrammes ?? []).flatMap((id) => config.groupes[id] ?? [id]).map((a) => config.apps[a]);
  return {
    noir_et_blanc: mode?.effets.noirEtBlanc === true,
    ferme: [...new Set(apps.flatMap((a) => (a?.programmes?.length ? [a.nom] : [])))],
  };
}

export function actionsPossibles(j: Journee, phase: Phase, config?: Config, verrouDejaPose = false) {
  const nuit: ConfigNuit | undefined = config?.sommeil.nuit;
  const coucher = heureLocale(new Date(j.coucherApplique), j.fuseau);
  const ouverture = heureLocale(new Date(j.ouverture), j.fuseau);
  // 02/12 : autant de reports que voulu jusqu'au verrou, une raison à chaque fois ; nuit commencée =
  // plus de réouverture. 12/12 : sauf si `sommeil.nuit.apres_verrou` le prévoit (mode `verrou`).
  const decaler = () => {
    if (phase === 'journee') return { mode: 'raison' as const, motif: null };
    // Soirée rouverte par un report d'après le verrou : elle reste sous ses règles (petits pas, friction forte).
    if (phase === 'soiree' && nuit?.apresVerrou && verrouDejaPose) {
      return { mode: 'verrou' as const, motif: `soirée rouverte après le verrou : le coucher recule de ${nuit.apresVerrou.pasMaxMin} min au plus à la fois`, pas_max_min: nuit.apresVerrou.pasMaxMin };
    }
    if (phase === 'soiree') return { mode: 'decision_de_nuit' as const, motif: `soirée ouverte depuis ${ouverture}` };
    if (phase === 'sans_coucher') return { mode: 'indisponible' as const, motif: 'plus de coucher cette nuit : « Je vais dormir » y met fin' };
    if (nuit?.apresVerrou) {
      return { mode: 'verrou' as const, motif: `verrou posé depuis ${coucher} : le coucher recule de ${nuit.apresVerrou.pasMaxMin} min au plus à la fois`, pas_max_min: nuit.apresVerrou.pasMaxMin };
    }
    return { mode: 'indisponible' as const, motif: `la nuit a commencé à ${coucher} : le verrou est posé, le coucher ne recule plus` };
  };
  // 12/12 : renoncer au coucher (mode « −6 h »), si la configuration le prévoit.
  const renoncer = () => {
    // `plancher_min` nomme le mode (« −6 h ») ; `effets` dit ce qu'il impose au PC.
    const commun = { plancher_min: config!.sommeil.plancherNuitMin, effets: effetsSansCoucher(config!, j) };
    if (phase === 'sans_coucher') return { disponible: false, motif: 'déjà en cours', en_cours: true, ...commun };
    if (phase === 'journee') return { disponible: false, motif: `à partir de l'ouverture de la soirée, ${ouverture}`, en_cours: false, ...commun };
    return { disponible: true, motif: null, en_cours: false, ...commun };
  };
  return {
    je_vais_dormir:
      phase === 'nuit'
        ? { disponible: false, motif: `la nuit a déjà commencé à ${coucher}` }
        : { disponible: true, motif: null },
    decaler_coucher: decaler(),
    ...(nuit?.sousPlancher ? { sous_plancher: renoncer() } : {}),
  };
}

/** `sans_heure` : ne fixe pas le réveil ce jour-là ; « décaler » lui en donne une. */
function vueEngagement(e: EngagementPrevu) {
  return { id: e.id, nom: e.nom, reveil: e.reveil, heure: e.heure, obligatoire: e.obligatoire, sans_heure: e.reveil === null, origine: e.origine };
}

/** Une sieste qui finit moins de 4 h avant le coucher appliqué rend l'endormissement plus difficile. */
export const SIESTE_TARDIVE_H = 4;

const somme = (siestes: Sieste[] | undefined) => (siestes ?? []).reduce((t, s) => t + s.minutes, 0);

/**
 * Les `nombre` nuits terminées avant la journée courante, de la plus ancienne à la plus récente :
 * dette prévue (moteur) et, si le sommeil a été mesuré, dette réelle = cible − temps endormi de la
 * nuit. Les siestes (§4.6) sont comptées à part, par journée D (`siestes_min` de la nuit D), et
 * celles de la journée courante dans `aujourdhui`.
 */
export function dernieresNuits(moteur: Moteur, contexte: Contexte, j: Journee, sommeil: SommeilMesure[] = [], nombre = NUITS_DU_STATUT) {
  const jours: (JourneeDeVeille & { nuit: string; dette_min: number })[] = [];
  for (let n = nombre; n >= 1; n--) {
    const nuit = ajouterJours(j.date, -n);
    // Le sommeil seul : l'ouverture de soirée et le prix du report d'une nuit passée ne servent pas ici.
    const jn = moteur.sommeilDuJour(contexte, nuit);
    jours.push({ nuit, date: nuit, fuseau: jn.fuseau, lever: jn.lever, coucher: jn.coucherApplique, dette_min: jn.detteNuitMin });
  }
  const veilles: JourneeDeVeille[] = [...jours, { date: j.date, fuseau: j.fuseau, lever: j.lever, coucher: j.coucherApplique }];
  const separees = separerSiestes(sommeil, veilles, j.fuseau);
  const mesurees = rattacherAuxNuits(separees.nuits, jours);
  const cible = contexte.config.sommeil.cibleMin;
  const nuits = jours.map(({ nuit, dette_min }) => {
    const m = mesurees.get(nuit);
    const siestes = separees.siestes.get(nuit) ?? [];
    return {
      nuit,
      dette_min,
      dette_reelle_min: m ? cible - m.endormi_min : null,
      endormi_min: m ? m.endormi_min : null,
      phases: m?.phases ?? null,
      incomplete: m?.incomplete ?? false,
      siestes_min: somme(siestes),
      siestes,
    };
  });
  // Endormissements des nuits complètes : une nuit incomplète (montre retirée) n'a pas de début sûr.
  const endormissements: Record<string, string> = {};
  for (const [nuit, m] of mesurees) if (!m.incomplete) endormissements[nuit] = m.endormissement;
  return { nuits, endormissements, aujourdhui: separees.siestes.get(j.date) ?? [] };
}

/**
 * Nuits à lire pour le statut : les 7 barres, et assez pour la semaine en cours et les bilans. La
 * nuit D compte pour la semaine du matin D + 1 : la plus ancienne utile est le dimanche soir qui
 * ouvre la plus ancienne semaine close.
 */
export function nuitsALire(jour: string): number {
  return Math.max(NUITS_DU_STATUT, JOURS_SEMAINE.indexOf(jourSemaine(ajouterJours(jour, 1))) + 7 * SEMAINES_DE_BILAN);
}

/** La dernière sieste du jour finie moins de 4 h avant le coucher appliqué, ou null (et null une fois la nuit commencée). */
export function siesteTardive(j: Journee, siestes: Sieste[], maintenant: Date): { fin: string; coucher: string } | null {
  if (maintenant.getTime() >= ms(j.coucherApplique)) return null;
  const seuil = ms(j.coucherApplique) - SIESTE_TARDIVE_H * 3_600_000;
  const tardives = siestes.filter((s) => ms(s.fin) > seuil);
  const derniere = tardives.at(-1);
  return derniere ? { fin: derniere.fin, coucher: j.coucherApplique } : null;
}

/**
 * Prévus figés par la photo de la nuit (prise au coucher appliqué) : le lever du lendemain, par
 * date du lever, et le coucher prévu, par date de la nuit, tels que le plan les donnait alors.
 */
export async function prevusFiges(db: D1Database, utilisateur: string, depuisNuit: string) {
  const { results } = await db
    .prepare(`SELECT nuit, lever, coucher_prevu FROM nuits WHERE utilisateur = ? AND nuit >= ?`)
    .bind(utilisateur, depuisNuit)
    .all<{ nuit: string; lever: string; coucher_prevu: string }>();
  return {
    levers: Object.fromEntries(results.map((l) => [ajouterJours(l.nuit, 1), l.lever])) as Record<string, string>,
    couchers: Object.fromEntries(results.map((l) => [l.nuit, l.coucher_prevu])) as Record<string, string>,
  };
}

/** Jours de mesures que regarde la bande d'un jour : lui et les 6 d'avant. */
const JOURS_DE_LA_BANDE = 7;
/** Journal à demander pour donner sa bande à chacun des 7 jours affichés. */
export const JOURS_POUR_LES_BANDES = JOURS_DU_JOURNAL_DES_LEVERS + JOURS_DE_LA_BANDE - 1;

/**
 * 13/12 (« elle est différente chaque jour et bouge chaque jour ») : la bande de régularité d'un
 * jour, large du repère, centrée entre la mesure la plus tôt et la plus tard des 7 jours qui
 * finissent ce jour-là. En minutes depuis le pivot du jour (minuit pour un lever, midi pour un
 * endormissement) ; null sous 2 mesures comptées. `large` : le journal sur 13 jours.
 */
function bandesParJour(large: { cle: string; fuseau: string; mesure: string | null; ignore?: unknown }[], pivotMin: number, limiteMin: number) {
  const minutes = large.map((x) => (x.mesure === null || x.ignore ? null : (ms(x.mesure) - debutJourLocal(x.cle, x.fuseau).getTime()) / 60_000 - pivotMin));
  const bandes = new Map<string, { bas_min: number; haut_min: number }>();
  large.forEach((x, i) => {
    const fenetre = minutes.slice(Math.max(0, i - JOURS_DE_LA_BANDE + 1), i + 1).filter((m): m is number => m !== null);
    if (fenetre.length < 2) return;
    const milieu = (Math.min(...fenetre) + Math.max(...fenetre)) / 2;
    bandes.set(x.cle, { bas_min: Math.round(milieu - limiteMin / 2), haut_min: Math.round(milieu + limiteMin / 2) });
  });
  return bandes;
}

/** Journal des couchers (§3.1), affichage seul : par nuit, coucher prévu et endormissement mesuré ; amplitude face au repère. */
export function vueCouchers(j: JournalDesCouchers, large?: JournalDesCouchers) {
  const bandes = large ? bandesParJour(large.nuits.map((x) => ({ cle: x.nuit, fuseau: x.fuseau, mesure: x.mesure, ignore: x.ignore })), 12 * 60, j.limiteMin) : null;
  return {
    nuits: j.nuits.map((x) => ({
      nuit: x.nuit,
      fuseau: x.fuseau,
      prevu: x.prevu,
      prevu_fige: x.prevuFige,
      mesure: x.mesure,
      ecart_min: x.ecartMin,
      ...(x.ignore ? { ignore: x.ignore } : {}),
      ...(bandes ? { bande: bandes.get(x.nuit) ?? null } : {}),
    })),
    amplitude: j.amplitude
      ? { plus_tot: j.amplitude.plusTot, plus_tard: j.amplitude.plusTard, ecart_min: j.amplitude.ecartMin, mesures: j.amplitude.mesures }
      : null,
    limite_min: j.limiteMin,
  };
}

/** Journal des levers (§3.1) : par jour, prévu et mesuré (`ignore` : décalage horaire) ; amplitude des mesurés comptés face à la limite. */
export function vueLevers(j: JournalDesLevers, large?: JournalDesLevers) {
  const bandes = large ? bandesParJour(large.jours.map((x) => ({ cle: x.date, fuseau: x.fuseau, mesure: x.mesure, ignore: x.ignore })), 0, j.limiteMin) : null;
  return {
    jours: j.jours.map((x) => ({
      date: x.date,
      fuseau: x.fuseau,
      prevu: x.prevu,
      prevu_fige: x.prevuFige,
      mesure: x.mesure,
      ecart_min: x.ecartMin,
      ...(x.ignore ? { ignore: x.ignore } : {}),
      ...(bandes ? { bande: bandes.get(x.date) ?? null } : {}),
    })),
    amplitude: j.amplitude
      ? { plus_tot: j.amplitude.plusTot, plus_tard: j.amplitude.plusTard, ecart_min: j.amplitude.ecartMin, mesures: j.amplitude.mesures }
      : null,
    limite_min: j.limiteMin,
  };
}

export const JOURS_VERIFIES = 7;

/**
 * Engagements vérifiés (§4.6) : les 7 derniers jours, aujourd'hui et le reste de la semaine en
 * cours (à venir) ; `sautes_semaine` compte les sautés, déclarés ou non, du lundi à aujourd'hui.
 */
export function engagementsVerifies(moteur: Moteur, contexte: Contexte, mesures: Mesure[], aujourdhui: string, suivi?: SuiviDesMesures) {
  const lundi = lundiDe(aujourdhui);
  const liste = moteur.verifierEngagements(contexte, mesures, ajouterJours(aujourdhui, -JOURS_VERIFIES), ajouterJours(lundi, 6), suivi);
  return {
    aujourdhui,
    engagements_verifies: liste.map((e) => ({ date: e.date, engagement: e.engagement, nom: e.nom, statut: e.statut })),
    sautes_semaine: liste.filter((e) => e.date >= lundi && e.date <= aujourdhui && e.statut.startsWith('saute')).length,
  };
}

/**
 * Ouverture de la soirée (02/12) : l'heure retenue, et par condition au prorata où on en est,
 * l'heure si rien de plus n'est fait, si tout est fait, et le plancher du bonus.
 */
export function vueSoiree(moteur: Moteur, contexte: Contexte, j: Journee) {
  return {
    ouverture: j.ouverture,
    prorata: moteur.detailOuverture(contexte, j).map((d) => ({
      taches: d.taches,
      faites: d.faites,
      total: d.total,
      ouverture: d.ouverture,
      si_tout_fait: d.siToutFait,
      si_rien_fait: d.siRienFait,
      bonus_des: d.bonusDes,
      report_min: d.reportMin,
    })),
  };
}

/** CDC §17 (02/12) : au-delà de 2 reports du coucher dans la semaine, alerte au bilan. */
export const REPORTS_COUCHER_ALERTE = 2;

/**
 * Couchers repoussés de la semaine en cours (02/12). Même découpage que la dette : la nuit D
 * compte pour la semaine du matin D + 1 (du dimanche soir au samedi soir).
 */
export function reportsCoucherSemaine(moteur: Moteur, contexte: Contexte, jour: DateLocale) {
  const lundi = lundiDe(ajouterJours(jour, 1));
  const reports = moteur.reportsDuCoucher(contexte, ajouterJours(lundi, -1), ajouterJours(lundi, 5));
  return {
    debut: ajouterJours(lundi, -1),
    fin: ajouterJours(lundi, 5),
    nombre: reports.length,
    alerte: reports.length > REPORTS_COUCHER_ALERTE,
    reports: reports.map((r) => ({ nuit: r.nuit, le: r.le, avant: r.avant, apres: r.apres, raison: r.raison, ...(r.sansCoucher ? { sans_coucher: true } : {}), ...(r.engagement ? { engagement: r.engagement, geste: r.geste } : {}) })),
  };
}

export function statut(deps: Dependances, db: D1Database, jeton: JetonAuthentifie) {
  return garde(deps, db, jeton.utilisateur, CLES_CALCUL.statut, async (maintenant) => {
    const valeur = await calculerStatut(deps, db, jeton, maintenant);
    const j = valeur.journee;
    const bascule = prochainInstant(maintenant, [
      j.ouverture, j.coucher_applique, j.lever_suivant,
      ...valeur.appareils.map((a) => a.jusqua),
      ...valeur.sessions.flatMap((s) => [s.fin_au_plus_tard, s.question?.posee_a, s.question?.expire_a]),
    ]);
    return { valeur, bascule };
  });
}

async function calculerStatut(deps: Dependances, db: D1Database, jeton: JetonAuthentifie, maintenant: Date) {
  const { contexte, version } = await chargerContexte(db, jeton.utilisateur, maintenant);
  const { config } = contexte;
  const journee = deps.moteur.journeeCourante(contexte);
  const jourCivil = dateLocale(maintenant, journee.fuseau);
  const [pings, etiquettes, sessions, cumuls, sommeil, synchro, seances, synchroSeances, figes, agenda, suivi, arrets] = await Promise.all([
    db
      .prepare(
        `SELECT nom, MAX(vu_le) AS vu_le FROM appareils
         WHERE utilisateur = ? AND type_jeton = 'appareil' AND revoque_le IS NULL GROUP BY nom`,
      )
      .bind(jeton.utilisateur)
      .all<{ nom: string; vu_le: string | null }>(),
    lireCache<{ verifie_le: string; manquantes: string[] }>(db, jeton.utilisateur, CLES_CACHE.etiquettes),
    sessionsOuvertes(db, deps.moteur, jeton.utilisateur, contexte, maintenant),
    cumulsSessionsS(db, jeton.utilisateur, journee, maintenant, contexte.config),
    lireSommeil(db, jeton.utilisateur, versInstant(debutJourLocal(ajouterJours(journee.date, -nuitsALire(journee.date) - 1), journee.fuseau))),
    etatSynchro(db, jeton.utilisateur),
    lireMesuresDesEngagements(db, jeton.utilisateur, versInstant(debutJourLocal(ajouterJours(jourCivil, -JOURS_VERIFIES - 1), journee.fuseau))),
    etatSynchroHevy(db, jeton.utilisateur),
    prevusFiges(db, jeton.utilisateur, ajouterJours(journee.date, -JOURS_DU_JOURNAL_DES_LEVERS - 1)),
    etatSynchroAgenda(db, jeton.utilisateur),
    lireSuiviDesMesures(db, jeton.utilisateur),
    // Arrêts du client depuis lundi (12/12) : focusd coupé à la main ou sans trace d'arrêt propre.
    arretsDepuis(db, jeton.utilisateur, versInstant(debutJourLocal(lundiDe(jourCivil), journee.fuseau))),
  ]);
  const vuLe = new Map(pings.results.map((p) => [p.nom, p.vu_le]));
  const phase = phaseDe(journee, maintenant);
  const lues = dernieresNuits(deps.moteur, contexte, journee, sommeil, nuitsALire(journee.date));
  const { aujourdhui } = lues;
  const nuits = lues.nuits.slice(-NUITS_DU_STATUT);
  const siestesTotalMin = nuits.reduce((t, n) => t + n.siestes_min, 0) + somme(aujourdhui);
  const semaines = dettesHebdomadaires(journee.date, lues.nuits, config.sommeil.cibleMin, somme(aujourdhui));
  // Graphique de la carte Sommeil : les nuits finies de la semaine que montre le bloc « semaine ».
  const lundiAffiche = semaineAffichee(semaines.dette_semaine, semaines.bilans_semaines);
  return {
    heure_serveur: versInstant(maintenant),
    config_version: version,
    journee: vueJournee(journee),
    phase,
    actions: actionsPossibles(
      journee,
      phase,
      contexte.config,
      // Lu seulement quand il peut changer la réponse : soirée, et reports d'après le verrou prévus.
      phase === 'soiree' && contexte.config.sommeil.nuit?.apresVerrou !== undefined && deps.moteur.verrouDejaPose(contexte, journee.date),
    ),
    reports_coucher_semaine: reportsCoucherSemaine(deps.moteur, contexte, journee.date),
    arrets_semaine: arrets,
    soiree: vueSoiree(deps.moteur, contexte, journee),
    // 02/12 : un engagement du jour se retire ou se décale avant son heure (CDC §17).
    engagements_du_jour: deps.moteur.engagementsPrevus(contexte, journee.date).map(vueEngagement),
    engagements_demain: deps.moteur.engagementsPrevus(contexte, ajouterJours(journee.date, 1)).map(vueEngagement),
    nuits,
    dette_cumulee_min: nuits.reduce((total, n) => total + n.dette_min, 0),
    ...semaines,
    nuits_semaine: lundiAffiche ? nuitsDeLaSemaine(lundiAffiche, lues.nuits) : [],
    siestes_total_min: siestesTotalMin,
    siestes_du_jour: aujourdhui,
    siestes_du_jour_min: somme(aujourdhui),
    sieste_tardive: siesteTardive(journee, aujourdhui, maintenant),
    objectif_sommeil_min: config.sommeil.cibleMin,
    sommeil_mesure: synchro,
    levers: vueLevers(deps.moteur.journalDesLevers(contexte, journee.date, figes.levers), deps.moteur.journalDesLevers(contexte, journee.date, figes.levers, JOURS_POUR_LES_BANDES)),
    couchers: vueCouchers(
      deps.moteur.journalDesCouchers(contexte, journee.date, lues.endormissements, figes.couchers),
      deps.moteur.journalDesCouchers(contexte, journee.date, lues.endormissements, figes.couchers, JOURS_POUR_LES_BANDES),
    ),
    ...engagementsVerifies(deps.moteur, contexte, seances, jourCivil, suivi),
    seances_mesurees: synchroSeances,
    agenda,
    appareils: Object.entries(config.appareils).map(([nom, def]) => {
      const etat = deps.moteur.etat(contexte, nom);
      const segment = deps.moteur.planifier(contexte, nom, HORIZON_H)[0];
      const bloquees = appsBloquees(config, etat.actions);
      return {
        nom,
        type: def.type,
        mode: etat.mode,
        sessions: etat.sessions,
        ...possibiliteSession(deps.moteur, contexte, nom, etat),
        raison: etat.raison,
        actions: etat.actions,
        apps_bloquees: bloquees,
        groupes_bloques: groupesBloques(config, etat.mode, bloquees),
        dernier_ping: vuLe.get(nom) ?? null,
        // Suppose les faits Todoist constants : à lire avec `sortie`, pas comme une certitude.
        jusqua: segment?.fin ?? decaler(maintenant, HORIZON_H * 3600),
        parcours: deps.moteur.expliquer(contexte, nom),
        sortie: vueSortie(deps.moteur.sortie(contexte, nom)),
      };
    }),
    appareil_principal: appareilPrincipal(config),
    sessions,
    sessions_du_jour: vueSessionsDuJour(config, cumuls),
    todoist: vueTodoist(config, contexte.faits.recupereLe, etiquettes?.valeur ?? null),
    taches_bloquantes: vueTachesBloquantes(config, contexte.faits, journee.date),
  };
}

/** Tâches montrées par condition de tâches ; `total` dit combien la retiennent en tout. */
export const TACHES_BLOQUANTES_MONTREES = 3;

/**
 * Tâches qui retiennent les conditions de tâches (§4.6), par type de condition du parcours :
 * `prioritaires` (prioritaires_faites) et `retard` (aucun_retard). Les 3 plus importantes (priorité,
 * puis échéance la plus ancienne) et le total, calculés sur les mêmes faits que la condition.
 */
export function vueTachesBloquantes(config: Config, faits: FaitsTodoist, jour: DateLocale) {
  const vue = (condition: 'prioritaires_faites' | 'aucun_retard') => {
    const taches = tachesQuiRetiennent(config, faits, jour, condition);
    return {
      total: taches.length,
      taches: taches.slice(0, TACHES_BLOQUANTES_MONTREES).map((t) => ({
        id: t.id,
        titre: t.contenu,
        priorite: t.priorite,
        echeance: t.echeance,
        en_retard: t.echeance !== null && t.echeance < jour,
      })),
    };
  };
  return { prioritaires: vue('prioritaires_faites'), retard: vue('aucun_retard') };
}

/**
 * État Todoist (§4.6) : étiquettes citées par la config et absentes de Todoist, à la dernière
 * vérification (tâche planifiée). Seules comptent celles que la config cite encore ; `detail` dit à
 * quoi chacune sert, pour que l'interface explique ce que l'absence casse.
 */
export function vueTodoist(config: Config, dernierChangement: string, verif: { verifie_le: string; manquantes: string[] } | null) {
  const usages = usagesDesEtiquettes(config);
  const manquantes = (verif?.manquantes ?? []).filter((e) => usages[e] !== undefined);
  return {
    dernier_changement: dernierChangement,
    etiquettes_verifiees_le: verif?.verifie_le ?? null,
    etiquettes_manquantes: manquantes,
    etiquettes_manquantes_detail: manquantes.map((e) => ({ etiquette: e, usages: usages[e]!.usages, modes: usages[e]!.modes })),
  };
}

const RANG_PRIORITE = { p1: 1, p2: 2, p3: 3, p4: 4 } as const;

export function tachesEligibles(deps: Dependances, db: D1Database, jeton: JetonAuthentifie) {
  return gardeBrut(deps, db, jeton.utilisateur, CLES_CALCUL.taches, async (maintenant) => {
    const valeur = await calculerTachesEligibles(deps, db, jeton, maintenant);
    return { valeur, bascule: prochainInstant(maintenant, valeur.taches.map((t) => t.eligible_le)) };
  });
}

async function calculerTachesEligibles(deps: Dependances, db: D1Database, jeton: JetonAuthentifie, maintenant: Date) {
  const { contexte } = await chargerContexte(db, jeton.utilisateur, maintenant);
  const journee = deps.moteur.journeeCourante(contexte);
  const taches = tachesDuJour(contexte, journee)
    .sort((a, b) => RANG_PRIORITE[a.priorite] - RANG_PRIORITE[b.priorite] || a.contenu.localeCompare(b.contenu, 'fr'))
    .map((t) => {
      const eligible = eligibleLe(contexte.config, t);
      return {
        id: t.id,
        nom: t.contenu,
        priorite: t.priorite,
        etiquettes: t.etiquettes,
        echeance: t.echeance,
        eligible_le: eligible,
        eligible: maintenant.getTime() >= ms(eligible),
      };
    });
  // `raison_min` (12/12) : les clients demandent une raison de cette longueur avant d'ouvrir une session.
  return { journee: journee.date, taches, raison_min: contexte.config.sessions.raisonMin ?? 0 };
}

/** Pour l'extension (et le téléphone) : pourquoi cette cible est bloquée, et par quelle app. */
export function raisonDuBlocage(
  deps: Dependances,
  db: D1Database,
  jeton: JetonAuthentifie,
  requete: { appareil?: string; domaine?: string; bundle?: string },
) {
  const appareil = requete.appareil ?? (jeton.typeJeton === 'appareil' ? jeton.nom : undefined);
  if (!appareil) throw requeteInvalide('Paramètre « appareil » manquant.', { champ: 'appareil' });
  appareilAutorise(jeton, appareil);
  const cible = (requete.domaine ?? requete.bundle ?? '').trim().toLowerCase();
  if (!cible) throw requeteInvalide('Paramètre « domaine » ou « bundle » manquant.');
  const genre = requete.domaine ? 'domaine' : 'bundle';
  return gardeBrut(deps, db, jeton.utilisateur, CLES_CALCUL.blocage(appareil, `${genre}:${cible}`), async (maintenant) => {
    const valeur = await calculerBlocage(deps, db, jeton, maintenant, appareil, cible, genre === 'domaine');
    const bascule = prochainInstant(
      maintenant,
      valeur.session ? [valeur.session.fin_au_plus_tard, valeur.session.question?.posee_a, valeur.session.question?.expire_a] : [],
    );
    return { valeur, bascule };
  });
}

async function calculerBlocage(
  deps: Dependances,
  db: D1Database,
  jeton: JetonAuthentifie,
  maintenant: Date,
  appareil: string,
  cible: string,
  parDomaine: boolean,
) {
  const { contexte } = await chargerContexte(db, jeton.utilisateur, maintenant);
  appareilDeLaConfig(contexte, appareil);

  const { config } = contexte;
  const entrees = Object.entries(config.apps);
  const trouvee = parDomaine
    ? (entrees.find(([, a]) => a.domaines.includes(cible)) ??
      entrees.find(([, a]) => a.domaines.some((d) => cible.endsWith(`.${d}`))))
    : entrees.find(([, a]) => a.iphone?.toLowerCase() === cible);

  const etat = deps.moteur.etat(contexte, appareil);
  const sessions = await sessionsOuvertes(db, deps.moteur, jeton.utilisateur, contexte, maintenant, appareil);
  const session = trouvee ? (sessions.find((s) => s.apps.includes(trouvee[0])) ?? null) : null;
  const pc = 'bloquer_domaines' in etat.actions;
  const bloqueParLeMode = pc
    ? (etat.actions as ActionsPc).bloquer_domaines.some((d) => d === cible || (trouvee?.[1].domaines.includes(d) ?? false))
    : 'bloquer_apps' in etat.actions && trouvee?.[1].iphone !== undefined && etat.actions.bloquer_apps.includes(trouvee[1].iphone);
  const verrouille = pc && (etat.actions as ActionsPc).verrouiller_session;
  return {
    appareil,
    cible,
    app: trouvee ? { id: trouvee[0], nom: trouvee[1].nom } : null,
    bloque: bloqueParLeMode && (verrouille || session === null),
    mode: etat.mode,
    raison: etat.raison,
    sessions: etat.sessions,
    session,
  };
}

/** Cumul du jour sur le plafond commun ; `par_app` : une ligne par app à plafond propre (02/11). */
function vueSessionsDuJour(config: Config, cumuls: Map<string | null, number>) {
  const minutes = (c: string | null) => Math.floor((cumuls.get(c) ?? 0) / 60);
  const parApp = Object.keys(config.sessions.plafondsAppsMin ?? {}).map((app) => ({
    app,
    nom: config.apps[app]?.nom ?? app,
    cumul_min: minutes(app),
    plafond_min: plafondMin(config, app),
  }));
  // 12/12 : recherche rapide, si la configuration la prévoit : son quota du jour et ce qui en reste.
  const recherche = config.sessions.rechercheRapide;
  const utiliseS = cumuls.get(COMPTEUR_RECHERCHE) ?? 0;
  return {
    cumul_min: minutes(null),
    plafond_min: config.sessions.plafondQuotidienMin,
    ...(parApp.length > 0 ? { par_app: parApp } : {}),
    ...(recherche
      ? { recherche_rapide: { quota_min: recherche.quotaMin, utilise_min: Math.floor(utiliseS / 60), reste_s: Math.max(0, recherche.quotaMin * 60 - utiliseS) } }
      : {}),
  };
}

// ── Semaine passée (13/12) ────────────────────────────────────────────────────

/** Semaines consultables en arrière : au-delà, les mesures et les prévus figés se raréfient. */
export const SEMAINES_CONSULTABLES = 26;

/**
 * GET /v1/sommeil/semaine?debut=AAAA-MM-JJ (13/12 : « qu'on puisse voir sur plusieurs semaines ») :
 * une semaine close, du lundi `debut` au dimanche, telle que les cartes Sommeil et Régularité la
 * montrent. Son compte et celui de la semaine d'avant (tendance), ses nuits, ses levers et ses
 * couchers. Lue à la demande : rien de cela n'alourdit le statut. Les exceptions, le sommeil et les
 * prévus figés de l'époque sont relus : le contexte courant ne garde que le récent.
 */
export async function semaineDeSommeil(deps: Dependances, db: D1Database, jeton: JetonAuthentifie, debut: string | undefined) {
  const maintenant = deps.maintenant();
  const { contexte: courant } = await chargerContexte(db, jeton.utilisateur, maintenant);
  const journee = deps.moteur.journeeCourante(courant);
  const attendu = 'Paramètre « debut » : le lundi (AAAA-MM-JJ) d’une semaine finie.';
  if (!debut || !/^\d{4}-\d{2}-\d{2}$/.test(debut) || Number.isNaN(Date.parse(`${debut}T00:00:00Z`)) || lundiDe(debut) !== debut) {
    throw requeteInvalide(attendu, { champ: 'debut' });
  }
  const fin = ajouterJours(debut, 6);
  if (fin > journee.date || debut < ajouterJours(lundiDe(journee.date), -7 * SEMAINES_CONSULTABLES)) throw requeteInvalide(attendu, { champ: 'debut' });

  // Deux semaines de nuits (celle-ci et la précédente, pour la tendance), plus la marge des siestes et des levers.
  const depuis = ajouterJours(debut, -10);
  const [exceptions, sommeil, figes] = await Promise.all([
    exceptionsEntre(db, jeton.utilisateur, depuis, ajouterJours(fin, 1)),
    lireSommeil(db, jeton.utilisateur, versInstant(debutJourLocal(depuis, journee.fuseau))),
    prevusFiges(db, jeton.utilisateur, depuis),
  ]);
  const sans: Contexte = { ...courant, exceptions, leversMesures: undefined };
  // Levers mesurés de l'époque, comme le contexte courant les calcule pour les derniers jours.
  const veilles: JourneeDeVeille[] = [];
  for (let date = depuis; date <= ajouterJours(fin, 1); date = ajouterJours(date, 1)) {
    const j = deps.moteur.sommeilDuJour(sans, date);
    veilles.push({ date, fuseau: j.fuseau, lever: j.lever, coucher: j.coucherApplique });
  }
  const finies = sommeil.filter((s) => Date.parse(s.fin) <= maintenant.getTime());
  const contexte: Contexte = { ...sans, leversMesures: leversMesures(finies, veilles, maintenant) };

  // Les 14 nuits d'avant le dimanche : du dimanche soir d'il y a deux semaines au samedi soir de celle-ci.
  const dimanche = deps.moteur.journee(contexte, fin);
  const lues = dernieresNuits(deps.moteur, contexte, dimanche, finies, 14);
  const cible = contexte.config.sommeil.cibleMin;
  const siestesDuDimanche = { jour: fin, minutes: somme(lues.aujourdhui) };
  const compte = (lundi: string) => {
    const c = compteSemaine(lundi, lues.nuits, cible, siestesDuDimanche);
    return { debut: c.debut, fin: c.fin, dette_min: c.dette_min, rattrape_min: c.rattrape_min, non_rattrape_min: c.reste_min, nuits_mesurees: c.nuits_mesurees, nuits_total: c.nuits_total };
  };
  return {
    debut,
    fin,
    fuseau: journee.fuseau,
    /** Faux : pas de semaine plus ancienne à montrer. */
    precedente_consultable: ajouterJours(debut, -7) >= ajouterJours(lundiDe(journee.date), -7 * SEMAINES_CONSULTABLES),
    semaine: compte(debut),
    precedente: compte(ajouterJours(debut, -7)),
    nuits: nuitsDeLaSemaine(debut, lues.nuits),
    siestes_du_dimanche_min: siestesDuDimanche.minutes,
    levers: vueLevers(deps.moteur.journalDesLevers(contexte, fin, figes.levers), deps.moteur.journalDesLevers(contexte, fin, figes.levers, JOURS_POUR_LES_BANDES)),
    couchers: vueCouchers(
      deps.moteur.journalDesCouchers(contexte, fin, lues.endormissements, figes.couchers),
      deps.moteur.journalDesCouchers(contexte, fin, lues.endormissements, figes.couchers, JOURS_POUR_LES_BANDES),
    ),
  };
}
