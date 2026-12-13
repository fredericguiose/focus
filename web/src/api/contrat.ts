// Contrat de l'interface avec l'API (docs/conception.md §4). Le format réel des réponses et sa
// conversion vers ces types sont dans fil.ts ; l'API simulée produit directement ces types.
import type {
  ActionsIphone,
  ActionsPc,
  DateLocale,
  DemandeException,
  Exception,
  FrictionFournie,
  Instant,
  Journee,
  JourSemaine,
  Priorite,
  PrixException,
  TypeAppareil,
  TypeMesure,
} from '../../../core/src/types';

export type { ActionsIphone, ActionsPc, DateLocale, DemandeException, Exception, FrictionFournie, Instant, Journee, JourSemaine, Priorite, PrixException, TypeAppareil, TypeMesure };

/** Corps de toute réponse d'erreur (§4.2). */
export interface CorpsErreur {
  erreur: string;
  message: string;
}

/** App bloquée par le mode en vigueur sur un appareil, avant les sessions. */
/** Plafond propre à une app : une session qui la contient compte ici, pas sur le plafond commun. */
export interface PlafondApp {
  app: string;
  nom: string;
  cumul_min: number;
  plafond_min: number;
}

export interface AppBloquee {
  id: string;
  nom: string;
  /** Domaines exacts, tels qu'écrits dans le fichier hosts (vide pour l'iPhone). */
  domaines: string[];
  /** Identifiant de l'app sur iPhone, s'il y en a un (donné par l'API réelle). */
  iphone?: string | null;
}

/** Type d'une condition de mode (conception §2.6), tel que l'API le résume pour l'affichage. */
export type TypeCondition = 'toujours' | 'heure' | 'planning' | 'recap' | 'prioritaires' | 'retard' | 'taches' | 'sous_plancher' | 'engagement_du' | 'engagement_fait';

export interface ConditionParcours {
  type: TypeCondition;
  /** Le fait, énoncé positivement (« Planning du jour »), même pour un mode `pas`. */
  libelle: string;
  /** État réel du fait maintenant (fait / pas fait ; heure atteinte ou non). */
  vraie: boolean;
  /** Précision lisible, ex. « à faire », « en retard depuis le 8 oct. », « +20 min de report ». */
  detail: string | null;
  /** Pour une condition `heure` : l'instant à partir duquel le fait est vrai. */
  a: Instant | null;
  /** Le mode exige le contraire du fait (`pas`). Absent d'une API plus ancienne. */
  niee?: boolean;
}

/** Un mode de la routine du jour pour cet appareil, avec ses conditions évaluées maintenant. */
export interface EtapeParcours {
  mode: string;
  nom: string;
  /** Faux si le mode ne concerne pas cet appareil (ex. journée verrouillée sur l'iPhone). */
  applicable: boolean;
  actif: boolean;
  logique: 'tous' | 'un_parmi' | 'pas' | 'simple';
  conditions: ConditionParcours[];
}

/** Comment le mode en cours finira. Seule une sortie `certaine` justifie un compte à rebours. */
export interface SortieMode {
  texte: string;
  certaine: boolean;
  /** Fin au plus tard (ex. le coucher), quoi qu'il arrive. */
  au_plus_tard: Instant;
}

export interface StatutAppareil {
  /** Nom de l'appareil dans la config, ex. "pc_linux". */
  appareil: string;
  type: TypeAppareil;
  mode: string;
  /** Phrase lisible : pourquoi ce mode. */
  raison: string;
  sessions: 'autorisees' | 'interdites';
  /** Une session peut-elle s'ouvrir ici maintenant (§4.5) ; sinon `session_motif` dit pourquoi. */
  session_possible: boolean;
  session_motif: string | null;
  /**
   * Fin du segment en cours si les faits ne changent pas (planning, tâches…) : ce n'est pas une
   * certitude, ne pas l'afficher comme telle ; préférer `sortie`.
   */
  jusqua?: Instant | null;
  /** Modes de la routine, dans l'ordre de priorité (optionnel : absent d'une API plus ancienne). */
  parcours?: EtapeParcours[];
  sortie?: SortieMode;
  /** Dernier appel authentifié de l'appareil (`dernier_ping`, précision 5 min), null s'il n'a jamais appelé. */
  vu_le: Instant | null;
  /** Actions du mode en vigueur (domaines ou identifiants iPhone bloqués). */
  actions?: ActionsPc | ActionsIphone;
  /** Donné par l'API (`apps_bloquees`) ; absent d'une API plus ancienne, `ApiFocus.appsBloquees` le reconstitue. */
  apps_bloquees?: AppBloquee[];
  /** Groupes du catalogue que le mode bloque ici, réduits aux apps bloquées (absent d'une API plus ancienne). */
  groupes_bloques?: GroupeBloque[];
}

export interface GroupeBloque {
  id: string;
  /** Nom lisible, ex. « IA conversationnelle ». */
  nom: string;
  /** Identifiants des apps bloquées du groupe. */
  apps: string[];
}

export interface Question {
  id: string;
  posee_a: Instant;
  /** Secondes à attendre après `posee_a` avant qu'un « continue » soit accepté. */
  attente_s: number;
  expire_a: Instant;
}

export interface SessionOuverte {
  id: string;
  appareil: string;
  /** null pour une recherche rapide (12/12) : pas de tâche. */
  tache: { id: string; nom: string } | null;
  /** Absent d'une API plus ancienne : `travail`. */
  type?: 'travail' | 'recherche_rapide';
  /** Instant où elle sera fermée quoi qu'il arrive (fin du quota, plafond, mode qui interdit) ; null : aucun d'ici là. */
  fin_au_plus_tard?: Instant | null;
  apps: string[];
  domaines: string[];
  ouverte_le: Instant;
  question: Question | null;
  /** Prochaine question prévue, si l'API la donne (champ optionnel, pas encore renvoyé par l'API réelle). */
  prochaine_question_a?: Instant | null;
}

/** Minutes de chaque phase d'une nuit mesurée (montre Xiaomi). */
export interface PhasesSommeil {
  legere: number;
  profonde: number;
  rem: number;
  eveil: number;
}

/** Bilan d'une nuit passée : dette positive = moins dormi que la cible. */
export interface NuitPassee {
  nuit: string;
  /** Dette prévue : cible − (lever − coucher appliqué). */
  dette_min: number;
  /** Dette réelle : cible − temps endormi mesuré ; null ou absente sans mesure. */
  dette_reelle_min?: number | null;
  /** Minutes dormies mesurées par la montre (siestes exclues) ; null ou absent sans mesure. */
  endormi_min?: number | null;
  phases?: PhasesSommeil | null;
  /** La montre a marqué la mesure incomplète. */
  incomplete?: boolean;
  /** Siestes de la journée D (avant la nuit D), en minutes dormies ; absent d'une API plus ancienne. */
  siestes_min?: number;
  siestes?: Sieste[];
}

/**
 * Dette de sommeil d'une semaine (lundi → dimanche ; une nuit appartient à la semaine du matin où elle
 * se termine : celle de dimanche à lundi ouvre la semaine, celle de samedi à dimanche la clôt), règle
 * comptable : `dette_min` = Σ des manques des nuits mesurées ; `rattrape_min` = Σ des surplus +
 * siestes (celle de la journée D + 1 rattrape la nuit D) ; reste = max(0, dette − rattrapé).
 */
export interface DetteSemaine {
  /** Lundi et dimanche de la semaine. */
  debut: DateLocale;
  fin: DateLocale;
  dette_min: number;
  rattrape_min: number;
  reste_min: number;
  /** Nuits de ce soir à celle de samedi à dimanche, incluses (1 le samedi, 7 le dimanche soir). */
  nuits_restantes: number;
  /** Nuits finies de la semaine, et celles que la montre a mesurées. */
  nuits_mesurees: number;
  nuits_total: number;
}

/** Bilan d'une semaine close, recalculé à partir des mesures. */
export interface BilanSemaine {
  debut: DateLocale;
  fin: DateLocale;
  dette_min: number;
  rattrape_min: number;
  non_rattrape_min: number;
  nuits_mesurees: number;
  nuits_total: number;
}

/**
 * GET /v1/claude-code/usage?debut= (13/12) : l'usage de Claude Code sur une semaine, mesuré par le
 * collecteur du PC dans les transcriptions locales. Chaque total réunit les conversations parallèles.
 */
export interface UsageClaudeCode {
  debut: DateLocale;
  fin: DateLocale;
  fuseau: string;
  aujourdhui: DateLocale;
  total_min: number;
  /** Messages écrits par la personne. */
  messages: number;
  jours: { date: DateLocale; minutes: number; messages: number }[];
  par_dossier: { nom: string; minutes: number }[];
  par_profil: { nom: string; minutes: number }[];
  precedente_consultable: boolean;
  derniere_activite: Instant | null;
}

/**
 * GET /v1/sommeil/semaine?debut= (13/12) : une semaine close, du lundi au dimanche, pour remonter
 * dans les cartes Sommeil et Régularité. `precedente` : son compte, pour la tendance.
 */
export interface SemaineDeSommeil {
  debut: DateLocale;
  fin: DateLocale;
  fuseau: string;
  /** Faux : pas de semaine plus ancienne à montrer. */
  precedente_consultable: boolean;
  semaine: BilanSemaine;
  precedente: BilanSemaine;
  nuits: NuitPassee[];
  /** Siestes du dimanche : elles rattrapent la nuit de samedi à dimanche. */
  siestes_du_dimanche_min: number;
  levers: RegulariteLevers;
  couchers: RegulariteCouchers;
}

/** Une sieste : session de sommeil prise pendant la journée de veille. */
export interface Sieste {
  debut: Instant;
  fin: Instant;
  minutes: number;
}

/** Lever d'un jour : prévu (plan de la veille au soir) et mesuré par la montre. */
export interface LeverDuJour {
  /**
   * 13/12 : bande de régularité de ce jour, en minutes depuis le pivot (minuit pour un lever, midi
   * pour un endormissement) : large du repère, centrée sur les mesures des 7 jours qui finissent ce
   * jour-là. null sous 2 mesures ; absente d'une API plus ancienne (une seule bande pour la période).
   */
  bande?: { bas_min: number; haut_min: number } | null;
  date: DateLocale;
  /** Fuseau de la routine de ce jour, dans lequel lire ses heures (voyage) ; absent d'une API plus ancienne. */
  fuseau?: string;
  prevu: Instant;
  /** Vrai si le prévu a été figé la veille au soir ; faux s'il est recalculé. */
  prevu_fige: boolean;
  /** null sans mesure. */
  mesure: Instant | null;
  /** Mesuré − prévu en minutes (positif : levé plus tard que prévu) ; null sans mesure. */
  ecart_min: number | null;
  /** Mesure non comptée (référence du plan, amplitude) : retour d'un autre fuseau. Absent sinon. */
  ignore?: 'decalage_horaire';
}

/** Régularité des levers : affichée, ne bloque rien. */
export interface RegulariteLevers {
  /** 7 derniers jours (le dernier = la journée en cours), du plus ancien au plus récent. */
  jours: LeverDuJour[];
  /** Lever mesuré le plus tôt et le plus tard (heures locales, mesures ignorées exclues) ; null sous 2 mesures. */
  amplitude: { plus_tot: Instant; plus_tard: Instant; ecart_min: number; mesures: number } | null;
  /** Écart maximal voulu entre deux levers d'une même semaine (`sommeil.ecart_lever_max`). */
  limite_min: number;
}

/** Coucher d'une nuit : prévu (plan au coucher) et endormissement mesuré par la montre. */
export interface CoucherDeLaNuit {
  /**
   * 13/12 : bande de régularité de ce jour, en minutes depuis le pivot (minuit pour un lever, midi
   * pour un endormissement) : large du repère, centrée sur les mesures des 7 jours qui finissent ce
   * jour-là. null sous 2 mesures ; absente d'une API plus ancienne (une seule bande pour la période).
   */
  bande?: { bas_min: number; haut_min: number } | null;
  /** Date du soir. */
  nuit: DateLocale;
  /** Fuseau de la routine du soir, dans lequel lire ses heures (voyage) ; absent d'une API plus ancienne. */
  fuseau?: string;
  prevu: Instant;
  /** Vrai si le prévu a été figé par la photo de la nuit ; faux s'il est recalculé. */
  prevu_fige: boolean;
  /** Endormissement mesuré (début de la nuit principale) ; null sans mesure. */
  mesure: Instant | null;
  /** Mesuré − prévu en minutes (positif : endormi plus tard que prévu) ; null sans mesure. */
  ecart_min: number | null;
  /** Mesure non comptée dans l'amplitude : retour d'un autre fuseau. Absent sinon. */
  ignore?: 'decalage_horaire';
}

/** Régularité des couchers : affichage seul, aucune contrainte (le coucher prévu découle du lever). */
export interface RegulariteCouchers {
  /** 7 nuits avant la journée en cours, de la plus ancienne à la plus récente. */
  nuits: CoucherDeLaNuit[];
  /** Endormissement mesuré le plus tôt et le plus tard (comptés depuis midi : 23:30 et 00:30 font 1 h) ; null sous 2 mesures. */
  amplitude: { plus_tot: Instant; plus_tard: Instant; ecart_min: number; mesures: number } | null;
  /** Repère : le même écart maximal que les levers (`sommeil.ecart_lever_max`). */
  limite_min: number;
}

/** À quoi sert une étiquette citée par la config (api/src/planifie.ts, `usagesDesEtiquettes`). */
export type UsageEtiquette = 'planning' | 'recap' | 'exclusion' | 'condition';

/** État Todoist : étiquettes citées par la config et introuvables dans Todoist (vérifiées par la tâche planifiée). */
export interface EtatTodoist {
  /** Dernière fois que les tâches Todoist ont changé. */
  dernier_changement: Instant | null;
  /** Dernière vérification des étiquettes ; null si jamais faite. */
  etiquettes_verifiees_le: Instant | null;
  etiquettes_manquantes: string[];
  /** Rôle de chaque étiquette manquante (absent d'une API plus ancienne). */
  etiquettes_manquantes_detail?: { etiquette: string; usages: UsageEtiquette[]; modes: string[] }[];
}

/** Moment de la journée, décidé par l'API. */
/** `sans_coucher` (12/12) : le coucher de la nuit est levé (mode « −6 h »), jusqu'à « Je vais dormir » ou au lever. */
export type Phase = 'journee' | 'soiree' | 'nuit' | 'sans_coucher';

/** Ce que l'interface peut proposer maintenant : l'API décide, l'interface suit. */
export interface ActionsStatut {
  je_vais_dormir: { disponible: boolean; motif: string | null };
  /** `verrou` (12/12) : le verrou est posé, le coucher recule encore de `pas_max_min` au plus à la fois. */
  decaler_coucher: { mode: 'raison' | 'decision_de_nuit' | 'verrou' | 'indisponible'; motif: string | null; pas_max_min?: number };
  /** 12/12 : renoncer au coucher de la nuit (mode « −6 h »). Absent si la configuration ne le prévoit pas. */
  sous_plancher?: {
    disponible: boolean;
    motif: string | null;
    en_cours: boolean;
    /** Plancher de nuit de la configuration : il nomme le mode (« −6 h »). */
    plancher_min: number;
    /** Ce que le mode impose au PC tant qu'il dure. */
    effets: { noir_et_blanc: boolean; ferme: string[] };
  };
}

/** Engagement du lendemain (jour du prochain lever), tel que la config et les exceptions le donnent. */
export interface EngagementDemain {
  /** Clé de l'engagement : c'est elle qu'on envoie dans `retire` et `decale`. */
  id: string;
  nom: string;
  reveil: Instant | null;
  heure: Instant | null;
  /** Obligatoire : le retirer ou le repousser demande une raison. Facultatif : libre. */
  obligatoire: boolean;
  /** Ne fixe pas le réveil ; « décaler » lui donne une heure pour ce jour-là. */
  sans_heure: boolean;
  origine: 'routine' | 'exception';
}

/**
 * fait ; sauté et déclaré (exception « retire ») ; sauté sans le dire ; facultatif et non fait
 * (jamais compté dans les sautés) ; pas encore fait (aujourd'hui ou à venir).
 */
/** `connecteur_inactif` (12/12) : jour passé sans mesure, mais la source n'a pas synchronisé depuis : rien ne dit « sauté ». */
export type StatutEngagement = 'fait' | 'saute_declare' | 'saute_non_declare' | 'facultatif_non_fait' | 'a_faire' | 'connecteur_inactif';

/** Un engagement vérifié par une mesure (ex. séance Hevy) un jour où il était prévu. */
export interface EngagementVerifie {
  date: DateLocale;
  engagement: string;
  nom: string;
  statut: StatutEngagement;
}

/** Une tâche qui retient une condition de tâches (titre, priorité, échéance : de quoi l'ouvrir dans Todoist). */
export interface TacheBloquante {
  /** Identifiant Todoist (API v1) : l'URL web de la tâche s'en déduit. */
  id: string;
  titre: string;
  priorite: Priorite;
  echeance: DateLocale | null;
  /** Échéance avant le jour courant. */
  en_retard: boolean;
}

/** Les plus importantes (3 au plus, priorité puis échéance la plus ancienne) et combien en tout. */
export interface ListeTachesBloquantes {
  total: number;
  taches: TacheBloquante[];
}

/** Par type de condition du parcours : `prioritaires` (prioritaires_faites), `retard` (aucun_retard). */
export type TachesBloquantes = Partial<Record<'prioritaires' | 'retard', ListeTachesBloquantes>>;

/** GET /v1/statut */
/** Ouverture au prorata, par condition (dimanche : P1/P2 et retards). Instants report compris. */
export interface ProrataSoiree {
  taches: 'prioritaires' | 'retards';
  faites: number;
  total: number;
  /** Ouverture actuelle de cette condition : si rien de plus n'est fait. */
  ouverture: Instant;
  si_tout_fait: Instant;
  si_rien_fait: Instant;
  /** Tout fait avant l'heure normale : dès la dernière cochée, pas avant ce plancher ; null sans bonus. */
  bonus_des: Instant | null;
  /** Minutes de prix du report déjà comprises dans ces heures ; absent d'une API plus ancienne. */
  report_min?: number;
}

/** Ouverture de la soirée (02/12) : l'heure retenue (la plus tardive des conditions) et son détail. */
export interface SoireeStatut {
  ouverture: Instant;
  prorata: ProrataSoiree[];
}

export interface ReportsCoucherSemaine {
  debut: DateLocale;
  fin: DateLocale;
  nombre: number;
  alerte: boolean;
  /** `engagement` (13/12) : le coucher a reculé parce que cet engagement du lendemain a été retiré ou décalé. */
  /** `sans_coucher` (12/12) : le coucher a été levé pour la nuit ; `apres` est alors le lever. */
  reports: { nuit: DateLocale; le: Instant; avant: Instant; apres: Instant; raison: string | null; sans_coucher?: boolean; engagement?: string; geste?: 'retire' | 'decale' }[];
}

/**
 * Arrêts du client d'un appareil depuis lundi (12/12) : focusd coupé alors que le PC continuait
 * (`service`), ou sans trace d'arrêt propre (`inconnue`). Les extinctions du PC n'y sont pas.
 */
export interface ArretsSemaine {
  depuis: Instant;
  nombre: number;
  duree_min: number;
  arrets: { appareil: string; debut: Instant; fin: Instant; duree_min: number; cause: 'service' | 'inconnue' | 'systeme' }[];
}

export interface ReponseStatut {
  heure_serveur: Instant;
  config_version: string | null;
  journee: Journee;
  /** Appareil dont la web app montre le mode (absent d'une API plus ancienne : le premier). */
  appareil_principal?: string;
  appareils: StatutAppareil[];
  sessions: SessionOuverte[];
  /**
   * Cumul des sessions de la journée et plafond quotidien commun ; `par_app` : apps à plafond
   * propre (02/11 : Claude Code), comptées à part.
   */
  sessions_du_jour?: {
    cumul_min: number;
    plafond_min: number;
    par_app?: PlafondApp[];
    /** 12/12 : quota du jour de la recherche rapide et ce qui en reste ; absent si la configuration ne la prévoit pas. */
    recherche_rapide?: { quota_min: number; utilise_min: number; reste_s: number };
  };
  /** Dernières nuits, de la plus ancienne à la plus récente (optionnel : pas encore renvoyé par l'API réelle). */
  nuits?: NuitPassee[];
  /**
   * Nuits finies de la semaine que montre la carte Sommeil (même règle que le bloc « semaine » :
   * en cours dès qu'elle a une nuit mesurée, sinon la dernière close ; `semaineAffichee` du cœur),
   * de la nuit de dimanche à lundi à la plus récente ; vide s'il n'y a rien à montrer. Absent d'une
   * API plus ancienne.
   */
  nuits_semaine?: NuitPassee[];
  /** Dette de sommeil cumulée sur ces nuits (optionnel, idem). */
  dette_cumulee_min?: number;
  /** Dette de sommeil de la semaine en cours, lundi → dimanche (absente d'une API plus ancienne). */
  dette_semaine?: DetteSemaine;
  /** Bilans des 4 dernières semaines closes, la plus récente d'abord. */
  bilans_semaines?: BilanSemaine[];
  /** État de la synchro du sommeil mesuré ; null si jamais tentée. */
  sommeil_mesure?: { derniere_synchro: Instant | null; erreur: string | null } | null;
  /** Objectif de sommeil de la config (`sommeil.cible`), en minutes. */
  objectif_sommeil_min?: number;
  /** Levers prévus et mesurés des 7 derniers jours (absent d'une API plus ancienne). */
  levers?: RegulariteLevers;
  /** Couchers prévus et endormissements mesurés des 7 dernières nuits (absent d'une API plus ancienne). */
  couchers?: RegulariteCouchers;
  /** Minutes de sieste sur la période (journées des 7 nuits et journée en cours). */
  siestes_total_min?: number;
  /** Siestes de la journée en cours (après la dernière nuit). */
  siestes_du_jour?: Sieste[];
  siestes_du_jour_min?: number;
  /** Sieste du jour finie moins de 4 h avant le coucher appliqué ; null sinon. */
  sieste_tardive?: { fin: Instant; coucher: Instant } | null;
  /** Absents d'une API plus ancienne : l'interface n'invente alors rien (actions désactivées). */
  phase?: Phase;
  actions?: ActionsStatut;
  /** Couchers repoussés de la semaine (02/12) ; `alerte` au-delà de 2, pour le bilan. */
  reports_coucher_semaine?: ReportsCoucherSemaine;
  /** Arrêts du client depuis lundi, hors extinctions du PC (12/12) ; absent d'une API plus ancienne. */
  arrets_semaine?: ArretsSemaine;
  soiree?: SoireeStatut;
  /** Engagements du jour courant (02/12) : retirer ou décaler avant leur heure. */
  engagements_du_jour?: EngagementDemain[];
  engagements_demain?: EngagementDemain[];
  /** Date civile du jour (fuseau de la journée). */
  aujourdhui?: DateLocale;
  /** 7 derniers jours, aujourd'hui et le reste de la semaine (lun → dim). */
  engagements_verifies?: EngagementVerifie[];
  /** Sautés (déclarés ou non) du lundi à aujourd'hui. */
  sautes_semaine?: number;
  /** État de la synchro des séances (Hevy) ; null si jamais tentée. */
  seances_mesurees?: { derniere_synchro: Instant | null; erreur: string | null } | null;
  /** État de la synchro du bloc « Dormir » dans Google Agenda ; null si jamais tentée (ou non configurée). */
  agenda?: { derniere_synchro: Instant | null; erreur: string | null } | null;
  /** Étiquettes Todoist manquantes (absent d'une API plus ancienne). */
  todoist?: EtatTodoist;
  /** Tâches qui retiennent les conditions de tâches (absent d'une API plus ancienne). */
  taches_bloquantes?: TachesBloquantes;
}

export interface TacheSession {
  id: string;
  nom: string;
  priorite: Priorite;
  /** Création + 15 min : avant, l'API refuse d'ouvrir une session dessus. */
  eligible_le: Instant;
}

/** GET /v1/taches */
export interface ReponseTaches {
  taches: TacheSession[];
  /** Longueur de la raison que l'API exige pour ouvrir une session ; 0 : elle ne l'exige pas. */
  raison_min: number;
}

/** POST /v1/sessions */
export type CorpsOuvertureSession = {
  appareil: string;
  apps: string[];
  /** Pourquoi on a besoin de ces apps (12/12 : à la place des 10 s d'attente). */
  raison?: string;
} & (
  | { tache_id: string; type?: undefined }
  /** 12/12 : recherche rapide, sans tâche, sur le quota du jour. */
  | { type: 'recherche_rapide'; tache_id?: undefined }
);

/** POST /v1/sessions/:id/reponse */
export interface CorpsReponseQuestion {
  question_id: string;
  reponse: 'continue' | 'arrete';
}

/**
 * État d'un engagement un jour donné (GET /v1/engagements). Avec preuve mesurée : les statuts
 * vérifiés. Sans preuve (ex. cours) : `prevu` à venir, `passe` ensuite, `retire` s'il a été retiré.
 */
export type EtatEngagement = StatutEngagement | 'prevu' | 'passe' | 'retire';

export interface EngagementAuCalendrier {
  id: string;
  nom: string;
  heure: Instant | null;
  obligatoire: boolean;
  origine: 'routine' | 'exception';
  verifiable: boolean;
  etat: EtatEngagement;
  /** Arrivé ce jour-là par un déplacement : son jour d'origine. */
  deplace_de: DateLocale | null;
  /** Retiré ce jour-là : la raison donnée au retrait ; null sans raison (absent d'une API plus ancienne). */
  raison_retrait?: string | null;
  /** Engagement répété créé depuis l'interface : sa règle. Lui seul s'arrête depuis la page. */
  repete: RepetitionAffichee | null;
  /** Sa preuve ; null s'il n'est pas suivi. */
  suivi: Suivi | null;
  /** Icône choisie pour cet engagement (nom Lucide en minuscules et tirets) ; null : aucune. */
  icone: string | null;
}

/** Dû chaque semaine ces jours-là, depuis `depuis`, jusqu'à `jusqu` inclus (null : sans fin). */
export interface RepetitionAffichee {
  depuis: DateLocale;
  jours: JourSemaine[];
  jusqu: DateLocale | null;
}

/** Ce qui prouve qu'un engagement est fait : une tâche Todoist cochée qui porte l'étiquette (`coche`), ou la mesure d'un connecteur (`seance` : Hevy). */
export interface Suivi {
  mesure: TypeMesure;
  etiquette: string | null;
}

export interface EngagementAuCatalogue {
  id: string;
  nom: string;
  verifiable: boolean;
  /** Heure habituelle (« HH:MM ») et préparation, si la configuration en donne. */
  heure: string | null;
  preparation_min: number | null;
  /** Jours de la semaine où la routine en vigueur le prévoit. */
  jours: JourSemaine[];
  suivi: Suivi | null;
  icone: string | null;
}

export interface JourDEngagements {
  date: DateLocale;
  /** Faux pour un jour passé : on ne le modifie plus. */
  modifiable: boolean;
  engagements: EngagementAuCalendrier[];
}

/**
 * GET /v1/engagements?mois=AAAA-MM. `jours` couvre des semaines entières : du lundi qui précède
 * le 1er au dimanche qui suit le dernier jour du mois.
 */
export interface ReponseEngagements {
  mois: string;
  aujourdhui: DateLocale;
  jours: JourDEngagements[];
  /** Les engagements de la configuration : ce qu'on peut ajouter à un jour. */
  catalogue: EngagementAuCatalogue[];
}

/** POST /v1/exceptions/prix et POST /v1/exceptions (envoyé à plat : voir fil.ts). */
export interface CorpsException {
  demande: DemandeException;
  friction?: FrictionFournie;
}

/**
 * Déplacer un engagement d'un jour à un autre (`type: 'deplace'`). L'API retire et ajoute en une
 * seule opération : tout est écrit, ou rien. `heure` absente : l'engagement arrive sans heure.
 */
export interface CorpsDeplacement {
  date: DateLocale;
  vers: DateLocale;
  engagement: string;
  heure?: string;
  friction?: FrictionFournie;
}

/** Prix d'un déplacement : la nuit d'avant le jour quitté, puis celle d'avant le jour d'arrivée. */
export interface PrixDeplacement {
  retrait: PrixException;
  ajout: PrixException;
}

/**
 * Changer l'heure d'un engagement répété pour ce jour et tous les suivants (`type: 'decale_suite'`).
 * L'API arrête la répétition ce jour-là et la reprend avec la nouvelle heure, en une seule
 * opération. `heure` absente : la suite est sans heure.
 */
export interface CorpsDecalageSuite {
  date: DateLocale;
  engagement: string;
  heure?: string;
  friction?: FrictionFournie;
}

/**
 * Ce dont l'interface a besoin. Les actions sur les sessions et l'enregistrement d'une exception
 * ne lisent pas le corps de la réponse : l'interface relit /v1/statut, ce qui la rend insensible
 * à la forme exacte de ces réponses.
 */
/** GET /v1/connecteurs : un état par connecteur, sans aucune valeur secrète. */
export interface EtatConnecteur {
  id: 'google_agenda' | 'todoist' | 'xiaomi' | 'hevy';
  /** « page » : connecté depuis la web app ; « serveur » : par secret Worker ; null : non configuré. */
  origine: 'page' | 'serveur' | null;
  connectable: boolean;
  connecte_le: Instant | null;
  derniere_synchro: Instant | null;
  erreur: string | null;
}

export interface ReponseConnecteurs {
  connecteurs: EtatConnecteur[];
}

/**
 * Un groupe d'apps de l'utilisateur (12/12 : « créer des groupes moi même […] Et faire des
 * préselections ») : un raccourci pour cocher ses apps à l'ouverture d'une session.
 */
export interface GroupeApps {
  id: string;
  nom: string;
  apps: string[];
  /** Coché d'office quand la fenêtre d'ouverture de session s'ouvre. */
  preselection: boolean;
}

/** Un groupe à enregistrer : sans identifiant s'il est nouveau. */
export type GroupeAppsSaisi = Omit<GroupeApps, 'id'> & { id?: string };

/** GET et PUT /v1/sessions/groupes : les groupes, et toutes les apps de la configuration. */
export interface ReponseGroupes {
  groupes: GroupeApps[];
  catalogue: { id: string; nom: string }[];
}

/** Une session de l'historique (12/12), ouverte ou finie. */
export interface SessionPassee {
  id: string;
  type: string;
  tache: { id: string; nom: string } | null;
  appareil: string;
  apps: { id: string; nom: string }[];
  ouverte_le: Instant;
  fermee_le: Instant | null;
  /** Comment elle a fini ; null tant qu'elle est ouverte. */
  motif_fin: 'fermee' | 'arretee' | 'sans_reponse' | 'tache_terminee' | 'mode_interdit' | 'plafond_atteint' | null;
  /** Pourquoi elle a été ouverte, en ses mots ; null si aucune raison n'a été donnée. */
  raison: string | null;
  duree_min: number;
}

/** GET /v1/sessions/historique : les sessions par jour, du plus récent au plus ancien. */
export interface ReponseHistorique {
  fuseau: string;
  depuis: DateLocale;
  jours: { date: DateLocale; total_min: number; sessions: SessionPassee[] }[];
}

export interface ApiFocus {
  statut(): Promise<ReponseStatut>;
  /** POST /v1/actualiser : synchro Todoist forcée côté serveur, cache effacé, statut frais. */
  actualiser(): Promise<ReponseStatut>;
  /**
   * POST /v1/synchroniser/:source : relit tout de suite une source de mesures (séances Hevy, sommeil
   * Xiaomi, bloc de l'agenda). `fait` faux si elle n'est pas configurée, vient d'être relue ou ne répond pas.
   */
  synchroniser(source: 'hevy' | 'xiaomi' | 'agenda'): Promise<{ source: string; fait: boolean; motif?: string }>;
  taches(): Promise<ReponseTaches>;
  /** Apps (id, nom) bloquées par le mode en vigueur : celles qu'une session peut débloquer. */
  appsBloquees(appareil: StatutAppareil): Promise<AppBloquee[]>;
  ouvrirSession(corps: CorpsOuvertureSession): Promise<void>;
  ajouterApp(sessionId: string, app: string): Promise<void>;
  repondre(sessionId: string, corps: CorpsReponseQuestion): Promise<void>;
  fermerSession(sessionId: string): Promise<void>;
  prixException(corps: CorpsException): Promise<PrixException>;
  enregistrerException(corps: CorpsException): Promise<void>;
  prixDeplacement(corps: CorpsDeplacement): Promise<PrixDeplacement>;
  deplacer(corps: CorpsDeplacement): Promise<void>;
  /** Le prix net sur la nuit qui précède le jour : de l'heure d'avant à la nouvelle. */
  prixDecalageSuite(corps: CorpsDecalageSuite): Promise<PrixException>;
  decalerSuite(corps: CorpsDecalageSuite): Promise<void>;
  /** Mois « AAAA-MM » (défaut : le mois en cours). */
  engagements(mois?: string): Promise<ReponseEngagements>;
  /** L'icône d'un engagement (réglage d'affichage, sans effet sur les règles) ; null : aucune. */
  choisirIcone(engagement: string, icone: string | null): Promise<void>;
  /** Historique des sessions des `jours` derniers jours (7 par défaut). */
  historiqueSessions(jours?: number): Promise<ReponseHistorique>;
  /** Usage de Claude Code d'une semaine ; sans `debut` : la semaine en cours. */
  usageClaudeCode(debut?: DateLocale): Promise<UsageClaudeCode>;
  /** Une semaine close du sommeil et de la régularité ; `debut` : son lundi. */
  semaineSommeil(debut: DateLocale): Promise<SemaineDeSommeil>;
  /** Étiquettes du compte Todoist, par ordre alphabétique ; `connecte` faux sans jeton Todoist. */
  etiquettesTodoist(): Promise<{ connecte: boolean; etiquettes: string[] }>;
  groupesApps(): Promise<ReponseGroupes>;
  /** Remplace toute la liste des groupes, dans l'ordre donné. */
  enregistrerGroupesApps(groupes: GroupeAppsSaisi[]): Promise<ReponseGroupes>;
  connecteurs(): Promise<ReponseConnecteurs>;
  /** URL d'autorisation Google, où envoyer le navigateur. */
  connecterGoogle(): Promise<{ url: string }>;
  deconnecterGoogle(): Promise<{ revoque: boolean }>;
}
