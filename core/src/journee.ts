// La journée (docs/conception.md §3.1) : lever, coucher, ouverture, dette de la nuit.
// Une journée D va de lever(D) à lever(D+1) : la nuit appartient au jour du soir.

import type {
  Condition,
  Config,
  Instant,
  Contexte,
  DateLocale,
  DemandeException,
  DetailProrata,
  Engagement,
  EngagementPrevu,
  Exception,
  Journee,
  JourSemaine,
  Repetition,
  Routine,
  SommeilDuJour,
  SurchargeEngagement,
  Verification,
} from './types';
import { avancement, bornes, type ConditionHeure } from './conditions';
import { resoudreExpression, variableDe } from './expressions';
import { prixDuReport } from './report';
import {
  ajouterJours,
  dateLocale,
  ecartDeFuseauxMin,
  ecartJours,
  ecrireInstant,
  instantLocal,
  jourSemaine,
  lireInstant,
  MINUTE,
  minutesDe,
} from './temps';

// ─── Routine du jour ──────────────────────────────────────────────────────────

export function routineDuJour(config: Config, date: DateLocale): { nom: string; routine: Routine } {
  const plage = config.calendrier.find((p) => p.du <= date && date <= p.au);
  const nom = plage?.routine ?? config.routineParDefaut;
  const routine = config.routines[nom];
  if (!routine) throw new Error(`routine inconnue « ${nom} »`);
  return { nom, routine };
}

/** Valeurs par défaut des réglages ajoutés le 01/11 (une config normalisée plus ancienne, gardée en base, ne les a pas). */
export const ENDORMISSEMENT_PAR_DEFAUT_MIN = 0;
export const ECART_LEVER_MAX_PAR_DEFAUT_MIN = 120;

/** Délai d'endormissement et écart maximal des levers, défauts appliqués. */
export function reglagesDuLever(config: Config): { endormissementMin: number; ecartLeverMaxMin: number } {
  const { endormissementMin, ecartLeverMaxMin } = config.sommeil;
  return {
    endormissementMin: Number.isFinite(endormissementMin) ? endormissementMin : ENDORMISSEMENT_PAR_DEFAUT_MIN,
    ecartLeverMaxMin: Number.isFinite(ecartLeverMaxMin) && ecartLeverMaxMin > 0 ? ecartLeverMaxMin : ECART_LEVER_MAX_PAR_DEFAUT_MIN,
  };
}

export function reveilLibre(config: Config, routine: Routine): number {
  return minutesDe(routine.reveilLibre ?? config.reveilLibre);
}

export function modesActifs(routine: Routine, jour: JourSemaine): string[] {
  const retires = routine.jours[jour]?.retirer ?? [];
  return routine.modes.filter((m) => !retires.includes(m));
}

/** Couches : défaut du mode → paramètres de la routine → paramètres du jour. */
export function parametresDuMode(config: Config, routine: Routine, mode: string, jour: JourSemaine): Record<string, string> {
  return {
    ...config.modes[mode]?.parametres,
    ...routine.parametres?.[mode],
    ...routine.jours[jour]?.parametres?.[mode],
  };
}

// ─── Engagements ──────────────────────────────────────────────────────────────

/** Applique une surcharge (routine ou jour). Une surcharge horaire remplace l'horaire. */
function surcharger(base: Engagement, surcharge: SurchargeEngagement | undefined): Engagement {
  if (!surcharge) return base;
  if ('sansHeure' in surcharge) {
    return sansIndefinis({ obligatoire: surcharge.obligatoire ?? base.obligatoire, verification: base.verification });
  }
  const horaire = surcharge.heure !== undefined || surcharge.reveil !== undefined;
  const fusion: Engagement = { ...base, ...surcharge };
  if (horaire) {
    if (surcharge.heure === undefined) delete fusion.heure;
    if (surcharge.reveil === undefined) delete fusion.reveil;
  }
  return fusion;
}

/**
 * Engagement de la config, surchargé par la routine, puis par le jour de la semaine s'il est
 * donné (`routines.<r>.jours.<j>.surcharges`, 02/12 : cours à 07:30 le mardi, 09:30 le mercredi).
 */
export function engagementEffectif(config: Config, routine: Routine, id: string, jour?: JourSemaine): Engagement | undefined {
  const base = config.engagements[id];
  if (!base) return undefined;
  const parRoutine = surcharger(base, routine.engagements?.[id]);
  return jour === undefined ? parRoutine : surcharger(parRoutine, routine.jours[jour]?.surcharges?.[id]);
}

function reveilDe(e: { reveil?: string; heure?: string; preparationMin?: number }): number | undefined {
  if (e.reveil !== undefined) return minutesDe(e.reveil);
  if (e.heure !== undefined) return minutesDe(e.heure) - (e.preparationMin ?? 0);
  return undefined;
}

export interface EngagementDuJour {
  id: string;
  /** Minutes depuis minuit du jour ; peut être négatif (réveil la veille au soir). */
  reveilMin?: number;
  heureMin?: number;
  obligatoire: boolean;
  origine: 'routine' | 'exception';
  /** Engagement répété (12/12) : sa règle et son premier jour. */
  repete?: Repetition & { depuis: DateLocale };
  /** Preuve portée par l'ajout lui-même (12/12). */
  verification?: Verification;
}

/** Listes déjà triées : `engagementsDuJour` est appelé pour chaque jour de chaque série de levers. */
const triees = new WeakMap<Exception[], Exception[]>();

/** Les exceptions dans l'ordre de création. Le tableau rendu est partagé : ne pas le modifier. */
export function exceptionsTriees(exceptions: Exception[]): Exception[] {
  let rangees = triees.get(exceptions);
  if (!rangees) {
    rangees = exceptions
      .map((e, i) => ({ e, i, t: lireInstant(e.creeeLe) }))
      .sort((a, b) => a.t - b.t || a.i - b.i)
      .map(({ e }) => e);
    triees.set(exceptions, rangees);
  }
  return rangees;
}

/** La nuit concernée : celle qui précède le jour d'un engagement. */
export function nuitDe(demande: DemandeException): DateLocale {
  return 'nuit' in demande ? demande.nuit : ajouterJours(demande.date, -1);
}

type DemandeDatee = Extract<DemandeException, { date: DateLocale }>;

/**
 * L'exception s'applique-t-elle au jour D ? Datée : ce jour-là seulement. Un ajout répété (12/12) :
 * chaque jour de sa règle, de son premier jour à sa fin. Un arrêt : son jour et tous les suivants.
 */
export function concerne(d: DemandeException, date: DateLocale): d is DemandeDatee {
  if (!('date' in d)) return false;
  if (d.type === 'arrete') return date >= d.date;
  if (d.type === 'ajoute' && d.repete) {
    return date >= d.date && (d.repete.jusqu === undefined || date <= d.repete.jusqu) && d.repete.jours.includes(jourSemaine(date));
  }
  return d.date === date;
}

/**
 * Engagements du jour D, exceptions appliquées dans l'ordre de création. `auLever` : seulement
 * celles créées avant le lever qu'elles visent (02/12) — dès qu'une exception est créée à ou après
 * la borne du lever de D (plus tôt des réveils, plafonnée par le reveil_libre), elle et les
 * suivantes ne comptent plus pour le lever : retirer le cours de 07:00 à 06:30, une fois levé, ne
 * change ni le lever de D ni la journée en cours. Elles comptent pour tout le reste.
 */
export function engagementsDuJour(contexte: Contexte, date: DateLocale, auLever = false): EngagementDuJour[] {
  const { routine } = routineDuJour(contexte.config, date);
  const jour = jourSemaine(date);
  const plafond = reveilLibre(contexte.config, routine);
  const borne = (liste: EngagementDuJour[]) =>
    instantLocal(date, Math.min(plafond, ...liste.map((e) => e.reveilMin).filter((r): r is number => r !== undefined)), routine.fuseau);
  let liste: EngagementDuJour[] = (routine.jours[jour]?.engagements ?? []).map((id) => {
    const e = engagementEffectif(contexte.config, routine, id, jour)!;
    return sansIndefinis({
      id,
      reveilMin: reveilDe(e),
      heureMin: e.heure !== undefined ? minutesDe(e.heure) : undefined,
      obligatoire: e.obligatoire,
      origine: 'routine' as const,
    });
  });
  for (const { demande: d, creeeLe } of exceptionsTriees(contexte.exceptions)) {
    if (!concerne(d, date)) continue;
    if (auLever && lireInstant(creeeLe) >= borne(liste)) break;
    if (d.type === 'ajoute') {
      // Un engagement par nom et par jour (12/12) : déjà là (routine, autre ajout), il n'est pas doublé.
      if (liste.some((e) => e.id === d.libelle)) continue;
      liste.push(sansIndefinis({
        id: d.libelle,
        reveilMin: reveilDe(d),
        heureMin: d.heure !== undefined ? minutesDe(d.heure) : undefined,
        obligatoire: d.obligatoire ?? true,
        origine: 'exception' as const,
        repete: d.repete && { depuis: d.date, ...d.repete },
        verification: d.verification,
      }));
    } else if (d.type === 'retire') {
      liste = liste.filter((e) => e.id !== d.engagement);
    } else if (d.type === 'arrete') {
      // Seule la répétition s'arrête : la routine et un ajout d'un seul jour ne sont pas touchés.
      liste = liste.filter((e) => !(e.id === d.engagement && e.repete));
    } else {
      const preparation = d.preparationMin ?? contexte.config.engagements[d.engagement]?.preparationMin ?? PREPARATION_PAR_DEFAUT_MIN;
      liste = liste.map((e) => (e.id === d.engagement ? decaler(e, minutesDe(d.heure), preparation) : e));
    }
  }
  return liste;
}

/**
 * Un engagement ajouté par exception garde son libellé tel qu'il a été saisi, sauf s'il porte le nom
 * d'un engagement de la configuration (séance déplacée à un autre jour) : c'est alors le même
 * engagement, il porte le même nom.
 */
function nomEngagement(e: EngagementDuJour, config: Config): string {
  const libre = e.origine === 'exception' && !Object.hasOwn(config.engagements, e.id);
  return libre ? e.id : e.id.charAt(0).toUpperCase() + e.id.slice(1);
}

/** Engagements du jour D, exceptions appliquées, avec leurs heures en instants UTC. */
export function engagementsPrevus(contexte: Contexte, date: DateLocale): EngagementPrevu[] {
  const { routine } = routineDuJour(contexte.config, date);
  const instant = (minutes: number | undefined) =>
    minutes === undefined ? null : ecrireInstant(instantLocal(date, minutes, routine.fuseau));
  return engagementsDuJour(contexte, date).map((e) => ({
    id: e.id,
    nom: nomEngagement(e, contexte.config),
    reveil: instant(e.reveilMin),
    heure: instant(e.heureMin),
    obligatoire: e.obligatoire,
    origine: e.origine,
    ...(e.repete ? { repete: e.repete } : {}),
    ...(e.verification ? { verification: e.verification } : {}),
  }));
}

/** Préparation donnée à un engagement sans heure qui en reçoit une, faute d'en avoir dans la config. */
export const PREPARATION_PAR_DEFAUT_MIN = 30;

/**
 * Décaler déplace l'heure ; le réveil suit du même écart (préparation conservée). Un engagement
 * sans heure en reçoit une : son réveil devient heure − préparation.
 */
function decaler(e: EngagementDuJour, nouvelleHeure: number, preparationSiSansHeure: number): EngagementDuJour {
  if (e.reveilMin === undefined) return { ...e, heureMin: nouvelleHeure, reveilMin: nouvelleHeure - preparationSiSansHeure };
  const reference = e.heureMin ?? e.reveilMin;
  return { ...e, heureMin: nouvelleHeure, reveilMin: e.reveilMin + nouvelleHeure - reference };
}

function sansIndefinis<T extends object>(objet: T): T {
  return Object.fromEntries(Object.entries(objet).filter(([, v]) => v !== undefined)) as T;
}

// ─── Lever calculé (docs/conception.md §3.1) ──────────────────────────────────
//
// Borne d'un jour D : le plus tôt des réveils de ses engagements à heure (exceptions appliquées),
// plafonnée par le reveil_libre de sa routine. Régularité : deux jours à 6 jours ou moins d'écart
// (fenêtre de 7 jours) ont des levers à moins de `ecart_lever_max` l'un de l'autre. On ne fait
// que baisser : L(D) = min(L(D), L(j) + X) pour |j − D| ≤ 6, jusqu'à stabilité. Un jour mesuré
// est fixe. Un jour sans engagement à heure ne descend pas sous lever_plancher, sauf si la borne
// qui l'y pousse vient d'un engagement : l'engagement gagne.
//
// La série est calculée une fois par bloc de 21 jours, avec 21 jours de marge de chaque côté, et
// gardée tant que la config, les exceptions et les mesures sont les mêmes objets.

const FENETRE_JOURS = 6;
const BLOC_JOURS = 21;
const MARGE_JOURS = 21;
/** Un lundi : origine des blocs (les blocs ne dépendent pas de la date demandée). */
const ORIGINE_DES_BLOCS = '2000-01-03';
const MAX_PASSAGES = 200;

interface BorneDuJour {
  date: DateLocale;
  fuseau: string;
  /** Minutes depuis minuit local du jour. */
  minutes: number;
  /** Aucun engagement à heure : le plancher s'applique. */
  libre: boolean;
  /** La borne vient d'un engagement (et non du plafond reveil_libre). */
  parEngagement: boolean;
}

interface SerieDeLevers {
  debut: DateLocale;
  bornes: BorneDuJour[];
  minutes: number[];
}

const SANS_MESURE: Record<DateLocale, Instant> = {};
const caches = new WeakMap<Config, WeakMap<Exception[], WeakMap<object, Map<string, unknown>>>>();

function cacheDe(contexte: Contexte): Map<string, unknown> {
  let parConfig = caches.get(contexte.config);
  if (!parConfig) caches.set(contexte.config, (parConfig = new WeakMap()));
  let parExceptions = parConfig.get(contexte.exceptions);
  if (!parExceptions) parConfig.set(contexte.exceptions, (parExceptions = new WeakMap()));
  const mesures = contexte.leversMesures ?? SANS_MESURE;
  let cache = parExceptions.get(mesures);
  if (!cache) parExceptions.set(mesures, (cache = new Map()));
  return cache;
}

function bornesDuBloc(contexte: Contexte, debut: DateLocale, n: number): BorneDuJour[] {
  const cache = cacheDe(contexte);
  const cle = `bornes|${debut}|${n}`;
  const deja = cache.get(cle) as BorneDuJour[] | undefined;
  if (deja) return deja;
  const bornes: BorneDuJour[] = [];
  for (let i = 0; i < n; i++) {
    const date = ajouterJours(debut, i);
    const { routine } = routineDuJour(contexte.config, date);
    const plafond = reveilLibre(contexte.config, routine);
    const reveils = engagementsDuJour(contexte, date, true)
      .map((e) => e.reveilMin)
      .filter((r): r is number => r !== undefined);
    const plusTot = reveils.length > 0 ? Math.min(...reveils) : undefined;
    bornes.push({
      date,
      fuseau: routine.fuseau,
      minutes: plusTot === undefined ? plafond : Math.min(plusTot, plafond),
      libre: plusTot === undefined,
      parEngagement: plusTot !== undefined && plusTot <= plafond,
    });
  }
  cache.set(cle, bornes);
  return bornes;
}

/** Minutes depuis minuit local du jour, pour un instant (peut sortir de [0, 1440)). */
function minutesDuJour(date: DateLocale, instant: number, fuseau: string): number {
  return Math.round((instant - instantLocal(date, 0, fuseau)) / MINUTE);
}

// ─── Décalage horaire (CDC §4, 01/11) ─────────────────────────────────────────
//
// Après un séjour dans un autre fuseau, les levers mesurés ne servent pas de référence le temps
// que le corps se recale. Pour planifier un jour au fuseau F, la mesure du jour D est ignorée si :
//   (a) D est dans un autre fuseau que F (écart non nul à la date de D) ;
//   (b) D suit de N jours ou moins un jour E dans un autre fuseau, N = écart horaire entre le
//       fuseau de E et F à la date de E, arrondi à l'heure (Paris → Cayenne fin octobre : 4 h,
//       donc les 4 jours après le retour).
// (b) vaut pour tout jour E des 26 jours précédents (écart maximal entre deux fuseaux) : avec
// plusieurs séjours, c'est le plus contraignant qui l'emporte (le plus récent, sauf si un séjour
// plus ancien a un écart assez grand pour durer plus longtemps).
// Le jour ignoré est alors calculé comme un jour sans mesure ; sa mesure reste son lever.

const RECALAGE_MAX_JOURS = 26;

export type RaisonMesureIgnoree = 'decalage_horaire';

/**
 * Réponses déjà données, par configuration : la réponse ne dépend que d'elle, du jour et du fuseau.
 * Sans cela, chaque série de levers la recalculait pour chaque jour mesuré (27 routines et écarts de
 * fuseaux par jour), et le statut calcule une série par nuit du bilan : c'était le plus gros du
 * temps de calcul de GET /v1/statut (12/12, 503 « exceeded CPU » sur l'offre gratuite de Workers).
 */
const mesuresIgnorees = new WeakMap<Config, Map<string, RaisonMesureIgnoree | null>>();

/** Pourquoi la mesure du jour D ne sert pas de référence pour un jour au fuseau `fuseau`, ou null. */
export function mesureIgnoree(config: Config, date: DateLocale, fuseau: string): RaisonMesureIgnoree | null {
  let connues = mesuresIgnorees.get(config);
  if (!connues) mesuresIgnorees.set(config, (connues = new Map()));
  const cle = `${date}|${fuseau}`;
  const connue = connues.get(cle);
  if (connue !== undefined) return connue;
  const raison = raisonDIgnorer(config, date, fuseau);
  connues.set(cle, raison);
  return raison;
}

function raisonDIgnorer(config: Config, date: DateLocale, fuseau: string): RaisonMesureIgnoree | null {
  const autre = (jour: DateLocale) => ecartDeFuseauxMin(jour, routineDuJour(config, jour).routine.fuseau, fuseau);
  if (autre(date) !== 0) return 'decalage_horaire';
  for (let n = 1; n <= RECALAGE_MAX_JOURS; n++) {
    if (n <= Math.round(autre(ajouterJours(date, -n)) / 60)) return 'decalage_horaire';
  }
  return null;
}

/** La dernière date mesurée strictement avant `date`, ou '' : seules les mesures d'avant comptent. */
function derniereMesureAvant(contexte: Contexte, date: DateLocale): DateLocale {
  let derniere = '';
  for (const d of Object.keys(contexte.leversMesures ?? {})) if (d < date && d > derniere) derniere = d;
  return derniere;
}

/**
 * Série des levers prévus autour de `date`, avec pour jours fixes les levers mesurés avant
 * `date` : c'est le plan tel qu'il se calculait la veille au soir. Les mesures ignorées pour
 * décalage horaire (vu du fuseau de `date`) ne fixent rien.
 */
function serieDeLevers(contexte: Contexte, date: DateLocale): SerieDeLevers {
  const rang = Math.floor(ecartJours(ORIGINE_DES_BLOCS, date) / BLOC_JOURS) * BLOC_JOURS;
  const debut = ajouterJours(ORIGINE_DES_BLOCS, rang - MARGE_JOURS);
  const coupure = derniereMesureAvant(contexte, date);
  const fuseau = routineDuJour(contexte.config, date).routine.fuseau;
  const cache = cacheDe(contexte);
  const cle = `serie|${debut}|${coupure}|${fuseau}`;
  const deja = cache.get(cle) as SerieDeLevers | undefined;
  if (deja) return deja;

  const { sommeil } = contexte.config;
  const ecart = reglagesDuLever(contexte.config).ecartLeverMaxMin;
  const plancher = minutesDe(sommeil.leverPlancher);
  const bornes = bornesDuBloc(contexte, debut, BLOC_JOURS + 2 * MARGE_JOURS);
  const minutes = bornes.map((b) => b.minutes);
  const parEngagement = bornes.map((b) => b.parEngagement);
  const fixe = bornes.map(() => false);
  bornes.forEach((b, i) => {
    const mesure = contexte.leversMesures?.[b.date];
    if (mesure === undefined || b.date > coupure || mesureIgnoree(contexte.config, b.date, fuseau)) return;
    // Une série par nuit relue : la minute d'un lever mesuré est la même dans toutes, on la garde.
    const cleMesure = `mesure|${b.date}`;
    let minute = cache.get(cleMesure) as number | undefined;
    if (minute === undefined) cache.set(cleMesure, (minute = minutesDuJour(b.date, lireInstant(mesure), b.fuseau)));
    minutes[i] = minute;
    parEngagement[i] = false;
    fixe[i] = true;
  });

  // Point fixe : chaque passage ne fait que baisser des valeurs entières, il s'arrête donc ; la
  // borne du nombre de passages n'est qu'un garde-fou (une chaîne avance d'au moins 6 jours par passage).
  for (let change = true, passe = 0; change && passe < MAX_PASSAGES; passe++) {
    change = false;
    for (let i = 0; i < bornes.length; i++) {
      if (fixe[i]) continue;
      for (let j = Math.max(0, i - FENETRE_JOURS); j <= Math.min(bornes.length - 1, i + FENETRE_JOURS); j++) {
        if (j === i) continue;
        let candidat = minutes[j]! + ecart;
        if (candidat >= minutes[i]!) continue;
        const viaEngagement = parEngagement[j]!;
        if (bornes[i]!.libre && !viaEngagement) candidat = Math.max(candidat, plancher);
        if (candidat >= minutes[i]!) continue;
        minutes[i] = candidat;
        parEngagement[i] = viaEngagement;
        change = true;
      }
    }
  }
  const serie = { debut, bornes, minutes };
  cache.set(cle, serie);
  return serie;
}

/** Lever calculé de D (borne, régularité, plancher), sans l'effet d'« avancer le coucher ». */
export function leverCalcule(contexte: Contexte, date: DateLocale): number {
  const serie = serieDeLevers(contexte, date);
  const i = ecartJours(serie.debut, date);
  return instantLocal(date, serie.minutes[i]!, serie.bornes[i]!.fuseau);
}

/** Lever mesuré de D (fin de la nuit principale), ou null. */
export function leverMesure(contexte: Contexte, date: DateLocale): number | null {
  const m = contexte.leversMesures?.[date];
  return m === undefined ? null : lireInstant(m);
}

/** Durée de la nuit, du coucher au lever : cible + endormissement. */
function nuitPrevueMs(contexte: Contexte): number {
  const { sommeil } = contexte.config;
  return (sommeil.cibleMin + reglagesDuLever(contexte.config).endormissementMin) * MINUTE;
}

/**
 * Lever prévu de D = le lever calculé. Se coucher plus tôt (« je vais dormir », coucher avancé)
 * ne touche jamais au lever : l'avance rembourse la dette (CDC §4, 01/11 : lever fixe).
 */
export function leverPrevu(contexte: Contexte, date: DateLocale): number {
  return leverCalcule(contexte, date);
}

/**
 * Lever de D, qui borne les journées : toujours le lever PRÉVU (CDC §4, 01/11 : « la montre ne
 * raccourcit jamais la nuit en cours »). Un réveil mesuré trop tôt (nuit coupée, montre mal
 * lue) ne finit pas la nuit et ne déverrouille rien ; les levers mesurés ne servent qu'aux jours
 * suivants (régularité), à la dette et aux journaux.
 */
export function lever(contexte: Contexte, date: DateLocale): number {
  return leverPrevu(contexte, date);
}

/** Coucher prévu de la nuit D = lever calculé de D + 1 − cible − endormissement. */
export function coucherPrevu(contexte: Contexte, date: DateLocale): number {
  return leverCalcule(contexte, ajouterJours(date, 1)) - nuitPrevueMs(contexte);
}

function exceptionsDeNuit(contexte: Contexte, nuit: DateLocale): Exception[] {
  return exceptionsTriees(contexte.exceptions).filter(
    (e) => (e.demande.type === 'coucher' || e.demande.type === 'avancer_coucher' || e.demande.type === 'sous_plancher') && e.demande.nuit === nuit,
  );
}

/**
 * 12/12 : la nuit est en mode « sous le plancher » si sa dernière exception de nuit est
 * `sous_plancher` (« Je vais dormir » ou un coucher redonné ensuite y mettent fin). Renvoie
 * l'instant de l'entrée, ou undefined.
 */
export function sousPlancherDepuis(contexte: Contexte, nuit: DateLocale): Instant | undefined {
  const derniere = exceptionsDeNuit(contexte, nuit).at(-1);
  return derniere?.demande.type === 'sous_plancher' ? derniere.creeeLe : undefined;
}

/**
 * Les exceptions de coucher donnent une heure absolue : la dernière créée l'emporte. En mode
 * « sous le plancher » (12/12), plus de coucher : la nuit ne commence pas avant le lever suivant.
 */
export function coucherApplique(contexte: Contexte, nuit: DateLocale): number {
  const derniere = exceptionsDeNuit(contexte, nuit).at(-1)?.demande;
  if (!derniere) return coucherPrevu(contexte, nuit);
  if (derniere.type === 'sous_plancher') return lever(contexte, ajouterJours(nuit, 1));
  if (derniere.type === 'avancer_coucher') return lireInstant(derniere.a);
  if (derniere.type !== 'coucher') throw new Error('exception de coucher attendue');
  const { routine } = routineDuJour(contexte.config, nuit);
  return instantCoucher(nuit, derniere.heure, routine.fuseau);
}

/** "HH:MM" de coucher pour la nuit D : de 12:00 à 23:59 le jour D, de 00:00 à 11:59 le lendemain. */
export function instantCoucher(nuit: DateLocale, heure: string, fuseau: string): number {
  const minutes = minutesDe(heure);
  return instantLocal(minutes >= 12 * 60 ? nuit : ajouterJours(nuit, 1), minutes, fuseau);
}

// ─── Journée ──────────────────────────────────────────────────────────────────

/** Conditions d'heure d'une conjonction (`tous` imbriqués compris) dont la borne `apres` cite `$ouverture`. */
function heuresDOuverture(conditions: Condition[]): ConditionHeure[] {
  return conditions.flatMap((c): ConditionHeure[] => {
    if (typeof c !== 'object') return [];
    if ('tous' in c) return heuresDOuverture(c.tous);
    if ('heure' in c && c.heure.apres !== undefined && variableDe(c.heure.apres) === 'ouverture') return [c.heure];
    return [];
  });
}

/**
 * Ouverture : paramètre `ouverture` du premier mode actif qui en a un, plus le prix du report.
 * Si une condition d'heure de ce mode qui cite `$ouverture` a un `prorata` (02/12), l'ouverture
 * est celle que jugent ses conditions : la plus tardive de leurs bornes `apres` (dimanche : P1/P2
 * et retards). Jamais après le coucher.
 */
function ouverture(contexte: Contexte, base: Journee): number {
  const { config } = contexte;
  const { date, fuseau } = base;
  const { routine } = routineDuJour(config, date);
  const jour = jourSemaine(date);
  const leverD = lireInstant(base.lever);
  const coucher = lireInstant(base.coucherApplique);
  for (const mode of modesActifs(routine, jour)) {
    const parametres = parametresDuMode(config, routine, mode, jour);
    if (parametres.ouverture === undefined) continue;
    const heures = heuresDOuverture([config.modes[mode]!.quand, ...(routine.jours[jour]?.conditionsEnPlus?.[mode] ?? [])]);
    if (heures.some((h) => h.prorata !== undefined)) {
      const env = { config, faits: contexte.faits, journee: base, instant: leverD, parametres };
      return Math.min(Math.max(...heures.map((h) => bornes(h, env).apres!)), coucher);
    }
    const t = resoudreExpression(parametres.ouverture, { date, fuseau, lever: leverD, coucher, parametres });
    return Math.min(t + base.prixDuReportMin * MINUTE, coucher);
  }
  return coucher;
}

/** Détail de l'ouverture au prorata de la journée `j` (02/12) ; vide sans condition `prorata`. */
export function detailOuverture(contexte: Contexte, j: Journee): DetailProrata[] {
  const { config } = contexte;
  const { routine } = routineDuJour(config, j.date);
  const jour = jourSemaine(j.date);
  const lever = lireInstant(j.lever);
  const coucher = lireInstant(j.coucherApplique);
  for (const mode of modesActifs(routine, jour)) {
    const parametres = parametresDuMode(config, routine, mode, jour);
    if (parametres.ouverture === undefined) continue;
    const heures = heuresDOuverture([config.modes[mode]!.quand, ...(routine.jours[jour]?.conditionsEnPlus?.[mode] ?? [])]);
    const repere = { date: j.date, fuseau: j.fuseau, lever, coucher, parametres };
    const env = { config, faits: contexte.faits, journee: j, instant: lever, parametres };
    return heures.flatMap((h): DetailProrata[] => {
      if (!h.prorata) return [];
      const decalage = h.decalePar === 'prix_du_report' ? j.prixDuReportMin * MINUTE : 0;
      const borne = (t: number) => ecrireInstant(Math.min(t, coucher));
      const normale = resoudreExpression(h.apres!, repere);
      const a = avancement(config, contexte.faits, j.date, lever, h.prorata.taches);
      return [{
        taches: h.prorata.taches,
        faites: a.faites,
        total: a.total,
        ouverture: borne(bornes(h, env).apres!),
        siToutFait: borne(normale + decalage),
        siRienFait: borne(a.total === 0 ? normale + decalage : Math.max(resoudreExpression(h.prorata.rienFait, repere), normale) + decalage),
        bonusDes: h.prorata.plancherBonus === undefined ? null : borne(resoudreExpression(h.prorata.plancherBonus, repere) + decalage),
        reportMin: Math.round(decalage / MINUTE),
      }];
    });
  }
  return [];
}

/**
 * Le sommeil de la journée D : son lever, son coucher appliqué et la dette de sa nuit, sans
 * l'ouverture de la soirée ni le prix du report. C'est tout ce qu'il faut pour relire des nuits
 * passées (bilan de plusieurs semaines, levers mesurés) : mêmes valeurs que `journee`, qui s'en
 * sert, pour une fraction du calcul (12/12, 503 « exceeded CPU »).
 */
export function sommeilDuJour(contexte: Contexte, date: DateLocale): SommeilDuJour {
  const { config } = contexte;
  const coucher = coucherApplique(contexte, date);
  return {
    date,
    fuseau: routineDuJour(config, date).routine.fuseau,
    lever: ecrireInstant(lever(contexte, date)),
    coucherApplique: ecrireInstant(coucher),
    // Dette prévue : comptée sur le lever prévu (le plan), endormissement déduit. Jamais plus
    // qu'une nuit entière (12/12 : sans coucher, le sommeil prévu est nul, pas négatif).
    detteNuitMin: config.sommeil.cibleMin - Math.max(0, (leverPrevu(contexte, ajouterJours(date, 1)) - coucher) / MINUTE - reglagesDuLever(config).endormissementMin),
  };
}

export function journee(contexte: Contexte, date: DateLocale): Journee {
  const { config } = contexte;
  const { nom, routine } = routineDuJour(config, date);
  const sommeil = sommeilDuJour(contexte, date);
  const base: Journee = {
    ...sommeil,
    routine: nom,
    engagements: engagementsDuJour(contexte, date).map((e) => e.id),
    leverSuivant: ecrireInstant(lever(contexte, ajouterJours(date, 1))),
    coucherPrevu: ecrireInstant(coucherPrevu(contexte, date)),
    ouverture: sommeil.coucherApplique,
    prixDuReportMin: prixDuReport(config, contexte.faits, date, routine.fuseau),
    decisionDeNuitPrise: contexte.exceptions.some((e) => e.pendantNuit && (e.nuitDecision ?? nuitDe(e.demande)) === date),
    ...(() => {
      const depuis = sousPlancherDepuis(contexte, date);
      return depuis === undefined ? {} : { sousPlancherDepuis: depuis };
    })(),
  };
  return { ...base, ouverture: ecrireInstant(ouverture(contexte, base)) };
}

/** La journée D telle que lever(D) ≤ maintenant < lever(D+1). */
export function journeeCourante(contexte: Contexte): Journee {
  const t = lireInstant(contexte.maintenant);
  const parDefaut = contexte.config.routines[contexte.config.routineParDefaut]!;
  let date = dateLocale(t, routineDuJour(contexte.config, dateLocale(t, parDefaut.fuseau)).routine.fuseau);
  for (let essai = 0; essai < 8; essai++) {
    if (t < lever(contexte, date)) date = ajouterJours(date, -1);
    else if (t >= lever(contexte, ajouterJours(date, 1))) date = ajouterJours(date, 1);
    else return journee(contexte, date);
  }
  throw new Error(`aucune journée ne contient l'instant ${contexte.maintenant}`);
}
