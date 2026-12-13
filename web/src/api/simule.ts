// API simulée en mémoire (VITE_API_SIMULEE=1), pour développer et tester sans serveur.
// Horaires fictifs repris de config/exemple.yaml. Le fuseau est celui du navigateur, pour que la
// journée simulée suive celle de la personne qui développe. Ce n'est pas le moteur : seules les
// règles visibles par l'interface (§3.4 exceptions, §4.5 sessions) sont reproduites, simplifiées.
import { dettesHebdomadaires, nuitsDeLaSemaine, SEMAINES_DE_BILAN, semaineAffichee } from '../../../core/src/dette';
import { memePhrase } from '../../../core/src/exceptions';
import { dateCourte, JOURS_SEMAINE, jourSemaine } from '../../../core/src/temps';
import type { DateLocale, HeureLocale } from '../../../core/src/types';
import { RAISON_MIN, longueurRaison } from '@/lib/decisionNuit';
import { ajouterJours, dateLocale, formaterDuree, formaterHeure, heureLocale, instantLocal, jourDeSemaine, versInstant } from '@/lib/temps';
import type {
  ActionsStatut,
  ApiFocus,
  AppBloquee,
  ArretsSemaine,
  CorpsDecalageSuite,
  CorpsDeplacement,
  CorpsException,
  DemandeException,
  EngagementDemain,
  EngagementVerifie,
  EtatEngagement,
  EtapeParcours,
  EtatTodoist,
  Exception,
  Journee,
  ListeTachesBloquantes,
  Phase,
  PrixDeplacement,
  PrixException,
  RegulariteCouchers,
  RegulariteLevers,
  RepetitionAffichee,
  ReponseEngagements,
  ReponseGroupes,
  GroupeApps,
  SessionPassee,
  Suivi,
  ReponseStatut,
  ReponseTaches,
  SessionOuverte,
  SortieMode,
  StatutAppareil,
  StatutEngagement,
  TacheBloquante,
  TacheSession,
  TypeAppareil,
  UsageEtiquette,
} from './contrat';
import { ErreurFocus } from './erreur';
import { prixNet } from './prix';

const MINUTE = 60_000;
const CIBLE_MIN = 8 * 60;
const MINIMUM_MIN = 7 * 60;
const PLANCHER_NUIT_MIN = 6 * 60;
const REVEIL_LIBRE = '07:00';
const PRIX_DU_REPORT_MIN = 20;
const ATTENTES_S = [0, 3, 5, 10, 15, 20];
const EXPIRATION_QUESTION_S = 60;
const DELAI_NOUVELLE_TACHE_MIN = 15;
/** Raison exigée pour ouvrir une session (dans la vraie configuration : `sessions.raison_min`). */
const RAISON_SESSION_MIN = 20;
const PLAFOND_SESSIONS_MIN = 180;
/** Dettes fictives des sept dernières nuits, en minutes (négatif = avance). */
const DETTES_FICTIVES = [35, -10, 50, 0, 75, 20, -25];
/** Sommeil mesuré fictif (montre) : la plus ancienne nuit n'a pas de mesure. */
const MESURES_FICTIVES: (null | { legere: number; profonde: number; rem: number; eveil: number })[] = [
  null,
  { legere: 250, profonde: 95, rem: 105, eveil: 25 },
  { legere: 230, profonde: 70, rem: 85, eveil: 40 },
  { legere: 255, profonde: 100, rem: 110, eveil: 20 },
  { legere: 210, profonde: 65, rem: 80, eveil: 35 },
  { legere: 240, profonde: 85, rem: 95, eveil: 30 },
  { legere: 262, profonde: 92, rem: 104, eveil: 18 },
];
/** Sieste fictive : journée (indice dans les sept nuits), début local et minutes dormies. */
const SIESTE_FICTIVE = { indice: 3, debut: '15:00', minutes: 60 } as const;
/** Sieste fictive du jour, visible une fois finie (13:00–13:50, 45 min dormies). */
const SIESTE_DU_JOUR = { debut: '13:00', duree: 50, minutes: 45 } as const;
/**
 * Nuits fictives plus anciennes que les sept barres (J−8, J−9, …), pour la semaine en cours et
 * les bilans des semaines closes : minutes dormies (null : pas de mesure) et sieste de la journée.
 */
const ANCIENNES_FICTIVES: { endormi: number | null; sieste?: number }[] = [
  { endormi: 440 }, { endormi: 470, sieste: 40 }, { endormi: null }, { endormi: 415 }, { endormi: 495 }, { endormi: 430 }, { endormi: 455 },
  { endormi: 400 }, { endormi: 510 }, { endormi: 445, sieste: 60 }, { endormi: 380 }, { endormi: 470 }, { endormi: 465 }, { endormi: 490 },
  { endormi: 420 }, { endormi: 500 }, { endormi: 480 }, { endormi: 435, sieste: 30 }, { endormi: 510 }, { endormi: 455 }, { endormi: 490 },
  { endormi: 480 }, { endormi: 495 }, { endormi: 450 }, { endormi: 485 }, { endormi: 430 }, { endormi: 470 }, { endormi: 440 },
];
/** Semaine posée par le scénario « dette » quand les nuits fictives n'en laissent pas. */
const SEMAINE_DETTE = { dette_min: 245, rattrape_min: 65, reste_min: 180 } as const;
/** Nuit fictive que la montre a marquée incomplète. */
const INCOMPLETE_FICTIVE = 4;
/** Levers mesurés fictifs des 7 derniers jours : écart au prévu en minutes (null : pas de mesure). */
const ECARTS_LEVERS_FICTIFS: (number | null)[] = [null, 2, 25, -8, 40, 10, 6];
const ECART_LEVER_MAX_MIN = 120;
/** Endormissements fictifs des 7 nuits : écart au coucher prévu en minutes (null : pas de mesure, dont la nuit incomplète). */
const ECARTS_COUCHERS_FICTIFS: (number | null)[] = [null, 15, 70, -10, null, 205, 25];
// La vraie API pose la question après 25 min (PC) ou 10 min (iPhone) ; 30 s suffisent pour essayer.
const INTERVALLE_QUESTION_SIMULE_S = 30;

const CATALOGUE: Record<string, { nom: string; domaines: string[]; iphone?: string }> = {
  youtube: { nom: 'YouTube', domaines: ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'], iphone: 'com.google.ios.youtube' },
  x: { nom: 'X', domaines: ['x.com', 'twitter.com', 'www.x.com'], iphone: 'com.atebits.Tweetie2' },
  chatgpt: { nom: 'ChatGPT', domaines: ['chatgpt.com', 'chat.openai.com'], iphone: 'com.openai.chat' },
  gemini: { nom: 'Gemini', domaines: ['gemini.google.com'], iphone: 'com.google.gemini' },
  claude_ai: { nom: 'Claude', domaines: ['claude.ai'], iphone: 'com.anthropic.claude' },
  gmail: { nom: 'Gmail', domaines: ['mail.google.com', 'gmail.com'], iphone: 'com.google.Gmail' },
  safari: { nom: 'Safari', domaines: [], iphone: 'com.apple.mobilesafari' },
};
const BLOQUEES_WORK = ['chatgpt', 'gemini', 'claude_ai', 'youtube', 'x', 'safari'];
/** Groupes du catalogue, comme dans l'exemple de config (noms tels que l'API les donne). */
const GROUPES: { id: string; nom: string; apps: string[] }[] = [
  { id: 'divertissement', nom: 'Divertissement', apps: ['youtube', 'x'] },
  { id: 'ia_conversationnelle', nom: 'IA conversationnelle', apps: ['chatgpt', 'gemini', 'claude_ai'] },
  { id: 'navigateurs', nom: 'Navigateurs', apps: ['safari'] },
];

interface EngagementSimule {
  nom: string;
  /** null = sans heure : ne fixe pas le réveil. */
  heure: HeureLocale | null;
  preparationMin: number;
  obligatoire: boolean;
}
const ENGAGEMENTS: Record<string, EngagementSimule> = {
  sport: { nom: 'Sport', heure: '06:00', preparationMin: 30, obligatoire: true },
  travail: { nom: 'Travail', heure: '06:30', preparationMin: 0, obligatoire: true },
  revisions: { nom: 'Révisions', heure: null, preparationMin: 30, obligatoire: false },
};
/** Engagements vérifiés par une séance mesurée (salle). */
const VERIFIES = ['sport'];
/** Jours obligatoires passés sans séance, comptés à rebours depuis hier (1 = le plus récent). */
const SEANCES_MANQUEES = [2];
/** Index = jour de semaine (0 = dimanche). */
const ENGAGEMENTS_PAR_JOUR: string[][] = [
  [],
  ['sport', 'travail', 'revisions'],
  ['travail', 'revisions'],
  ['sport', 'travail', 'revisions'],
  ['travail', 'revisions'],
  ['sport', 'travail'],
  ['sport'],
];
/** Le samedi, la séance est sans heure et facultative. */
const SURCHARGES_PAR_JOUR: Partial<Record<number, Record<string, Partial<EngagementSimule>>>> = {
  6: { sport: { heure: null, obligatoire: false } },
};
const PREPARATION_PAR_DEFAUT_MIN = 30;

function engagementDuJour(id: string, date: DateLocale): EngagementSimule | undefined {
  const e = ENGAGEMENTS[id];
  return e && { ...e, ...SURCHARGES_PAR_JOUR[jourDeSemaine(date)]?.[id] };
}
/** null = « $coucher - 2h ». */
const OUVERTURE_PAR_JOUR: (HeureLocale | null)[] = ['14:00', null, null, null, null, '18:00', '14:00'];

const APPAREILS: { appareil: string; type: TypeAppareil }[] = [
  { appareil: 'pc_linux', type: 'pc_linux' },
  { appareil: 'pc_windows', type: 'pc_windows' },
  { appareil: 'iphone', type: 'iphone' },
];

interface TacheSimulee {
  id: string;
  nom: string;
  priorite: TacheSession['priorite'];
  creeeLe: number;
}

interface SessionInterne {
  session: SessionOuverte;
  prochaineQuestion: number | null;
}

export interface OptionsSimulation {
  maintenant?: () => number;
  fuseau?: string;
  /** Délai artificiel de chaque réponse, pour voir les états de chargement. */
  latenceMs?: number;
  /**
   * Place l'horloge simulée dans cette phase de la journée en cours (`?phase=nuit` dans l'URL en
   * mode simulé) : utile pour les captures. L'horloge avance ensuite normalement. Chaque phase
   * vient avec ses faits (voir FAITS_PAR_PHASE), sauf si `faits` les précise.
   */
  phase?: Phase;
  /**
   * `dette` (`?scenario=dette`) : soirée tout juste ouverte, dette de la semaine à rattraper (posée
   * si les nuits fictives n'en laissent pas, le lundi par exemple) : la proposition de rattraper le
   * sommeil s'affiche, avec toute la soirée à choisir sur le curseur.
   */
  scenario?: 'dette';
  faits?: Partial<FaitsSimules>;
  /** Étiquettes Todoist à donner pour introuvables (`?etiquettes_manquantes=planning,recap`) : l'alerte s'affiche. */
  etiquettesManquantes?: string[];
  /** Arrêts de Focus cette semaine (`?arrets=1`) : l'alerte s'affiche, avec une nuit coupée et un arrêt sans trace. */
  arrets?: boolean;
  /** Soirée : deux compteurs (tâches, retards) loin du but, pour voir ce qu'on gagne à tout finir. */
  retards?: boolean;
  /** Régularité : une bande par jour, qui dérive vers plus tard (la zone du 13/12). */
  zone?: boolean;
  /** Groupes d'apps de départ (défaut : un groupe « Claude »). */
  groupes?: GroupeApps[];
  /** Recherche rapide (`sessions.recherche_rapide` de la configuration) : quota de 20 min par jour. */
  rechercheRapide?: boolean;
  /**
   * Règles de nuit du 12/12 (`sommeil.nuit` de la configuration) : le coucher recule encore après le
   * verrou, par pas de 30 min, et on peut renoncer au coucher (mode « −6 h »). Sans l'option : règles
   * du 02/12 (une nuit commencée ne se rouvre plus).
   */
  nuit?: boolean;
}

/** Valeurs de `sommeil.nuit` dans la simulation. */
const NUIT_SIMULEE = { pasMaxMin: 30, raisonVerrou: 100, raisonSousPlancher: 200, retirables: ['sport'] };

/** Faits Todoist que les conditions des modes lisent (§2.6), figés dans la simulation. */
export interface FaitsSimules {
  planningFait: boolean;
  /** Tâches P1/P2 du jour non terminées. */
  prioritairesRestantes: number;
  recapFait: boolean;
}

const FAITS_PAR_DEFAUT: FaitsSimules = { planningFait: true, prioritairesRestantes: 0, recapFait: true };
// Journée : planning pas encore fait (journée verrouillée sur les PC). Soirée : l'heure d'ouverture
// est passée mais il reste 2 tâches prioritaires (travail). Nuit : tout est fait.
const FAITS_PAR_PHASE: Record<Phase, FaitsSimules> = {
  journee: { planningFait: false, prioritairesRestantes: 2, recapFait: true },
  soiree: { planningFait: true, prioritairesRestantes: 2, recapFait: true },
  nuit: FAITS_PAR_DEFAUT,
  sans_coucher: FAITS_PAR_DEFAUT,
};
/** La journée verrouillée ne concerne que les PC, comme dans l'exemple de config. */
const APPAREILS_MATIN: TypeAppareil[] = ['pc_linux', 'pc_windows'];
const APPAREIL_PRINCIPAL = 'pc_linux';

const enMinutes = (h: HeureLocale) => {
  const [a, b] = h.split(':').map(Number);
  return (a ?? 0) * 60 + (b ?? 0);
};
const versHeure = (minutes: number) => {
  const m = Math.max(0, minutes);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
// Copie par JSON, comme un passage par le réseau ; `undefined` (réponse sans corps) reste tel quel.
const copie = <T,>(valeur: T): T => (valeur === undefined ? valeur : (JSON.parse(JSON.stringify(valeur)) as T));
const minuscule = (texte: string) => texte.charAt(0).toLowerCase() + texte.slice(1);
const majuscule = (texte: string) => texte.charAt(0).toUpperCase() + texte.slice(1);

/** Comme le moteur : « 2 tâches restantes dont 1 en retard » (une sur deux est en retard). */
function detailPrioritaires(n: number, _date: DateLocale): string {
  const total = `${n} tâche${n > 1 ? 's' : ''} restante${n > 1 ? 's' : ''}`;
  return n < 2 ? total : `${total} dont ${Math.floor(n / 2)} en retard`;
}
// Tâches fictives qui retiennent la soirée (P1/P2), dont une au titre long pour l'ellipse.
const TITRES_PRIORITAIRES = [
  'Exercices de probabilités',
  'Fiche de révision : suites numériques et limites, avec les exercices corrigés du manuel',
  'Envoyer le devis signé',
  'Réviser le chapitre sur les graphes',
  'Rendre le DM de physique',
];

const PRIORITES_SIMULEES = ['p1', 'p2', 'p2', 'p1', 'p2'] as const;

/** Comme l'API : les n tâches de `detailPrioritaires` (la moitié en retard), P1 puis échéance, 3 montrées. */
function tachesBloquantesSimulees(n: number, date: DateLocale): ListeTachesBloquantes {
  const enRetard = n < 2 ? 0 : Math.floor(n / 2);
  const taches: TacheBloquante[] = Array.from({ length: n }, (_, i) => {
    const echeance = i < enRetard ? ajouterJours(date, -(i + 1)) : date;
    return {
      id: `p${i + 1}`,
      titre: TITRES_PRIORITAIRES[i % TITRES_PRIORITAIRES.length]!,
      priorite: PRIORITES_SIMULEES[i % PRIORITES_SIMULEES.length]!,
      echeance,
      en_retard: echeance < date,
    };
  });
  taches.sort((a, b) => a.priorite.localeCompare(b.priorite) || (a.echeance ?? '').localeCompare(b.echeance ?? ''));
  return { total: n, taches: taches.slice(0, 3) };
}
const HEURE_VALIDE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_VALIDE = /^\d{4}-\d{2}-\d{2}$/;

function fuseauDuNavigateur(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function nuitDe(demande: DemandeException): DateLocale {
  return 'nuit' in demande ? demande.nuit : ajouterJours(demande.date, -1);
}

export function creerApiSimulee(options: OptionsSimulation = {}): ApiFocus {
  const horloge = options.maintenant ?? (() => Date.now());
  const fuseau = options.fuseau ?? fuseauDuNavigateur();
  const latenceMs = options.latenceMs ?? 0;
  const phaseVoulue = options.scenario === 'dette' ? 'soiree' : options.phase;
  const faits: FaitsSimules = { ...(phaseVoulue ? FAITS_PAR_PHASE[phaseVoulue] : FAITS_PAR_DEFAUT), ...options.faits };
  const exceptions: Exception[] = [];
  /** Icône choisie pour chaque engagement (réglage d'affichage). */
  const icones: Record<string, string> = {};
  let decalage = 0;
  const maintenant = () => horloge() + decalage;
  if (options.scenario === 'dette') decalage = ouverture(dateCourante(horloge()), exceptions) + 10 * MINUTE - horloge();
  else if (options.phase) decalage = instantDansPhase(options.phase, horloge()) - horloge();
  const debut = maintenant();
  const regleNuit = options.nuit ? NUIT_SIMULEE : null;
  // `?phase=sans_coucher` : la nuit a commencé et le coucher a été levé il y a 50 min.
  if (options.phase === 'sans_coucher' && regleNuit) {
    exceptions.push({
      id: 'e_mode',
      demande: { type: 'sous_plancher', nuit: dateCourante(debut) },
      creeeLe: versInstant(debut - 50 * MINUTE),
      raison: 'Rendu à finir cette nuit.',
      pendantNuit: true,
    });
  }

  const taches: TacheSimulee[] = [
    { id: 't1', nom: 'Exercices de probabilités', priorite: 'p1', creeeLe: debut - 3 * 60 * MINUTE },
    { id: 't2', nom: 'Fiche de révision : suites numériques', priorite: 'p2', creeeLe: debut - 50 * MINUTE },
    { id: 't3', nom: 'Relire le chapitre 4', priorite: 'p3', creeeLe: debut - 5 * MINUTE },
    { id: 't4', nom: "Préparer l'exposé d'histoire", priorite: 'p4', creeeLe: debut - 24 * 60 * MINUTE },
  ];
  let sessions: SessionInterne[] = [];
  /** Sessions finies pendant la démonstration, pour l'historique. */
  const finies: SessionPassee[] = [];
  const passee = (s: SessionOuverte, t: number, motif: SessionPassee['motif_fin'], raison: string | null): SessionPassee => ({
    id: s.id,
    type: 'travail',
    tache: s.tache,
    appareil: s.appareil,
    apps: s.apps.map((id) => ({ id, nom: CATALOGUE[id]?.nom ?? id })),
    ouverte_le: s.ouverte_le,
    fermee_le: motif === null ? null : versInstant(t),
    motif_fin: motif,
    raison,
    duree_min: Math.max(0, Math.round((t - Date.parse(s.ouverte_le)) / MINUTE)),
  });
  /** Raison donnée à l'ouverture de chaque session ouverte. */
  const raisons = new Map<string, string>();
  /** Recherche rapide : quota du jour et secondes déjà consommées par les recherches finies. */
  const QUOTA_RECHERCHE_S = 20 * 60;
  let rechercheFinieS = 0;
  const rechercheUtiliseeS = (t: number) =>
    rechercheFinieS + sessions.filter((s) => s.session.type === 'recherche_rapide').reduce((total, s) => total + Math.max(0, Math.floor((t - Date.parse(s.session.ouverte_le)) / 1000)), 0);
  /** Groupes d'apps de l'utilisateur (12/12) ; la démonstration part d'un groupe déjà créé. */
  let groupesApps: GroupeApps[] = options.groupes ?? [{ id: 'g_demo_claude', nom: 'Claude', apps: ['claude_ai'], preselection: false }];
  const reponseGroupes = (): ReponseGroupes => ({
    groupes: copie(groupesApps),
    catalogue: Object.entries(CATALOGUE).map(([id, a]) => ({ id, nom: a.nom })).sort((a, b) => a.nom.localeCompare(b.nom, 'fr')),
  });
  const continues = new Map<string, number>();
  let compteur = 0;

  // ─── Journée ────────────────────────────────────────────────────────────────

  interface EngagementDuJour {
    nom: string;
    /** Minutes depuis minuit (null = sans heure). */
    heure: number | null;
    reveil: number | null;
    obligatoire: boolean;
    origine: 'routine' | 'exception';
    /** Engagement répété créé depuis l'interface : sa règle. */
    repete?: RepetitionAffichee;
    /** Preuve portée par l'ajout. */
    suivi?: Suivi;
  }

  /** Comme le moteur : un ajout répété vaut chaque jour de sa règle, un arrêt vaut pour toute la suite. */
  function concerne(d: DemandeException, date: DateLocale): boolean {
    if (!('date' in d)) return false;
    if (d.type === 'arrete') return date >= d.date;
    if (d.type === 'ajoute' && d.repete) {
      return date >= d.date && (d.repete.jusqu === undefined || date <= d.repete.jusqu) && d.repete.jours.includes(jourSemaine(date));
    }
    return d.date === date;
  }

  function engagementsDuJour(date: DateLocale, liste: Exception[]): Map<string, EngagementDuJour> {
    const resultat = new Map<string, EngagementDuJour>();
    for (const id of ENGAGEMENTS_PAR_JOUR[jourDeSemaine(date)] ?? []) {
      const e = engagementDuJour(id, date);
      if (!e) continue;
      const heure = e.heure === null ? null : enMinutes(e.heure);
      resultat.set(id, { nom: e.nom, heure, reveil: heure === null ? null : heure - e.preparationMin, obligatoire: e.obligatoire, origine: 'routine' });
    }
    for (const { demande: d } of liste) {
      if (!concerne(d, date)) continue;
      if (d.type === 'ajoute') {
        // Un engagement par nom et par jour : déjà là, il n'est pas doublé.
        if (resultat.has(d.libelle)) continue;
        const heure = d.heure ? enMinutes(d.heure) : null;
        const reveil = d.reveil ? enMinutes(d.reveil) : heure === null ? null : heure - (d.preparationMin ?? 0);
        // Un engagement connu ajouté un autre jour (séance déplacée) garde son nom.
        resultat.set(d.libelle, {
          nom: ENGAGEMENTS[d.libelle]?.nom ?? d.libelle,
          heure,
          reveil,
          obligatoire: d.obligatoire ?? true,
          origine: 'exception',
          ...(d.repete ? { repete: { depuis: d.date, jours: d.repete.jours, jusqu: d.repete.jusqu ?? null } } : {}),
          ...(d.verification ? { suivi: { mesure: d.verification.mesure, etiquette: d.verification.etiquette ?? null } } : {}),
        });
      } else if (d.type === 'arrete') {
        // Seule la répétition s'arrête : la routine et un ajout d'un seul jour ne sont pas touchés.
        if (resultat.get(d.engagement)?.repete) resultat.delete(d.engagement);
      } else if (d.type === 'retire') {
        resultat.delete(d.engagement);
      } else if (d.type === 'decale') {
        const e = resultat.get(d.engagement);
        if (e) {
          const heure = enMinutes(d.heure);
          // Sans heure, il en reçoit une : réveil = heure − préparation (demandée, sinon celle de l'engagement).
          const preparation = e.reveil === null
            ? (d.preparationMin ?? ENGAGEMENTS[d.engagement]?.preparationMin ?? PREPARATION_PAR_DEFAUT_MIN)
            : e.heure === null ? 0 : e.heure - e.reveil;
          resultat.set(d.engagement, { ...e, heure, reveil: heure - preparation });
        }
      }
    }
    return resultat;
  }

  function lever(date: DateLocale, liste: Exception[]): number {
    const reveils = [...engagementsDuJour(date, liste).values()].map((e) => e.reveil).filter((r): r is number => r !== null);
    return instantLocal(date, versHeure(Math.min(enMinutes(REVEIL_LIBRE), ...reveils)), fuseau);
  }

  function coucherApplique(nuit: DateLocale, liste: Exception[]): number {
    let coucher = lever(ajouterJours(nuit, 1), liste) - CIBLE_MIN * MINUTE;
    for (const { demande: d } of liste) {
      if (d.type === 'coucher' && d.nuit === nuit) {
        coucher = instantLocal(d.heure >= '12:00' ? nuit : ajouterJours(nuit, 1), d.heure, fuseau);
      } else if (d.type === 'avancer_coucher' && d.nuit === nuit) {
        coucher = Date.parse(d.a);
      } else if (d.type === 'sous_plancher' && d.nuit === nuit) {
        // 12/12 : plus de coucher, la nuit ne commence pas avant le lever suivant.
        coucher = lever(ajouterJours(nuit, 1), liste);
      }
    }
    return coucher;
  }

  /** Comme le moteur : le verrou de cette nuit a déjà été posé (un coucher reculé ou levé après lui). */
  function verrouDejaPose(nuit: DateLocale): boolean {
    return exceptions.some((e, i) => {
      const d = e.demande;
      if ((d.type !== 'coucher' && d.type !== 'sous_plancher') || d.nuit !== nuit) return false;
      return Date.parse(e.creeeLe) >= coucherApplique(nuit, exceptions.slice(0, i));
    });
  }

  /** Comme le moteur : en mode sans coucher si la dernière exception de la nuit est `sous_plancher`. */
  function sousPlancherDepuis(nuit: DateLocale, liste: Exception[]): number | null {
    const derniere = liste.filter((e) => 'nuit' in e.demande && e.demande.nuit === nuit).at(-1);
    return derniere?.demande.type === 'sous_plancher' ? Date.parse(derniere.creeeLe) : null;
  }

  function ouverture(nuit: DateLocale, liste: Exception[]): number {
    const coucher = coucherApplique(nuit, liste);
    const parametre = OUVERTURE_PAR_JOUR[jourDeSemaine(nuit)];
    const base = parametre ? instantLocal(nuit, parametre, fuseau) : coucher - 120 * MINUTE;
    return Math.min(base + PRIX_DU_REPORT_MIN * MINUTE, coucher);
  }

  function decisionPrise(nuit: DateLocale): boolean {
    return exceptions.some((e) => e.pendantNuit && (e.nuitDecision ?? nuitDe(e.demande)) === nuit);
  }

  function dateCourante(t: number): DateLocale {
    const jour = dateLocale(t, fuseau);
    return t < lever(jour, exceptions) ? ajouterJours(jour, -1) : jour;
  }

  /** Un instant de la journée en cours qui tombe dans la phase demandée. */
  function instantDansPhase(phase: Phase, t: number): number {
    const date = dateCourante(t);
    const debutJour = lever(date, exceptions);
    const soiree = ouverture(date, exceptions);
    const coucher = coucherApplique(date, exceptions);
    if (phase === 'journee') return Math.max(debutJour + 60 * MINUTE, soiree - 150 * MINUTE);
    if (phase === 'soiree') return soiree + Math.floor((coucher - soiree) / 2 / MINUTE) * MINUTE;
    // Avec les règles de nuit : 10 min après le verrou, pour que reculer le coucher par pas de
    // 30 min ait un sens ; en mode sans coucher : en pleine nuit.
    return coucher + (options.nuit && phase === 'nuit' ? 10 : 80) * MINUTE;
  }

  function phaseA(t: number): Phase {
    const date = dateCourante(t);
    const depuis = sousPlancherDepuis(date, exceptions);
    if (depuis !== null && t >= depuis) return 'sans_coucher';
    if (t < ouverture(date, exceptions)) return 'journee';
    return t < coucherApplique(date, exceptions) ? 'soiree' : 'nuit';
  }

  function actionsA(t: number): ActionsStatut {
    const date = dateCourante(t);
    const phase = phaseA(t);
    const coucher = coucherApplique(date, exceptions);
    const jeVaisDormir =
      phase === 'nuit'
        ? { disponible: false, motif: `la nuit a déjà commencé à ${heureLocale(coucher, fuseau)}` }
        : { disponible: true, motif: null };
    // 12/12 : renoncer au coucher (mode « −6 h »), si les règles de nuit sont actives.
    const renoncer = (): Pick<ActionsStatut, 'sous_plancher'> => {
      if (!regleNuit) return {};
      const commun = { plancher_min: PLANCHER_NUIT_MIN, effets: { noir_et_blanc: true, ferme: ['Spotify'] } };
      if (phase === 'sans_coucher') return { sous_plancher: { disponible: false, motif: 'déjà en cours', en_cours: true, ...commun } };
      if (phase === 'journee') {
        // L'ouverture se lit sur le coucher du soir : en mode sans coucher, cette branche n'est jamais atteinte.
        return { sous_plancher: { disponible: false, motif: `à partir de l'ouverture de la soirée, ${heureLocale(ouverture(date, exceptions), fuseau)}`, en_cours: false, ...commun } };
      }
      return { sous_plancher: { disponible: true, motif: null, en_cours: false, ...commun } };
    };
    // 02/12 : autant de reports que voulu jusqu'au verrou ; nuit commencée = plus de réouverture.
    if (phase === 'journee') return { je_vais_dormir: jeVaisDormir, decaler_coucher: { mode: 'raison', motif: null }, ...renoncer() };
    if (phase === 'sans_coucher') {
      return { je_vais_dormir: jeVaisDormir, decaler_coucher: { mode: 'indisponible', motif: 'plus de coucher cette nuit : « Je vais dormir » y met fin' }, ...renoncer() };
    }
    if (phase === 'nuit') {
      return {
        je_vais_dormir: jeVaisDormir,
        decaler_coucher: regleNuit
          ? { mode: 'verrou', motif: `verrou posé depuis ${heureLocale(coucher, fuseau)} : le coucher recule de ${regleNuit.pasMaxMin} min au plus à la fois`, pas_max_min: regleNuit.pasMaxMin }
          : { mode: 'indisponible', motif: `la nuit a commencé à ${heureLocale(coucher, fuseau)} : le verrou est posé, le coucher ne recule plus` },
        ...renoncer(),
      };
    }
    if (regleNuit && verrouDejaPose(date)) {
      return {
        ...renoncer(),
        je_vais_dormir: jeVaisDormir,
        decaler_coucher: { mode: 'verrou', motif: `soirée rouverte après le verrou : le coucher recule de ${regleNuit.pasMaxMin} min au plus à la fois`, pas_max_min: regleNuit.pasMaxMin },
      };
    }
    return {
      ...renoncer(),
      je_vais_dormir: jeVaisDormir,
      decaler_coucher: { mode: 'decision_de_nuit', motif: `soirée ouverte depuis ${heureLocale(ouverture(date, exceptions), fuseau)}` },
    };
  }

  function engagementsDuJourVue(t: number): EngagementDemain[] {
    return engagementsVue(dateCourante(t));
  }

  function engagementsDemain(t: number): EngagementDemain[] {
    return engagementsVue(ajouterJours(dateCourante(t), 1));
  }

  /** Couchers repoussés de la semaine : exceptions `coucher` avec une raison (simplifié). */
  function reportsCoucherSemaine(t: number) {
    const lundi = ajouterJours(ajouterJours(dateCourante(t), 1), -((jourDeSemaine(ajouterJours(dateCourante(t), 1)) + 6) % 7));
    const debut = ajouterJours(lundi, -1);
    const fin = ajouterJours(lundi, 5);
    const reports = exceptions
      .filter((e) => (e.demande.type === 'coucher' || e.demande.type === 'sous_plancher') && e.raison && e.demande.nuit >= debut && e.demande.nuit <= fin)
      .map((e) => {
        if (e.demande.type === 'sous_plancher') {
          // 12/12 : coucher levé pour la nuit, compté avec les reports ; `apres` est le lever.
          const leverSuivant = versInstant(lever(ajouterJours(e.demande.nuit, 1), exceptions));
          return { nuit: e.demande.nuit, le: e.creeeLe, avant: leverSuivant, apres: leverSuivant, raison: e.raison ?? null, sans_coucher: true };
        }
        const d = e.demande as { nuit: DateLocale; heure: HeureLocale };
        const apres = versInstant(instantLocal(d.heure >= '12:00' ? d.nuit : ajouterJours(d.nuit, 1), d.heure, fuseau));
        return { nuit: d.nuit, le: e.creeeLe, avant: apres, apres, raison: e.raison ?? null };
      });
    return { debut, fin, nombre: reports.length, alerte: reports.length > 2, reports };
  }

  /** Ouverture au prorata (simplifiée) : l'heure de la journée simulée comme heure si tout est fait. */
  function soireeSimulee(t: number) {
    const date = dateCourante(t);
    const ouv = ouverture(date, exceptions);
    const coucher = coucherApplique(date, exceptions);
    const restantes = faits.prioritairesRestantes;
    if (options.retards) {
      // Deux objectifs loin du but, comme un dimanche : 5 h 30 de plage, et un report de 20 min qui
      // retarde toute la soirée (les deux objectifs le subissent).
      const tot = coucher - 6 * 60 * MINUTE;
      const tard = coucher - 50 * MINUTE;
      const report = PRIX_DU_REPORT_MIN * MINUTE;
      const objectif = (taches: 'prioritaires' | 'retards', faites: number, total: number, bonus: number | null) => ({
        taches, faites, total,
        ouverture: versInstant(tard + report - ((tard - tot) / total) * faites),
        si_tout_fait: versInstant(tot + report), si_rien_fait: versInstant(tard + report),
        bonus_des: bonus === null ? null : versInstant(bonus + report), report_min: PRIX_DU_REPORT_MIN,
      });
      return { ouverture: versInstant(tard + report), prorata: [objectif('prioritaires', 1, 3, tot - 60 * MINUTE), objectif('retards', 0, 4, null)] };
    }
    return {
      ouverture: versInstant(ouv),
      prorata: [{
        taches: 'prioritaires' as const,
        faites: 1,
        total: 1 + restantes,
        ouverture: versInstant(ouv),
        si_tout_fait: versInstant(restantes > 0 ? Math.min(ouv, coucher - 180 * MINUTE) : ouv),
        si_rien_fait: versInstant(Math.max(coucher - 30 * MINUTE, ouv)),
        bonus_des: versInstant(instantLocal(date, '16:00', fuseau)),
      }],
    };
  }

  function engagementsVue(demain: DateLocale): EngagementDemain[] {
    const instant = (minutes: number | null) => (minutes === null ? null : versInstant(instantLocal(demain, versHeure(minutes), fuseau)));
    return [...engagementsDuJour(demain, exceptions)].map(([id, e]) => ({
      id,
      nom: e.nom,
      reveil: instant(e.reveil),
      heure: instant(e.heure),
      obligatoire: e.obligatoire,
      sans_heure: e.reveil === null,
      origine: e.origine,
    }));
  }

  function journee(t: number): Journee {
    const date = dateCourante(t);
    const leverSuivant = lever(ajouterJours(date, 1), exceptions);
    const coucher = coucherApplique(date, exceptions);
    return {
      date,
      routine: 'semaine',
      fuseau,
      engagements: [...engagementsDuJour(date, exceptions).keys()],
      lever: versInstant(lever(date, exceptions)),
      leverSuivant: versInstant(leverSuivant),
      coucherPrevu: versInstant(leverSuivant - CIBLE_MIN * MINUTE),
      coucherApplique: versInstant(coucher),
      ouverture: versInstant(ouverture(date, exceptions)),
      prixDuReportMin: PRIX_DU_REPORT_MIN,
      detteNuitMin: Math.round(CIBLE_MIN - Math.max(0, (leverSuivant - coucher) / MINUTE)),
      decisionDeNuitPrise: decisionPrise(date),
      ...(() => {
        const depuis = sousPlancherDepuis(date, exceptions);
        return depuis === null ? {} : { sousPlancherDepuis: versInstant(depuis) };
      })(),
    };
  }

  // ─── Appareils ──────────────────────────────────────────────────────────────

  function appsPour(type: TypeAppareil, ids: string[]): AppBloquee[] {
    return ids.flatMap((id) => {
      const app = CATALOGUE[id];
      if (!app) return [];
      if (type === 'iphone') return app.iphone ? [{ id, nom: app.nom, domaines: [] }] : [];
      return app.domaines.length > 0 ? [{ id, nom: app.nom, domaines: [...app.domaines] }] : [];
    });
  }

  function vuLe(appareil: string, t: number): string | null {
    // pc_linux interroge l'API chaque minute ; l'iPhone moins souvent ; pc_windows est éteint.
    if (appareil === 'pc_linux') return versInstant(t - ((t - debut + 40_000) % MINUTE));
    if (appareil === 'iphone') return versInstant(debut - 4 * MINUTE);
    return versInstant(debut - 3 * 24 * 60 * MINUTE);
  }

  /** Comme l'API : « Journée verrouillée : planning du jour à faire », « Nuit jusqu'à 05:30 ». */
  function motifInterdit(etat: Omit<StatutAppareil, 'session_possible' | 'session_motif'>): string {
    const actif = etat.parcours?.find((e) => e.actif);
    const nom = actif?.nom ?? etat.mode;
    const manque = actif?.logique === 'pas' ? actif.conditions.find((c) => !c.vraie) : undefined;
    if (manque) return `${nom} : ${minuscule(manque.libelle)} ${manque.detail ?? 'à faire'}`;
    if (etat.sortie?.certaine) return `${nom} jusqu'à ${formaterHeure(etat.sortie.au_plus_tard, fuseau)}`;
    return etat.sortie ? `${nom} : fin ${etat.sortie.texte}` : nom;
  }

  function etatAppareil(appareil: string, type: TypeAppareil, t: number): StatutAppareil {
    const etat = etatSansPossibilite(appareil, type, t);
    const motif =
      type === 'pc_windows'
        ? 'aucun compte de travail sur ce PC'
        : etat.sessions === 'interdites'
          ? motifInterdit(etat)
          : (etat.apps_bloquees ?? []).length === 0
            ? "rien n'est bloqué en ce moment"
            : null;
    const bloquees = new Set((etat.apps_bloquees ?? []).map((x) => x.id));
    const groupes_bloques = GROUPES.map((g) => ({ ...g, apps: g.apps.filter((id) => bloquees.has(id)) })).filter((g) => g.apps.length > 0);
    return { ...etat, groupes_bloques, session_possible: motif === null, session_motif: motif };
  }

  /** Les modes de la routine dans l'ordre de priorité (§2.5), conditions évaluées à `t`. */
  function parcoursA(type: TypeAppareil, t: number): EtapeParcours[] {
    const date = dateCourante(t);
    const coucher = coucherApplique(date, exceptions);
    const soiree = ouverture(date, exceptions);
    const n = faits.prioritairesRestantes;
    const depuis = sousPlancherDepuis(date, exceptions);
    // 12/12 : listé seulement avec les règles de nuit, avant le verrou (comme dans la configuration).
    const sansCoucher: Omit<EtapeParcours, 'actif'>[] = regleNuit
      ? [{
          mode: 'SHORT_NIGHT',
          nom: 'Nuit sans coucher',
          applicable: true,
          logique: 'simple',
          conditions: [{ type: 'sous_plancher', libelle: 'Plus de coucher cette nuit', vraie: depuis !== null && t >= depuis, detail: null, a: null, niee: false }],
        }]
      : [];
    const etapes: Omit<EtapeParcours, 'actif'>[] = [
      ...sansCoucher,
      {
        mode: 'NIGHT_LOCK',
        nom: 'Nuit',
        applicable: true,
        logique: 'simple',
        conditions: [
          { type: 'heure', libelle: `Coucher à ${heureLocale(coucher, fuseau)}`, vraie: t >= coucher, detail: null, a: versInstant(coucher), niee: false },
        ],
      },
      {
        mode: 'MORNING_LOCK',
        nom: 'Journée verrouillée',
        applicable: APPAREILS_MATIN.includes(type),
        logique: 'pas',
        conditions: [
          { type: 'planning', libelle: 'Planning du jour', vraie: faits.planningFait, detail: faits.planningFait ? null : 'à faire', a: null, niee: true },
        ],
      },
      {
        mode: 'EVENING_FREE',
        nom: 'Soirée libre',
        applicable: true,
        logique: 'tous',
        conditions: [
          {
            type: 'heure',
            libelle: `Ouverture à ${heureLocale(soiree, fuseau)}`,
            vraie: t >= soiree,
            detail: `+${formaterDuree(PRIX_DU_REPORT_MIN)} de report`,
            a: versInstant(soiree),
            niee: false,
          },
          {
            type: 'prioritaires',
            libelle: 'Tâches P1/P2 faites',
            vraie: n === 0,
            detail: n === 0 ? null : detailPrioritaires(n, date),
            a: null,
            niee: false,
          },
          { type: 'recap', libelle: "Récap d'hier", vraie: faits.recapFait, detail: faits.recapFait ? null : 'à faire', a: null, niee: false },
        ],
      },
      { mode: 'WORK', nom: 'Travail', applicable: true, logique: 'simple', conditions: [{ type: 'toujours', libelle: 'Par défaut', vraie: true, detail: null, a: null, niee: false }] },
    ];
    const vrai = (e: Omit<EtapeParcours, 'actif'>) =>
      e.applicable && e.conditions.every((c) => c.vraie !== (c.niee === true));
    const gagnant = etapes.find(vrai)?.mode;
    return etapes.map((e) => ({ ...e, actif: e.mode === gagnant }));
  }

  // Comme dans l'exemple de config : pc_windows n'a aucun compte de travail.
  function etatSansPossibilite(appareil: string, type: TypeAppareil, t: number): Omit<StatutAppareil, 'session_possible' | 'session_motif'> {
    const date = dateCourante(t);
    const coucher = coucherApplique(date, exceptions);
    const soiree = ouverture(date, exceptions);
    const parcours = parcoursA(type, t);
    const mode = parcours.find((e) => e.actif)?.mode ?? 'WORK';
    const commun = { appareil, type, mode, parcours, vu_le: vuLe(appareil, t) };
    if (mode === 'SHORT_NIGHT') {
      const leverSuivant = lever(ajouterJours(date, 1), exceptions);
      return {
        ...commun,
        raison: 'SHORT_NIGHT — plus de coucher cette nuit (mode sous le plancher)',
        sessions: 'autorisees',
        jusqua: versInstant(leverSuivant),
        sortie: { texte: 'dès que « Je vais dormir » est validé', certaine: false, au_plus_tard: versInstant(leverSuivant) },
        apps_bloquees: [],
      };
    }
    if (mode === 'NIGHT_LOCK') {
      const leverSuivant = lever(ajouterJours(date, 1), exceptions);
      return {
        ...commun,
        raison: `NIGHT_LOCK — nuit jusqu'au lever de ${heureLocale(leverSuivant, fuseau)}`,
        sessions: 'interdites',
        jusqua: versInstant(leverSuivant),
        sortie: { texte: `au lever, ${heureLocale(leverSuivant, fuseau)}`, certaine: true, au_plus_tard: versInstant(leverSuivant) },
        apps_bloquees: appsPour(type, Object.keys(CATALOGUE)),
      };
    }
    if (mode === 'MORNING_LOCK') {
      return {
        ...commun,
        raison: 'MORNING_LOCK — planning du jour à faire',
        sessions: 'interdites',
        jusqua: versInstant(coucher),
        sortie: { texte: 'dès que le planning du jour est fait', certaine: false, au_plus_tard: versInstant(coucher) },
        apps_bloquees: appsPour(type, Object.keys(CATALOGUE)),
      };
    }
    if (mode === 'EVENING_FREE') {
      return {
        ...commun,
        raison: `EVENING_FREE — soirée libre jusqu'au coucher de ${heureLocale(coucher, fuseau)}`,
        sessions: 'autorisees',
        jusqua: versInstant(coucher),
        sortie: { texte: `au coucher, ${heureLocale(coucher, fuseau)}`, certaine: true, au_plus_tard: versInstant(coucher) },
        apps_bloquees: [],
      };
    }
    const n = faits.prioritairesRestantes;
    const manque = [
      ...(n > 0 ? ['les tâches P1/P2'] : []),
      ...(faits.recapFait ? [] : ["le récap d'hier"]),
    ];
    const hOuverture = heureLocale(soiree, fuseau);
    const sortie: SortieMode =
      manque.length === 0
        ? { texte: `à ${hOuverture}`, certaine: true, au_plus_tard: versInstant(soiree) }
        : {
            // Mêmes phrases que le moteur (§3.7).
            texte:
              t < soiree
                ? `quand ${manque.join(' et ')} seront faites et après ${hOuverture}`
                : manque.length === 1 && n === 0
                  ? `dès que ${manque[0]} est fait`
                  : `dès que ${manque.join(' et ')} sont faites`,
            certaine: false,
            au_plus_tard: versInstant(coucher),
          };
    return {
      ...commun,
      raison: n > 0 ? `WORK — tâches prioritaires restantes : ${n}` : `WORK — soirée libre à ${hOuverture}`,
      sessions: 'autorisees',
      jusqua: versInstant(manque.length === 0 ? soiree : coucher),
      sortie,
      apps_bloquees: appsPour(type, BLOQUEES_WORK),
    };
  }

  function exigerSessionPossible(appareil: StatutAppareil) {
    if (!appareil.session_possible) {
      throw new ErreurFocus('session_impossible', `Session impossible : ${appareil.session_motif}.`, 409);
    }
  }

  function trouverAppareil(appareil: string, t: number): StatutAppareil {
    const a = APPAREILS.find((x) => x.appareil === appareil);
    if (!a) throw new ErreurFocus('appareil_inconnu', `Appareil inconnu : ${appareil}.`, 404);
    return etatAppareil(a.appareil, a.type, t);
  }

  // ─── Sessions ───────────────────────────────────────────────────────────────

  const cleContinue = (tacheId: string, t: number) => `${dateCourante(t)}|${tacheId}`;

  function poserQuestion(interne: SessionInterne, a: number) {
    const n = continues.get(cleContinue(interne.session.tache?.id ?? '', a)) ?? 0;
    const attente = ATTENTES_S[Math.min(n, ATTENTES_S.length - 1)] ?? 0;
    compteur += 1;
    interne.session.question = {
      id: `q_${compteur}`,
      posee_a: versInstant(a),
      attente_s: attente,
      expire_a: versInstant(a + (EXPIRATION_QUESTION_S + attente) * 1000),
    };
    interne.prochaineQuestion = null;
  }

  /** Fait passer le temps : questions expirées (session fermée), questions à poser. */
  function avancer(t: number) {
    // Recherche rapide : fermée d'office quand le quota du jour est écoulé.
    for (const s of sessions.filter((x) => x.session.type === 'recherche_rapide' && x.session.fin_au_plus_tard && Date.parse(x.session.fin_au_plus_tard) <= t)) {
      const fin = Date.parse(s.session.fin_au_plus_tard!);
      rechercheFinieS += Math.floor((fin - Date.parse(s.session.ouverte_le)) / 1000);
      finies.push(passee(s.session, fin, 'plafond_atteint', raisons.get(s.session.id) ?? null));
      sessions = sessions.filter((x) => x !== s);
    }
    sessions = sessions.filter((s) => !s.session.question || t < Date.parse(s.session.question.expire_a));
    for (const s of sessions) {
      if (!s.session.question && s.prochaineQuestion !== null && t >= s.prochaineQuestion) {
        poserQuestion(s, s.prochaineQuestion);
      }
    }
    sessions = sessions.filter((s) => !s.session.question || t < Date.parse(s.session.question.expire_a));
  }

  function trouverSession(id: string): SessionInterne {
    const s = sessions.find((x) => x.session.id === id);
    if (!s) throw new ErreurFocus('session_inconnue', 'Session introuvable ou déjà fermée.', 404);
    return s;
  }

  function domainesDe(type: TypeAppareil, apps: string[]): string[] {
    return [...new Set(appsPour(type, apps).flatMap((a) => a.domaines))].sort();
  }

  // Session de démonstration : une question en attente, avec l'attente du 3e « continue ».
  if (etatAppareil('pc_linux', 'pc_linux', debut).sessions === 'autorisees') {
    continues.set(cleContinue('t1', debut), 2);
    const demo: SessionInterne = {
      session: {
        id: 's_demo',
        appareil: 'pc_linux',
        tache: { id: 't1', nom: 'Exercices de probabilités' },
        apps: ['chatgpt'],
        domaines: domainesDe('pc_linux', ['chatgpt']),
        ouverte_le: versInstant(debut - 26 * MINUTE),
        question: null,
      },
      prochaineQuestion: null,
    };
    poserQuestion(demo, debut - 1000);
    sessions.push(demo);
  }

  // ─── Exceptions ─────────────────────────────────────────────────────────────

  function verifierDemande(d: DemandeException) {
    const dateOk = DATE_VALIDE.test('nuit' in d ? d.nuit : d.date);
    const heures = [
      d.type === 'ajoute' ? d.heure : undefined,
      d.type === 'ajoute' ? d.reveil : undefined,
      d.type === 'decale' || d.type === 'coucher' ? d.heure : undefined,
    ].filter((h): h is string => h !== undefined);
    if (!dateOk || heures.some((h) => !HEURE_VALIDE.test(h))) {
      throw new ErreurFocus('demande_invalide', 'Demande invalide : date ou heure mal formée.', 400);
    }
    // Sans heure : accepté, l'engagement est dû dans la journée (comme l'API).
    if (d.type === 'ajoute' && !d.libelle.trim()) throw new ErreurFocus('demande_invalide', 'Demande invalide : libellé requis.', 400);
    if (d.type === 'ajoute' && d.repete && d.repete.jours.length === 0) throw new ErreurFocus('demande_invalide', 'Demande invalide : la répétition demande au moins un jour.', 400);
    if (d.type === 'ajoute' && d.verification && (d.verification.mesure === 'coche') !== (d.verification.etiquette !== undefined)) {
      throw new ErreurFocus('demande_invalide', 'Demande invalide : une étiquette va avec une tâche cochée, et seulement avec elle.', 400);
    }
  }

  /** Comme l'API : un ajout répété commence à son premier jour dû, celui que le prix juge. */
  function normaliser(d: DemandeException): DemandeException {
    if (d.type !== 'ajoute' || !d.repete) return d;
    for (let i = 0; i < 7; i++) {
      const jour = ajouterJours(d.date, i);
      if (d.repete.jours.includes(jourSemaine(jour))) return { ...d, date: jour };
    }
    return d;
  }

  /** Engagements répétés dus par défaut ce jour-là (sans regarder ce qui a été retiré le jour même). */
  function repetesDuJour(date: DateLocale, liste: Exception[]): Map<string, Extract<DemandeException, { type: 'ajoute' }>> {
    const actifs = new Map<string, Extract<DemandeException, { type: 'ajoute' }>>();
    for (const { demande: d } of liste) {
      if (!concerne(d, date)) continue;
      if (d.type === 'ajoute' && d.repete && !actifs.has(d.libelle)) actifs.set(d.libelle, d);
      else if (d.type === 'arrete') actifs.delete(d.engagement);
    }
    return actifs;
  }

  /** Déplacement : retrait marqué « vers », ajout marqué « de » ; l'ajout est jugé une fois le retrait appliqué. */
  function etapesDuDeplacement(corps: CorpsDeplacement, t: number): { demandes: [DemandeException, DemandeException]; prix: PrixDeplacement } {
    if (corps.vers === corps.date) throw new ErreurFocus('demande_invalide', 'Un déplacement demande deux jours différents.', 400);
    const actuel = engagementsDuJour(corps.date, exceptions).get(corps.engagement);
    if (engagementsDuJour(corps.vers, exceptions).has(corps.engagement)) {
      throw new ErreurFocus('demande_invalide', `« ${actuel?.nom ?? majuscule(corps.engagement)} » est déjà prévu le ${dateCourte(corps.vers)}`, 400);
    }
    const preparation = actuel && actuel.heure !== null && actuel.reveil !== null ? actuel.heure - actuel.reveil : ENGAGEMENTS[corps.engagement]?.preparationMin;
    const retrait: DemandeException = { type: 'retire', date: corps.date, engagement: corps.engagement, vers: corps.vers };
    const ajout: DemandeException = {
      type: 'ajoute',
      date: corps.vers,
      libelle: corps.engagement,
      de: corps.date,
      ...(corps.heure ? { heure: corps.heure as HeureLocale, ...(preparation !== undefined ? { preparationMin: preparation } : {}) } : {}),
      ...(actuel?.obligatoire === false ? { obligatoire: false } : {}),
      // Un engagement créé depuis l'interface emporte sa preuve.
      ...(!ENGAGEMENTS[corps.engagement] && actuel?.suivi ? { verification: { mesure: actuel.suivi.mesure, ...(actuel.suivi.etiquette ? { etiquette: actuel.suivi.etiquette } : {}) } } : {}),
    };
    const prixRetrait = calculerPrix(retrait, t, corps.friction);
    exceptions.push({ id: 'essai', demande: retrait, creeeLe: versInstant(t), pendantNuit: false });
    try {
      return { demandes: [retrait, ajout], prix: { retrait: prixRetrait, ajout: calculerPrix(ajout, t, corps.friction) } };
    } finally {
      exceptions.pop();
    }
  }

  /** Comme l'API : la répétition s'arrête ce jour-là et reprend avec la nouvelle heure ; le prix est l'effet net sur la nuit. */
  function etapesDuDecalageSuite(corps: CorpsDecalageSuite, t: number): { demandes: [DemandeException, DemandeException]; prix: PrixException } {
    const actuel = engagementsDuJour(corps.date, exceptions).get(corps.engagement);
    if (!actuel?.repete) {
      throw new ErreurFocus('demande_invalide', `« ${actuel?.nom ?? majuscule(corps.engagement)} » ne se répète pas le ${dateCourte(corps.date)} : seul un engagement répété créé ici change pour la suite.`, 400);
    }
    const preparation = actuel.heure !== null && actuel.reveil !== null ? actuel.heure - actuel.reveil : undefined;
    const arret: DemandeException = { type: 'arrete', date: corps.date, engagement: corps.engagement };
    const reprise: DemandeException = {
      type: 'ajoute',
      date: corps.date,
      libelle: corps.engagement,
      ...(corps.heure ? { heure: corps.heure as HeureLocale, ...(preparation !== undefined ? { preparationMin: preparation } : {}) } : {}),
      ...(actuel.obligatoire === false ? { obligatoire: false } : {}),
      repete: { jours: actuel.repete.jours, ...(actuel.repete.jusqu ? { jusqu: actuel.repete.jusqu } : {}) },
      ...(actuel.suivi ? { verification: { mesure: actuel.suivi.mesure, ...(actuel.suivi.etiquette ? { etiquette: actuel.suivi.etiquette } : {}) } } : {}),
    };
    const prixArret = calculerPrix(arret, t, corps.friction);
    exceptions.push({ id: 'essai', demande: arret, creeeLe: versInstant(t), pendantNuit: false });
    try {
      return { demandes: [arret, reprise], prix: prixNet(prixArret, calculerPrix(reprise, t, corps.friction)) };
    } finally {
      exceptions.pop();
    }
  }

  /** Même ordre que le moteur : si seule la friction manque, tout le reste est admissible. */
  function frictionManquante(friction: CorpsException['friction'], minimum = RAISON_MIN): string | undefined {
    const longueur = longueurRaison(friction?.raison ?? '');
    if (longueur < minimum) return `raison d'au moins ${minimum} caractères exigée (${longueur} fournis)`;
    return undefined;
  }

  /** Comme le moteur (12/12) : la raison à sa longueur, puis la phrase recopiée. */
  function frictionForteManquante(friction: CorpsException['friction'], minimum: number, phrase: string): string | undefined {
    return frictionManquante(friction, minimum) ?? (memePhrase(friction?.phrase ?? '', phrase) ? undefined : 'la phrase recopiée ne correspond pas à la phrase demandée');
  }

  /** Durée écrite comme le moteur (« 7h30 ») : c'est elle que la phrase à recopier contient. */
  function dureeMoteur(minutes: number): string {
    const m = Math.round(minutes);
    return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;
  }

  /** Ce qu'on gagnerait à retirer un engagement du lendemain : facultatifs et liste des retirables. */
  function retraitsProposes(nuit: DateLocale): NonNullable<PrixException['retirables']> {
    const date = ajouterJours(nuit, 1);
    const leverAvant = lever(date, exceptions);
    return [...engagementsDuJour(date, exceptions)]
      .filter(([id, e]) => e.reveil !== null && (!e.obligatoire || (regleNuit?.retirables ?? []).includes(id)))
      .flatMap(([id, e]) => {
        const sans = [...exceptions, { id: 'essai', demande: { type: 'retire' as const, date, engagement: id }, creeeLe: versInstant(maintenant()), pendantNuit: false }];
        const gainMin = Math.round((lever(date, sans) - leverAvant) / MINUTE);
        return gainMin > 0 ? [{ date, engagement: id, nom: e.nom, leverApres: versInstant(lever(date, sans)), gainMin, raisonExigee: e.obligatoire }] : [];
      })
      .sort((a, b) => b.gainMin - a.gainMin);
  }

  /** Renoncer au coucher de la nuit (mode « −6 h ») : comme le moteur, simplifié. */
  function prixSousPlancher(nuit: DateLocale, t: number, friction?: CorpsException['friction']): PrixException {
    const leverSuivant = lever(ajouterJours(nuit, 1), exceptions);
    const coucherAvant = coucherApplique(nuit, exceptions);
    const base = {
      coucherAvant: versInstant(coucherAvant),
      coucherApres: versInstant(leverSuivant),
      leverAvant: versInstant(leverSuivant),
      leverApres: versInstant(leverSuivant),
      detteAvantMin: Math.round(CIBLE_MIN - Math.max(0, (leverSuivant - coucherAvant) / MINUTE)),
      detteApresMin: CIBLE_MIN,
    };
    const refus = (motifRefus: string): PrixException => ({ ...base, admissible: false, motifRefus, friction: 'aucune', resserre: false });
    if (!regleNuit) return refus("renoncer au coucher n'est pas prévu par la configuration (sommeil.nuit.sous_plancher)");
    if (nuit !== dateCourante(t)) return refus("on ne renonce qu'au coucher de la nuit en cours");
    if (sousPlancherDepuis(nuit, exceptions) !== null) return refus('le coucher de cette nuit est déjà levé');
    if (t < ouverture(nuit, exceptions)) return refus(`on ne renonce au coucher qu'une fois la soirée ouverte, à ${heureLocale(ouverture(nuit, exceptions), fuseau)}`);
    const phrase = `Je renonce à mon coucher de cette nuit. Je me lève à ${heureLocale(leverSuivant, fuseau)} et chaque minute passée debout est du sommeil perdu.`;
    const retirables = retraitsProposes(nuit);
    const manque = frictionForteManquante(friction, regleNuit.raisonSousPlancher, phrase);
    return {
      ...base,
      raisonMin: regleNuit.raisonSousPlancher,
      phraseAttendue: phrase,
      ...(retirables.length > 0 ? { retirables } : {}),
      admissible: manque === undefined,
      ...(manque ? { motifRefus: manque, frictionManquante: true } : {}),
      friction: 'sous_plancher',
      resserre: false,
    };
  }

  /** Engagement du jour (02/12) : modifiable avant son heure, sans effet sur le lever ni le coucher. */
  function prixDuJour(demande: DemandeException, t: number, friction?: CorpsException['friction']): PrixException | undefined {
    if (demande.type !== 'retire' && demande.type !== 'decale' && demande.type !== 'ajoute') return undefined;
    const date = dateCourante(t);
    if (demande.date !== date || t < lever(date, exceptions)) return undefined;
    const coucher = versInstant(coucherApplique(date, exceptions));
    const leverSuivant = versInstant(lever(ajouterJours(date, 1), exceptions));
    const base = { coucherAvant: coucher, coucherApres: coucher, leverAvant: leverSuivant, leverApres: leverSuivant, detteAvantMin: 0, detteApresMin: 0 };
    const refus = (motifRefus: string): PrixException => ({ ...base, admissible: false, motifRefus, friction: 'aucune', resserre: false });
    const a = (minutes: number) => instantLocal(date, versHeure(minutes), fuseau);
    const doublon = dejaPrevu(demande);
    if (doublon) return refus(doublon);
    let desserre = false;
    let raisonPourDecaler = false;
    if (demande.type !== 'ajoute') {
      const e = engagementsDuJour(date, exceptions).get(demande.engagement);
      if (!e) return refus(`pas d'engagement « ${majuscule(demande.engagement)} » le ${dateCourte(date)}`);
      const prevu = e.heure ?? e.reveil;
      if (prevu !== null && t >= a(prevu)) return refus(`« ${majuscule(demande.engagement)} » était à ${versHeure(prevu)} : heure passée, engagement manqué`);
      desserre = e.obligatoire && (demande.type === 'retire' || (prevu !== null && enMinutes(demande.heure) > prevu));
      raisonPourDecaler = decaleUnObligatoire(demande);
    }
    const nouvelle = demande.type === 'retire' ? undefined : demande.type === 'decale' ? demande.heure : (demande.heure ?? demande.reveil);
    if (nouvelle !== undefined && a(enMinutes(nouvelle)) <= t) return refus(`${nouvelle} est déjà passé`);
    if (!desserre && !raisonPourDecaler) return { ...base, admissible: true, friction: 'aucune', resserre: demande.type !== 'retire' };
    const manque = frictionManquante(friction);
    // Plus tôt reste un resserrement : seule la raison s'ajoute.
    return { ...base, admissible: manque === undefined, ...(manque ? { motifRefus: manque, frictionManquante: true } : {}), friction: 'raison', resserre: !desserre };
  }

  /** Comme le moteur (12/12) : l'heure d'un engagement obligatoire ne change pas sans raison, même vers plus tôt. */
  function decaleUnObligatoire(demande: DemandeException): boolean {
    if (demande.type !== 'decale') return false;
    const e = engagementsDuJour(demande.date, exceptions).get(demande.engagement);
    if (!e || !e.obligatoire) return false;
    const prevu = e.heure ?? e.reveil;
    return prevu === null || enMinutes(demande.heure) !== prevu;
  }

  /** Comme le moteur : un engagement par nom et par jour, le rajouter est refusé. */
  function dejaPrevu(demande: DemandeException): string | undefined {
    if (demande.type !== 'ajoute') return undefined;
    const present = engagementsDuJour(demande.date, exceptions).get(demande.libelle);
    return present ? `« ${majuscule(present.nom)} » est déjà prévu le ${dateCourte(demande.date)}` : undefined;
  }

  function calculerPrix(demande: DemandeException, t: number, friction?: CorpsException['friction']): PrixException {
    verifierDemande(demande);
    if (demande.type === 'arrete') {
      // Comme le moteur : jugé comme le retrait de la première occurrence à partir de la date.
      const jours = Array.from({ length: 7 }, (_, i) => ajouterJours(demande.date, i));
      const premier = jours.find((jour) => engagementsDuJour(jour, exceptions).get(demande.engagement)?.repete);
      const prix = calculerPrix({ type: 'retire', date: premier ?? demande.date, engagement: demande.engagement }, t, friction);
      if (premier) return prix;
      const { frictionManquante: _sans, ...reste } = prix;
      return { ...reste, admissible: false, friction: 'aucune', motifRefus: `« ${majuscule(demande.engagement)} » ne se répète pas à partir du ${dateCourte(demande.date)}` };
    }
    if (demande.type === 'sous_plancher') return prixSousPlancher(demande.nuit, t, friction);
    const duJour = prixDuJour(demande, t, friction);
    if (duJour) return duJour;
    const nuit = nuitDe(demande);
    const doublon = dejaPrevu(demande);
    if (doublon) {
      const coucher = versInstant(coucherApplique(nuit, exceptions));
      const leverSuivant = versInstant(lever(ajouterJours(nuit, 1), exceptions));
      return { admissible: false, motifRefus: doublon, friction: 'aucune', resserre: false, coucherAvant: coucher, coucherApres: coucher, leverAvant: leverSuivant, leverApres: leverSuivant, detteAvantMin: 0, detteApresMin: 0 };
    }
    const apres = [...exceptions, { id: 'essai', demande, creeeLe: versInstant(t), pendantNuit: false }];
    const lendemain = ajouterJours(nuit, 1);
    const coucherAvant = coucherApplique(nuit, exceptions);
    const coucherApres = coucherApplique(nuit, apres);
    const leverAvant = lever(lendemain, exceptions);
    const leverApres = lever(lendemain, apres);
    const dette = (coucher: number, leverMs: number) => Math.round(CIBLE_MIN - (leverMs - coucher) / MINUTE);
    const base = {
      coucherAvant: versInstant(coucherAvant),
      coucherApres: versInstant(coucherApres),
      leverAvant: versInstant(leverAvant),
      leverApres: versInstant(leverApres),
      detteAvantMin: dette(coucherAvant, leverAvant),
      detteApresMin: dette(coucherApres, leverApres),
    };

    if (demande.type === 'retire' || demande.type === 'decale') {
      const e = engagementsDuJour(demande.date, exceptions).get(demande.engagement);
      const refus = (motifRefus: string): PrixException => ({ ...base, admissible: false, motifRefus, friction: 'aucune', resserre: false });
      if (!e) return refus(`pas d'engagement « ${majuscule(demande.engagement)} » le ${dateCourte(demande.date)}`);
    }
    if (coucherApres <= coucherAvant && leverApres <= leverAvant) {
      // Sans effet sur la nuit, une raison reste due pour renoncer à un engagement obligatoire (même
      // sans heure) ou pour changer son heure, comme dans le moteur.
      const renonce = demande.type === 'retire' && engagementsDuJour(demande.date, exceptions).get(demande.engagement)?.obligatoire !== false;
      const resserre = demande.type !== 'retire';
      if (!renonce && !decaleUnObligatoire(demande)) return { ...base, admissible: true, friction: 'aucune', resserre };
      const manque = frictionManquante(friction);
      return { ...base, admissible: manque === undefined, ...(manque ? { motifRefus: manque, frictionManquante: true } : {}), friction: 'raison', resserre };
    }

    const sommeil = (leverApres - coucherApres) / MINUTE;
    if ((demande.type === 'retire' || demande.type === 'decale') && engagementsDuJour(demande.date, exceptions).get(demande.engagement)?.obligatoire === false) {
      const [plafond, nom] = t < ouverture(nuit, exceptions) ? [MINIMUM_MIN, 'le minimum'] : [PLANCHER_NUIT_MIN, 'le plancher de nuit'];
      if (sommeil < plafond) {
        return { ...base, admissible: false, motifRefus: `sommeil prévu ${formaterDuree(sommeil)}, sous ${nom} de ${formaterDuree(plafond)}`, friction: 'aucune', resserre: false };
      }
      return { ...base, admissible: true, friction: 'aucune', resserre: false };
    }
    const avecFriction = (f: 'raison', motifRefus: string | undefined): PrixException => {
      const manque = motifRefus === undefined ? frictionManquante(friction) : undefined;
      const refus = motifRefus ?? manque;
      return {
        ...base,
        admissible: refus === undefined,
        ...(refus !== undefined ? { motifRefus: refus } : {}),
        friction: f,
        ...(manque !== undefined ? { frictionManquante: true } : {}),
        resserre: false,
      };
    };
    if (demande.type === 'coucher' && (t >= coucherAvant || (regleNuit !== null && verrouDejaPose(nuit)))) {
      const refus = (motifRefus: string, extras: Partial<PrixException> = {}): PrixException => ({ ...base, ...extras, admissible: false, motifRefus, friction: 'aucune', resserre: false });
      if (!regleNuit) return refus(`la nuit a commencé à ${heureLocale(coucherAvant, fuseau)} : le verrou est posé, le coucher ne recule plus`);
      // 12/12 : par petits pas, chacun payé d'une raison plus longue et d'une phrase recopiée.
      if (coucherApres <= t) return refus(`${heureLocale(coucherApres, fuseau)} est déjà passé`);
      const auPlusTard = t + regleNuit.pasMaxMin * MINUTE;
      const limite = { coucherAuPlusTard: versInstant(auPlusTard) };
      if (coucherApres > auPlusTard) {
        return refus(`après le verrou, le coucher recule de ${dureeMoteur(regleNuit.pasMaxMin)} au plus à la fois : ${heureLocale(auPlusTard, fuseau)} au plus tard`, limite);
      }
      if (sommeil < PLANCHER_NUIT_MIN) {
        const retirables = retraitsProposes(nuit);
        return {
          ...refus(`sommeil prévu ${dureeMoteur(sommeil)}, sous le plancher de nuit de ${dureeMoteur(PLANCHER_NUIT_MIN)}`, limite),
          friction: 'raison',
          ...(retirables.length > 0 ? { retirables } : {}),
          sousPlancherPossible: true,
        };
      }
      const phrase = `Je repousse mon coucher à ${heureLocale(coucherApres, fuseau)} et je dormirai ${dureeMoteur(sommeil)} au lieu de ${dureeMoteur(CIBLE_MIN)}.`;
      const manque = frictionForteManquante(friction, regleNuit.raisonVerrou, phrase);
      return {
        ...base,
        ...limite,
        raisonMin: regleNuit.raisonVerrou,
        phraseAttendue: phrase,
        admissible: manque === undefined,
        ...(manque ? { motifRefus: manque, frictionManquante: true } : {}),
        friction: 'verrou',
        resserre: false,
      };
    }
    if (t < ouverture(nuit, exceptions)) {
      return avecFriction(
        'raison',
        sommeil < MINIMUM_MIN ? `sommeil prévu ${formaterDuree(sommeil)}, sous le minimum de ${formaterDuree(MINIMUM_MIN)}` : undefined,
      );
    }
    if (t < leverAvant) {
      // Simplifié : le plancher de nuit est supposé ouvert (au moins une P1/P2 faite).
      const motifRefus = sommeil < PLANCHER_NUIT_MIN
        ? `sommeil prévu ${formaterDuree(sommeil)}, sous le plancher de nuit de ${formaterDuree(PLANCHER_NUIT_MIN)}`
        : undefined;
      return avecFriction('raison', motifRefus);
    }
    return { ...base, admissible: false, motifRefus: `la nuit du ${dateCourte(nuit)} est passée`, friction: 'aucune', resserre: false };
  }

  // ─── Points d'entrée ────────────────────────────────────────────────────────

  /** Engagements vérifiés : 7 derniers jours, aujourd'hui et la fin de la semaine (§4.6). */
  function engagementsVerifies(t: number) {
    const aujourdhui = dateLocale(t, fuseau);
    const lundi = ajouterJours(aujourdhui, -((jourDeSemaine(aujourdhui) + 6) % 7));
    const liste: EngagementVerifie[] = [];
    let passes = 0;
    for (let n = 0; ; n++) {
      const date = ajouterJours(lundi, 6 - n);
      if (date < ajouterJours(aujourdhui, -7)) break;
      // Un engagement déplacé (retrait marqué « vers ») n'est pas un engagement sauté.
      const retires = exceptions.filter((e) => e.demande.type === 'retire' && e.demande.date === date && !e.demande.vers).map((e) => (e.demande as { engagement: string }).engagement);
      for (const id of VERIFIES) {
        const prevu = (ENGAGEMENTS_PAR_JOUR[jourDeSemaine(date)] ?? []).includes(id);
        if (!prevu) continue;
        const obligatoire = engagementDuJour(id, date)?.obligatoire ?? true;
        const nonFait: StatutEngagement = obligatoire ? 'saute_non_declare' : 'facultatif_non_fait';
        const retire: StatutEngagement = obligatoire ? 'saute_declare' : 'facultatif_non_fait';
        let statut: StatutEngagement;
        // La séance facultative n'est jamais faite ici : de quoi montrer « non faite (facultative) ».
        if (date >= aujourdhui) statut = retires.includes(id) ? retire : 'a_faire';
        else if (retires.includes(id)) statut = retire;
        else if (!obligatoire) statut = nonFait;
        else statut = SEANCES_MANQUEES.includes(++passes) ? nonFait : 'fait';
        liste.unshift({ date, engagement: id, nom: ENGAGEMENTS[id]?.nom ?? id, statut });
      }
    }
    const sautes = liste.filter((e) => e.date >= lundi && e.date <= aujourdhui && e.statut.startsWith('saute')).length;
    return { aujourdhui, engagements_verifies: liste, sautes_semaine: sautes };
  }

  /**
   * Démonstration de la zone : la bande de chaque jour est centrée sur les mesures vues jusque-là
   * (le journal fictif n'a que 7 jours) et glisse de 20 min par jour vers plus tard.
   */
  function avecZone<T extends { limite_min: number }>(journal: T, cle: 'jours' | 'nuits', pivot: HeureLocale): T {
    if (!options.zone) return journal;
    const lignes = (journal as unknown as Record<string, { date?: DateLocale; nuit?: DateLocale; mesure: string | null }[]>)[cle]!;
    const minutes: number[] = [];
    const avec = lignes.map((l, i) => {
      if (l.mesure !== null) minutes.push((Date.parse(l.mesure) - instantLocal((l.date ?? l.nuit)!, pivot, fuseau)) / MINUTE);
      if (minutes.length < 2) return { ...l, bande: null };
      const milieu = (Math.min(...minutes) + Math.max(...minutes)) / 2 + i * 20;
      return { ...l, bande: { bas_min: Math.round(milieu - journal.limite_min / 2), haut_min: Math.round(milieu + journal.limite_min / 2) } };
    });
    return { ...journal, [cle]: avec };
  }

  /** Journal des levers fictif : prévu = lever simulé, mesuré = prévu + écart fictif (aujourd'hui, une fois passé). */
  function leversFictifs(t: number, aujourdhui: DateLocale): RegulariteLevers {
    const jours = ECARTS_LEVERS_FICTIFS.map((ecart, i) => {
      const date = ajouterJours(aujourdhui, i - ECARTS_LEVERS_FICTIFS.length + 1);
      const prevu = lever(date, exceptions);
      const mesure = ecart === null || prevu + ecart * MINUTE > t ? null : prevu + ecart * MINUTE;
      return { date, fuseau, prevu: versInstant(prevu), prevu_fige: true, mesure: mesure === null ? null : versInstant(mesure), ecart_min: mesure === null ? null : ecart };
    });
    const mesures = jours
      .filter((j) => j.mesure !== null)
      .map((j) => ({ instant: j.mesure!, minutes: (Date.parse(j.mesure!) - instantLocal(j.date, '00:00', fuseau)) / MINUTE }))
      .sort((a, b) => a.minutes - b.minutes);
    const tot = mesures[0];
    const tard = mesures.at(-1);
    return {
      jours,
      amplitude: tot && tard && mesures.length >= 2 ? { plus_tot: tot.instant, plus_tard: tard.instant, ecart_min: Math.round(tard.minutes - tot.minutes), mesures: mesures.length } : null,
      limite_min: ECART_LEVER_MAX_MIN,
    };
  }

  /** Journal des couchers fictif : prévu = lever du lendemain − cible, endormi = prévu + écart fictif. */
  function couchersFictifs(aujourdhui: DateLocale): RegulariteCouchers {
    const nuits = ECARTS_COUCHERS_FICTIFS.map((ecart, i) => {
      const nuit = ajouterJours(aujourdhui, i - ECARTS_COUCHERS_FICTIFS.length);
      const prevu = lever(ajouterJours(nuit, 1), exceptions) - CIBLE_MIN * MINUTE;
      const mesure = ecart === null ? null : prevu + ecart * MINUTE;
      return { nuit, fuseau, prevu: versInstant(prevu), prevu_fige: true, mesure: mesure === null ? null : versInstant(mesure), ecart_min: ecart };
    });
    // Minutes depuis midi du soir : 23:30 et 00:30 font 1 h, pas 23 h.
    const mesures = nuits
      .filter((n) => n.mesure !== null)
      .map((n) => ({ instant: n.mesure!, minutes: (Date.parse(n.mesure!) - instantLocal(n.nuit, '12:00', fuseau)) / MINUTE }))
      .sort((a, b) => a.minutes - b.minutes);
    const tot = mesures[0];
    const tard = mesures.at(-1);
    return {
      nuits,
      amplitude: tot && tard && mesures.length >= 2 ? { plus_tot: tot.instant, plus_tard: tard.instant, ecart_min: Math.round(tard.minutes - tot.minutes), mesures: mesures.length } : null,
      limite_min: ECART_LEVER_MAX_MIN,
    };
  }

  /** Comme l'API : vérifiées une fois par jour ; rôles déduits de la config simulée (planning, recap exclues). */
  /** Sans l'option `arrets` : aucun arrêt. Avec : la nuit dernière coupée à la main, et un arrêt sans trace hier. */
  function arretsSemaine(t: number): ArretsSemaine {
    const jour = dateCourante(t);
    const lundi = ajouterJours(jour, -((jourDeSemaine(jour) + 6) % 7));
    const depuis = versInstant(instantLocal(lundi, '00:00', fuseau));
    if (!options.arrets) return { depuis, nombre: 0, duree_min: 0, arrets: [] };
    const nuit = { debut: instantLocal(ajouterJours(jour, -1), '23:15', fuseau), fin: instantLocal(jour, '10:08', fuseau) };
    const hier = { debut: instantLocal(ajouterJours(jour, -1), '15:00', fuseau), fin: instantLocal(ajouterJours(jour, -1), '15:40', fuseau) };
    const arrets = [
      { ...hier, cause: 'inconnue' as const },
      { ...nuit, cause: 'service' as const },
    ]
      .filter((a) => a.fin <= t && a.fin >= Date.parse(depuis))
      .map((a) => ({ appareil: 'pc_linux', debut: versInstant(a.debut), fin: versInstant(a.fin), duree_min: Math.round((a.fin - a.debut) / MINUTE), cause: a.cause }));
    return { depuis, nombre: arrets.length, duree_min: arrets.reduce((total, a) => total + a.duree_min, 0), arrets };
  }

  function etatTodoist(t: number): EtatTodoist {
    const manquantes = options.etiquettesManquantes ?? [];
    const usages = (e: string): UsageEtiquette[] => (e === 'planning' ? ['planning', 'exclusion'] : e === 'recap' ? ['recap', 'exclusion'] : ['condition']);
    return {
      dernier_changement: versInstant(t - 10 * MINUTE),
      etiquettes_verifiees_le: versInstant(instantLocal(dateLocale(t, fuseau), '00:01', fuseau)),
      etiquettes_manquantes: manquantes,
      etiquettes_manquantes_detail: manquantes.map((etiquette) => ({ etiquette, usages: usages(etiquette), modes: [] })),
    };
  }

  let googleConnecte = false;
  async function servir<T>(calcul: () => T): Promise<T> {
    if (latenceMs > 0) await new Promise((r) => setTimeout(r, latenceMs));
    return copie(calcul());
  }

  const api: ApiFocus = {
    statut: () =>
      servir((): ReponseStatut => {
        const t = maintenant();
        avancer(t);
        const j = journee(t);
        const nuits = DETTES_FICTIVES.map((dette_min, i) => {
          const phases = MESURES_FICTIVES[i] ?? null;
          const endormi = phases ? phases.legere + phases.profonde + phases.rem : null;
          const nuit = ajouterJours(j.date, i - DETTES_FICTIVES.length);
          const debutSieste = instantLocal(nuit, SIESTE_FICTIVE.debut, j.fuseau);
          const siestes =
            i === SIESTE_FICTIVE.indice
              ? [{ debut: versInstant(debutSieste), fin: versInstant(debutSieste + (SIESTE_FICTIVE.minutes + 5) * MINUTE), minutes: SIESTE_FICTIVE.minutes }]
              : [];
          return {
            nuit,
            dette_min,
            dette_reelle_min: endormi === null ? null : CIBLE_MIN - endormi,
            endormi_min: endormi,
            phases,
            incomplete: i === INCOMPLETE_FICTIVE,
            siestes_min: siestes.reduce((total, x) => total + x.minutes, 0),
            siestes,
          };
        });
        const debutDuJour = instantLocal(j.date, SIESTE_DU_JOUR.debut, j.fuseau);
        const finDuJour = debutDuJour + SIESTE_DU_JOUR.duree * MINUTE;
        const siestesDuJour = t >= finDuJour ? [{ debut: versInstant(debutDuJour), fin: versInstant(finDuJour), minutes: SIESTE_DU_JOUR.minutes }] : [];
        const siestesDuJourMin = siestesDuJour.reduce((total, x) => total + x.minutes, 0);
        const siestesTotal = nuits.reduce((total, n) => total + n.siestes_min, 0) + siestesDuJourMin;
        const coucherDuJour = Date.parse(j.coucherApplique);
        const tardive = siestesDuJour.find((x) => Date.parse(x.fin) > coucherDuJour - 4 * 60 * MINUTE);
        // Comme l'API : semaine en cours et semaines closes, avec les nuits plus anciennes que les barres.
        const anciennes = ANCIENNES_FICTIVES.slice(0, 7 * SEMAINES_DE_BILAN).map((a, k) => ({
          nuit: ajouterJours(j.date, -DETTES_FICTIVES.length - 1 - k),
          endormi_min: a.endormi,
          siestes_min: a.sieste ?? 0,
        }));
        anciennes.reverse();
        const semaines = dettesHebdomadaires(j.date, [...anciennes, ...nuits], CIBLE_MIN, siestesDuJourMin);
        // Scénario « dette » : la proposition doit s'ouvrir quel que soit le jour (le lundi, la
        // semaine n'a encore aucune nuit) ; à défaut de dette dans les nuits fictives, une semaine posée.
        if (options.scenario === 'dette' && semaines.dette_semaine.reste_min <= 5) {
          const finies = Math.max(1, semaines.dette_semaine.nuits_total);
          semaines.dette_semaine = { ...semaines.dette_semaine, ...SEMAINE_DETTE, nuits_mesurees: finies, nuits_total: finies };
        }
        // Comme l'API : les nuits de la semaine que montre la carte (les anciennes, sans phases ni dette prévue).
        const lundiAffiche = semaineAffichee(semaines.dette_semaine, semaines.bilans_semaines);
        const toutes = [
          ...anciennes.map((a) => ({
            nuit: a.nuit,
            dette_min: 0,
            dette_reelle_min: a.endormi_min === null ? null : CIBLE_MIN - a.endormi_min,
            endormi_min: a.endormi_min,
            phases: null,
            incomplete: false,
            siestes_min: a.siestes_min,
            siestes: [],
          })),
          ...nuits,
        ];
        const nuitsSemaine = lundiAffiche ? nuitsDeLaSemaine(lundiAffiche, toutes) : [];
        const cumulMin = sessions.reduce((total, s) => total + Math.max(0, Math.round((t - Date.parse(s.session.ouverte_le)) / MINUTE)), 0);
        return {
          heure_serveur: versInstant(t),
          config_version: 'simulee',
          journee: j,
          appareil_principal: APPAREIL_PRINCIPAL,
          appareils: APPAREILS.map((a) => etatAppareil(a.appareil, a.type, t)),
          sessions: sessions.map((s) => ({
            ...s.session,
            prochaine_question_a: s.prochaineQuestion === null ? null : versInstant(s.prochaineQuestion),
          })),
          sessions_du_jour: {
            cumul_min: Math.min(cumulMin + 35, PLAFOND_SESSIONS_MIN),
            plafond_min: PLAFOND_SESSIONS_MIN,
            par_app: [{ app: 'claude_code', nom: 'Claude Code', cumul_min: 70, plafond_min: 180 }],
            ...(options.rechercheRapide
              ? { recherche_rapide: { quota_min: QUOTA_RECHERCHE_S / 60, utilise_min: Math.floor(rechercheUtiliseeS(t) / 60), reste_s: Math.max(0, QUOTA_RECHERCHE_S - rechercheUtiliseeS(t)) } }
              : {}),
          },
          nuits,
          nuits_semaine: nuitsSemaine,
          dette_cumulee_min: nuits.reduce((total, n) => total + n.dette_min, 0),
          ...semaines,
          siestes_total_min: siestesTotal,
          siestes_du_jour: siestesDuJour,
          siestes_du_jour_min: siestesDuJourMin,
          sieste_tardive: tardive && t < coucherDuJour ? { fin: tardive.fin, coucher: j.coucherApplique } : null,
          sommeil_mesure: { derniere_synchro: versInstant(t - 20 * MINUTE), erreur: null },
          objectif_sommeil_min: CIBLE_MIN,
          levers: avecZone(leversFictifs(t, j.date), 'jours', '00:00'),
          couchers: avecZone(couchersFictifs(j.date), 'nuits', '12:00'),
          phase: phaseA(t),
          actions: actionsA(t),
          engagements_du_jour: engagementsDuJourVue(t),
          engagements_demain: engagementsDemain(t),
          reports_coucher_semaine: reportsCoucherSemaine(t),
          arrets_semaine: arretsSemaine(t),
          soiree: soireeSimulee(t),
          ...engagementsVerifies(t),
          seances_mesurees: { derniere_synchro: versInstant(t - 35 * MINUTE), erreur: null },
          agenda: { derniere_synchro: versInstant(t - 5 * MINUTE), erreur: null },
          todoist: etatTodoist(t),
          taches_bloquantes: {
            prioritaires: tachesBloquantesSimulees(faits.prioritairesRestantes, j.date),
            retard: { total: 0, taches: [] },
          },
        };
      }),

    taches: () =>
      servir((): ReponseTaches => ({
        taches: taches.map((x) => ({
          id: x.id,
          nom: x.nom,
          priorite: x.priorite,
          eligible_le: versInstant(x.creeeLe + DELAI_NOUVELLE_TACHE_MIN * MINUTE),
        })),
        raison_min: RAISON_SESSION_MIN,
      })),

    appsBloquees: (appareil) => servir(() => trouverAppareil(appareil.appareil, maintenant()).apps_bloquees ?? []),

    ouvrirSession: (corps) =>
      servir(() => {
        const t = maintenant();
        avancer(t);
        const appareil = trouverAppareil(corps.appareil, t);
        if (corps.type === 'recherche_rapide') {
          // Comme l'API : sans tâche, sur un PC, une seule à la fois, sur le quota du jour, sans question.
          if (!options.rechercheRapide) throw new ErreurFocus('recherche_rapide_absente', "La recherche rapide n'est pas prévue par la configuration (sessions.recherche_rapide).", 409);
          if (appareil.type === 'iphone') throw new ErreurFocus('recherche_rapide_pc', "La recherche rapide s'ouvre sur un PC.", 409);
          exigerSessionPossible(appareil);
          if (sessions.some((s) => s.session.type === 'recherche_rapide')) throw new ErreurFocus('recherche_deja_ouverte', 'Une recherche rapide est déjà en cours.', 409);
          const resteS = QUOTA_RECHERCHE_S - rechercheUtiliseeS(t);
          if (resteS <= 0) throw new ErreurFocus('quota_epuise', 'Recherche rapide : les 20 min du jour sont utilisées.', 409);
          const permises = new Set((appareil.apps_bloquees ?? []).map((a) => a.id));
          if (corps.apps.length === 0 || corps.apps.some((a) => !permises.has(a))) {
            throw new ErreurFocus('apps_invalides', 'Choisissez au moins une app bloquée sur cet appareil.', 400);
          }
          const fournis = (corps.raison ?? '').trim().length;
          if (fournis < RAISON_SESSION_MIN) {
            throw new ErreurFocus('raison_requise', `Ouvrir une session demande une raison d'au moins ${RAISON_SESSION_MIN} caractères (${fournis} fournis).`, 400);
          }
          compteur += 1;
          const id = `s_${compteur}`;
          sessions.push({
            session: {
              id,
              appareil: appareil.appareil,
              tache: null,
              type: 'recherche_rapide',
              apps: [...corps.apps],
              domaines: domainesDe(appareil.type, corps.apps),
              ouverte_le: versInstant(t),
              question: null,
              fin_au_plus_tard: versInstant(t + resteS * 1000),
            },
            prochaineQuestion: null,
          });
          raisons.set(id, corps.raison!.trim());
          return;
        }
        exigerSessionPossible(appareil);
        const tache = taches.find((x) => x.id === corps.tache_id);
        if (!tache) throw new ErreurFocus('tache_inconnue', 'Tâche introuvable ou déjà terminée.', 404);
        const eligibleLe = tache.creeeLe + DELAI_NOUVELLE_TACHE_MIN * MINUTE;
        if (t < eligibleLe) {
          throw new ErreurFocus(
            'tache_trop_recente',
            `Tâche créée il y a moins de ${DELAI_NOUVELLE_TACHE_MIN} min : éligible à ${heureLocale(eligibleLe, fuseau)}.`,
            409,
          );
        }
        const permises = new Set((appareil.apps_bloquees ?? []).map((a) => a.id));
        if (corps.apps.length === 0 || corps.apps.some((a) => !permises.has(a))) {
          throw new ErreurFocus('apps_invalides', 'Choisissez au moins une app bloquée sur cet appareil.', 400);
        }
        // Comme l'API quand `sessions.raison_min` est posé : jugée en dernier.
        const fournis = (corps.raison ?? '').trim().length;
        if (fournis < RAISON_SESSION_MIN) {
          throw new ErreurFocus('raison_requise', `Ouvrir une session demande une raison d'au moins ${RAISON_SESSION_MIN} caractères (${fournis} fournis).`, 400);
        }
        compteur += 1;
        const nouvelle: SessionInterne = {
          session: {
            id: `s_${compteur}`,
            appareil: appareil.appareil,
            tache: { id: tache.id, nom: tache.nom },
            apps: [...corps.apps],
            domaines: domainesDe(appareil.type, corps.apps),
            ouverte_le: versInstant(t),
            question: null,
          },
          prochaineQuestion: null,
        };
        // Comme l'API réelle : la question est créée tout de suite, avec un posee_a futur.
        poserQuestion(nouvelle, t + INTERVALLE_QUESTION_SIMULE_S * 1000);
        sessions.push(nouvelle);
        if (corps.raison?.trim()) raisons.set(nouvelle.session.id, corps.raison.trim());
      }),

    ajouterApp: (sessionId, app) =>
      servir(() => {
        const t = maintenant();
        avancer(t);
        const s = trouverSession(sessionId);
        const appareil = trouverAppareil(s.session.appareil, t);
        exigerSessionPossible(appareil);
        if (!(appareil.apps_bloquees ?? []).some((a) => a.id === app)) {
          throw new ErreurFocus('app_invalide', "Cette app n'est pas bloquée sur cet appareil.", 400);
        }
        if (!s.session.apps.includes(app)) s.session.apps.push(app);
        s.session.domaines = domainesDe(appareil.type, s.session.apps);
      }),

    repondre: (sessionId, corps) =>
      servir(() => {
        const t = maintenant();
        avancer(t);
        const s = trouverSession(sessionId);
        const q = s.session.question;
        if (!q || q.id !== corps.question_id) {
          throw new ErreurFocus('question_inconnue', "Cette question n'est plus en attente.", 409);
        }
        if (corps.reponse === 'arrete') {
          sessions = sessions.filter((x) => x !== s);
          return;
        }
        const continuerDes = Date.parse(q.posee_a) + q.attente_s * 1000;
        if (t < continuerDes) {
          throw new ErreurFocus('trop_tot', `Trop tôt : attendez encore ${Math.ceil((continuerDes - t) / 1000)} s.`, 409);
        }
        const cle = cleContinue(s.session.tache?.id ?? '', t);
        continues.set(cle, (continues.get(cle) ?? 0) + 1);
        // Comme l'API réelle : la question suivante est renvoyée tout de suite, posee_a futur.
        poserQuestion(s, t + INTERVALLE_QUESTION_SIMULE_S * 1000);
      }),

    fermerSession: (sessionId) =>
      servir(() => {
        avancer(maintenant());
        const s = trouverSession(sessionId);
        if (s.session.type === 'recherche_rapide') rechercheFinieS += Math.max(0, Math.floor((maintenant() - Date.parse(s.session.ouverte_le)) / 1000));
        finies.push(passee(s.session, maintenant(), 'fermee', raisons.get(s.session.id) ?? null));
        sessions = sessions.filter((x) => x !== s);
      }),

    // Démonstration : un usage fictif, plus faible chaque semaine en arrière, sur 4 semaines.
    usageClaudeCode: (debut) =>
      servir(() => {
        const aujourdhui = dateLocale(maintenant(), fuseau);
        const rang = (jourDeSemaine(aujourdhui) + 6) % 7;
        const courante = ajouterJours(aujourdhui, -rang);
        const lundi = debut ?? courante;
        const recul = Math.round((Date.parse(`${courante}T00:00:00Z`) - Date.parse(`${lundi}T00:00:00Z`)) / (7 * 86_400_000));
        const base = [95, 140, 60, 185, 120, 40, 75];
        const jours = base.map((m, i) => {
          const date = ajouterJours(lundi, i);
          const minutes = date > aujourdhui ? 0 : Math.round(m / (1 + recul * 0.4));
          return { date, minutes, messages: Math.round(minutes / 6) };
        });
        const total = jours.reduce((t, j) => t + j.minutes, 0);
        return {
          debut: lundi,
          fin: ajouterJours(lundi, 6),
          fuseau,
          aujourdhui,
          total_min: total,
          messages: jours.reduce((t, j) => t + j.messages, 0),
          jours,
          par_dossier: total === 0 ? [] : [{ nom: 'conversations/focus', minutes: Math.round(total * 0.55) }, { nom: 'Documents/site', minutes: Math.round(total * 0.3) }, { nom: 'conversations/devoirs', minutes: Math.round(total * 0.2) }],
          par_profil: total === 0 ? [] : [{ nom: 'perso', minutes: Math.round(total * 0.7) }, { nom: 'travail', minutes: Math.round(total * 0.4) }],
          precedente_consultable: recul < 3,
          derniere_activite: null,
        };
      }),
    // Démonstration : la semaine demandée reprend les mesures fictives des 7 derniers jours, datées
    // de cette semaine-là (les heures gardent leur écart au jour).
    semaineSommeil: async (debut) => {
      const s = await api.statut();
      const fin = ajouterJours(debut, 6);
      const jours = Math.round((Date.parse(`${fin}T00:00:00Z`) - Date.parse(`${s.journee.date}T00:00:00Z`)) / 86_400_000);
      const d = (date: DateLocale) => ajouterJours(date, jours);
      const i = <T extends string | null>(instant: T): T => (instant === null ? instant : (versInstant(Date.parse(instant) + jours * 86_400_000) as T));
      const nuits = (s.nuits ?? []).map((n) => ({ ...n, nuit: d(n.nuit) }));
      const bilans = s.bilans_semaines ?? [];
      const rang = Math.min(bilans.length - 1, Math.max(0, Math.round(-jours / 7)));
      const vide = { debut, fin, dette_min: 0, rattrape_min: 0, non_rattrape_min: 0, nuits_mesurees: 0, nuits_total: 7 };
      return copie({
        debut,
        fin,
        fuseau,
        precedente_consultable: -jours < 7 * 8,
        semaine: { ...(bilans[rang] ?? vide), debut, fin },
        precedente: { ...(bilans[rang + 1] ?? vide), debut: ajouterJours(debut, -7), fin: ajouterJours(debut, -1) },
        nuits,
        siestes_du_dimanche_min: 0,
        levers: { ...s.levers!, jours: s.levers!.jours.map((l) => ({ ...l, date: d(l.date), prevu: i(l.prevu), mesure: i(l.mesure) })) },
        couchers: { ...s.couchers!, nuits: s.couchers!.nuits.map((c) => ({ ...c, nuit: d(c.nuit), prevu: i(c.prevu), mesure: i(c.mesure) })) },
      });
    },
    etiquettesTodoist: () => servir(() => ({ connecte: true, etiquettes: ['lecture', 'maths', 'planning', 'recap'] })),
    groupesApps: () => servir(reponseGroupes),
    enregistrerGroupesApps: (groupes) =>
      servir(() => {
        const noms = new Set<string>();
        groupesApps = groupes.map((g, i) => {
          const nom = g.nom.trim();
          if (!nom || nom.length > 40) throw new ErreurFocus('demande_invalide', `Groupe ${i + 1} : nom de 1 à 40 caractères attendu.`, 400);
          if (noms.has(nom.toLocaleLowerCase('fr'))) throw new ErreurFocus('demande_invalide', `Groupe ${i + 1} : un autre groupe s'appelle déjà « ${nom} ».`, 400);
          noms.add(nom.toLocaleLowerCase('fr'));
          const apps = [...new Set(g.apps)];
          if (apps.length === 0) throw new ErreurFocus('demande_invalide', `Groupe ${i + 1} : de 1 à 40 apps attendues.`, 400);
          const inconnue = apps.find((a) => !CATALOGUE[a]);
          if (inconnue) throw new ErreurFocus('demande_invalide', `Groupe ${i + 1} : app inconnue « ${inconnue} ».`, 400);
          compteur += 1;
          return { id: g.id ?? `g_${compteur}`, nom, apps, preselection: g.preselection };
        });
        return reponseGroupes();
      }),

    historiqueSessions: (jours = 7) =>
      servir(() => {
        const t = maintenant();
        const aujourdhui = dateLocale(t, fuseau);
        const depuis = ajouterJours(aujourdhui, -(jours - 1));
        const hier = ajouterJours(aujourdhui, -1);
        // Deux sessions fictives la veille, pour que l'historique ne soit pas vide en démonstration.
        const veille: SessionPassee[] = jours < 2 ? [] : [
          {
            id: 's_hier_1', type: 'travail', tache: { id: 't1', nom: 'Exercices de probabilités' }, appareil: APPAREIL_PRINCIPAL,
            apps: [{ id: 'claude_ai', nom: CATALOGUE.claude_ai?.nom ?? 'Claude' }],
            ouverte_le: versInstant(instantLocal(hier, '16:10', fuseau)), fermee_le: versInstant(instantLocal(hier, '16:52', fuseau)),
            motif_fin: 'tache_terminee', raison: 'Vérifier ma démarche sur les exercices 3 et 5.', duree_min: 42,
          },
          {
            id: 's_hier_2', type: 'travail', tache: { id: 't4', nom: "Préparer l'exposé d'histoire" }, appareil: APPAREIL_PRINCIPAL,
            apps: [{ id: 'youtube', nom: CATALOGUE.youtube?.nom ?? 'YouTube' }],
            ouverte_le: versInstant(instantLocal(hier, '17:30', fuseau)), fermee_le: versInstant(instantLocal(hier, '17:49', fuseau)),
            motif_fin: 'sans_reponse', raison: 'Regarder le documentaire cité dans le sujet.', duree_min: 19,
          },
        ];
        const toutes = [...veille, ...finies, ...sessions.map((s) => passee(s.session, t, null, raisons.get(s.session.id) ?? null))];
        const parJour = new Map<DateLocale, SessionPassee[]>();
        for (const s of toutes) {
          const jour = dateLocale(Date.parse(s.ouverte_le), fuseau);
          if (jour < depuis) continue;
          parJour.set(jour, [...(parJour.get(jour) ?? []), s]);
        }
        return {
          fuseau,
          depuis,
          jours: [...parJour.entries()]
            .sort(([a], [b]) => (a < b ? 1 : -1))
            .map(([date, liste]) => ({
              date,
              total_min: liste.reduce((total, s) => total + s.duree_min, 0),
              sessions: [...liste].sort((a, b) => (a.ouverte_le < b.ouverte_le ? 1 : -1)),
            })),
        };
      }),

    prixException: (corps: CorpsException) => servir(() => calculerPrix(normaliser(corps.demande), maintenant(), corps.friction)),

    enregistrerException: (corps) =>
      servir(() => {
        const t = maintenant();
        const demande = normaliser(corps.demande);
        const prix = calculerPrix(demande, t, corps.friction);
        if (prix.frictionManquante) throw new ErreurFocus('friction_requise', prix.motifRefus ?? 'Raison exigée.', 400);
        if (!prix.admissible) throw new ErreurFocus('exception_refusee', prix.motifRefus ?? 'Exception refusée.', 409);
        compteur += 1;
        exceptions.push({
          id: `e_${compteur}`,
          demande: copie(demande),
          creeeLe: versInstant(t),
          raison: corps.friction?.raison,
          // Décision de nuit : coucher repoussé après l'ouverture (journalisée, sans limite), reculé
          // après le verrou ou levé pour la nuit (12/12).
          pendantNuit:
            prix.friction === 'verrou' || prix.friction === 'sous_plancher' || (demande.type === 'coucher' && prix.friction === 'raison' && t >= ouverture(demande.nuit, exceptions)),
        });
      }),
    prixDecalageSuite: (corps) => servir(() => etapesDuDecalageSuite(corps, maintenant()).prix),
    decalerSuite: (corps) =>
      servir(() => {
        const t = maintenant();
        const { demandes, prix } = etapesDuDecalageSuite(corps, t);
        if (prix.frictionManquante) throw new ErreurFocus('friction_requise', prix.motifRefus ?? 'Raison exigée.', 400);
        if (!prix.admissible) throw new ErreurFocus('exception_refusee', prix.motifRefus ?? 'Exception refusée.', 409);
        for (const demande of demandes) {
          compteur += 1;
          exceptions.push({ id: `e_${compteur}`, demande, creeeLe: versInstant(t), raison: corps.friction?.raison, pendantNuit: false });
        }
      }),
    prixDeplacement: (corps) => servir(() => etapesDuDeplacement(corps, maintenant()).prix),
    deplacer: (corps) =>
      servir(() => {
        const t = maintenant();
        const { demandes, prix } = etapesDuDeplacement(corps, t);
        // Tout ou rien, comme l'API : un refus sur l'ajout n'écrit pas le retrait.
        for (const p of [prix.retrait, prix.ajout]) {
          if (p.frictionManquante) throw new ErreurFocus('friction_requise', p.motifRefus ?? 'Raison exigée.', 400);
          if (!p.admissible) throw new ErreurFocus('exception_refusee', p.motifRefus ?? 'Exception refusée.', 409);
        }
        for (const demande of demandes) {
          compteur += 1;
          exceptions.push({ id: `e_${compteur}`, demande, creeeLe: versInstant(t), raison: corps.friction?.raison, pendantNuit: false });
        }
      }),
    engagements: (demande) =>
      servir((): ReponseEngagements => {
        const t = maintenant();
        const aujourdhui = dateLocale(t, fuseau);
        const mois = demande ?? aujourdhui.slice(0, 7);
        const lundiDe = (date: DateLocale) => ajouterJours(date, -((jourDeSemaine(date) + 6) % 7));
        const [annee, numero] = mois.split('-').map(Number) as [number, number];
        const dernier = new Date(Date.UTC(annee, numero, 0)).toISOString().slice(0, 10);
        const debut = lundiDe(`${mois}-01`);
        const nombre = Math.round((Date.parse(ajouterJours(lundiDe(dernier), 6)) - Date.parse(debut)) / 86_400_000) + 1;
        const jours = Array.from({ length: nombre }, (_, n) => {
          const date = ajouterJours(debut, n);
          const passe = date < aujourdhui;
          const repetes = repetesDuJour(date, exceptions);
          const suiviDe = (id: string, e?: EngagementDuJour): Suivi | null => {
            if (VERIFIES.includes(id)) return { mesure: 'seance', etiquette: null };
            const v = e?.suivi ?? repetes.get(id)?.verification;
            return v ? { mesure: v.mesure, etiquette: v.etiquette ?? null } : null;
          };
          const etatDe = (id: string, obligatoire: boolean, retire: boolean, suivi: Suivi | null): EtatEngagement => {
            if (suivi === null) return retire ? 'retire' : passe ? 'passe' : 'prevu';
            if (!obligatoire) return retire || passe ? 'facultatif_non_fait' : 'a_faire';
            if (retire) return 'saute_declare';
            if (!passe) return 'a_faire';
            // Créé depuis l'interface : la démonstration n'a aucune coche, un jour passé est sauté.
            if (!VERIFIES.includes(id)) return 'saute_non_declare';
            // Une séance passée sur quatre est manquée : de quoi montrer « sautée ».
            return Number(date.slice(8)) % 4 === 0 ? 'saute_non_declare' : 'fait';
          };
          const arrivees = new Map<string, DateLocale>();
          for (const { demande: d } of exceptions) {
            if (d.type !== 'ajoute' || d.date !== date) continue;
            if (d.de) arrivees.set(d.libelle, d.de);
            else arrivees.delete(d.libelle);
          }
          const prevus = [...engagementsDuJour(date, exceptions)].map(([id, e]) => {
            const suivi = suiviDe(id, e);
            return {
              id,
              nom: e.nom,
              heure: e.heure === null ? null : versInstant(instantLocal(date, versHeure(e.heure), fuseau)),
              obligatoire: e.obligatoire,
              origine: e.origine,
              verifiable: suivi !== null,
              etat: etatDe(id, e.obligatoire, false, suivi),
              deplace_de: arrivees.get(id) ?? null,
              repete: e.repete ?? null,
              suivi,
              icone: icones[id] ?? null,
            };
          });
          // Prévus (routine ou répétition), retirés et absents à la fin : simplement retirés (affichés) ou déplacés (non).
          const dus = [...(ENGAGEMENTS_PAR_JOUR[jourDeSemaine(date)] ?? []), ...repetes.keys()];
          const retraits = new Map<string, DateLocale | null>();
          for (const { demande: d } of exceptions) {
            if (!concerne(d, date)) continue;
            if (d.type === 'retire' && dus.includes(d.engagement)) retraits.set(d.engagement, d.vers ?? null);
            else if (d.type === 'ajoute') retraits.delete(d.libelle);
          }
          const retires = [...retraits]
            .filter(([id, vers]) => vers === null && !prevus.some((e) => e.id === id))
            .map(([id]) => {
              const regle = repetes.get(id);
              const suivi = suiviDe(id);
              const obligatoire = regle ? (regle.obligatoire ?? true) : (engagementDuJour(id, date)?.obligatoire ?? true);
              return {
                id,
                nom: ENGAGEMENTS[id]?.nom ?? id,
                heure: null,
                obligatoire,
                origine: regle ? ('exception' as const) : ('routine' as const),
                verifiable: suivi !== null,
                etat: etatDe(id, obligatoire, true, suivi),
                deplace_de: null,
                raison_retrait: exceptions.findLast((x) => x.demande.type === 'retire' && x.demande.date === date && x.demande.engagement === id)?.raison ?? null,
                repete: regle?.repete ? { depuis: regle.date, jours: regle.repete.jours, jusqu: regle.repete.jusqu ?? null } : null,
                suivi,
                icone: icones[id] ?? null,
              };
            });
          return { date, modifiable: !passe, engagements: [...prevus, ...retires] };
        });
        return {
          mois,
          aujourdhui,
          jours,
          catalogue: Object.entries(ENGAGEMENTS).map(([id, e]) => ({
            id,
            nom: e.nom,
            verifiable: VERIFIES.includes(id),
            heure: e.heure,
            preparation_min: e.preparationMin,
            // Lundi d'abord : l'index 0 des engagements par jour est le dimanche.
            jours: JOURS_SEMAINE.filter((j) => (ENGAGEMENTS_PAR_JOUR[(JOURS_SEMAINE.indexOf(j) + 1) % 7] ?? []).includes(id)),
            suivi: VERIFIES.includes(id) ? { mesure: 'seance' as const, etiquette: null } : null,
            icone: icones[id] ?? null,
          })),
        };
      }),
    choisirIcone: (engagement, icone) =>
      servir(() => {
        if (icone === null) delete icones[engagement];
        else icones[engagement] = icone;
      }),
    connecteurs: () =>
      servir(() => {
        const il_y_a = (min: number) => versInstant(maintenant() - min * MINUTE);
        const serveur = { origine: 'serveur' as const, connectable: false, connecte_le: null, erreur: null };
        return {
          connecteurs: [
            { id: 'google_agenda' as const, origine: googleConnecte ? ('page' as const) : null, connectable: true, connecte_le: googleConnecte ? il_y_a(60 * 24) : null, derniere_synchro: googleConnecte ? il_y_a(7) : null, erreur: null },
            { id: 'todoist' as const, ...serveur, derniere_synchro: il_y_a(3) },
            { id: 'xiaomi' as const, ...serveur, derniere_synchro: il_y_a(12) },
            { id: 'hevy' as const, ...serveur, derniere_synchro: null, erreur: 'cle_hevy_refusee' },
          ],
        };
      }),
    // Démonstration : pas de Google ; la connexion est simulée sur place (aucune redirection).
    connecterGoogle: () =>
      servir(() => {
        googleConnecte = true;
        return { url: '' };
      }),
    deconnecterGoogle: () =>
      servir(() => {
        googleConnecte = false;
        return { revoque: true };
      }),
    // Rien à synchroniser en démonstration : le statut relu (late binding, comme le remplacerait un test).
    synchroniser: (source) => servir(() => ({ source, fait: true })),
    actualiser: () => api.statut(),
  };
  return api;
}
