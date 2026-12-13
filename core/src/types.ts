// Contrats du moteur (docs/conception.md). Le moteur est pur : aucune entrée/sortie, aucune
// horloge système ; l'instant et les faits sont des paramètres.

/** Instant UTC en ISO 8601, ex. "2026-11-03T09:30:00Z". */
export type Instant = string;
/** Date locale "YYYY-MM-DD" (dans le fuseau de la routine). */
export type DateLocale = string;
/** Heure locale "HH:MM". */
export type HeureLocale = string;
export type Priorite = 'p1' | 'p2' | 'p3' | 'p4';
export type JourSemaine = 'lun' | 'mar' | 'mer' | 'jeu' | 'ven' | 'sam' | 'dim';
export type TypeAppareil = 'pc_linux' | 'pc_windows' | 'iphone';

// ─── Configuration (après validation et normalisation) ───────────────────────

/** Durées normalisées en minutes. */
export interface ConfigSommeil {
  cibleMin: number;
  minimumMin: number;
  plancherNuitMin: number;
  /** Plancher du lever d'un jour sans engagement à heure. */
  leverPlancher: HeureLocale;
  /** Délai d'endormissement : coucher = lever − cible − endormissement (défaut 0). */
  endormissementMin: number;
  /** Écart maximal entre les levers de deux jours d'une même fenêtre de 7 jours (défaut 2 h). */
  ecartLeverMaxMin: number;
  /**
   * 12/12, facultatif : ce que la nuit permet une fois le verrou posé. Absent (toute config d'avant
   * le 12/12) : une nuit commencée ne se rouvre plus et rien ne descend sous le plancher.
   */
  nuit?: ConfigNuit;
}

/** Friction plus forte qu'une raison de 50 caractères : raison plus longue, phrase à recopier. */
export interface FrictionForte {
  raisonMin: number;
  /** Vrai : recopier la phrase qui dit ce que la décision coûte (heure, sommeil qui reste). */
  phrase: boolean;
}

export interface ConfigNuit {
  /** Reculer le coucher une fois le verrou posé, de `pasMaxMin` au plus à chaque fois. Absent : interdit. */
  apresVerrou?: FrictionForte & { pasMaxMin: number };
  /** Mode « sous le plancher » (dit « −6 h ») : plus de coucher imposé cette nuit. Absent : interdit. */
  sousPlancher?: FrictionForte;
  /**
   * Engagements du lendemain proposés au retrait avant de descendre sous le plancher, en plus des
   * facultatifs (« certains engagements sont obligatoires comme les cours » : ceux-là n'y sont pas).
   */
  retirables: string[];
}

/** Types de mesure que les sources (adaptateurs de l'API) rangent dans `mesures`. */
export const TYPES_DE_MESURE = ['sommeil', 'seance', 'coche'] as const;
export type TypeMesure = (typeof TYPES_DE_MESURE)[number];

export interface Engagement {
  /** Réveil donné directement, ou calculé = heure − préparation. Absent = sans heure. */
  reveil?: HeureLocale;
  heure?: HeureLocale;
  preparationMin?: number;
  /** Obligatoire : le retirer ou le repousser est un desserrage (raison exigée). Facultatif : libre. */
  obligatoire: boolean;
  /** Fait vérifié par une mesure de ce type le jour même ; absent = engagement non vérifié. */
  verification?: Verification;
}

export interface App {
  nom: string;
  domaines: string[];
  iphone?: string;
  /**
   * 12/12 : programmes de l'app sur PC (nom du processus, ou identifiant Flatpak comme
   * `com.spotify.Client`), fermés par l'effet `ferme_programmes` d'un mode.
   */
  programmes?: string[];
}

export interface Appareil {
  type: TypeAppareil;
  comptesDeTravail: string[];
}

export type Condition =
  | 'toujours'
  | 'planning_fait'
  | 'recap_fait'
  | 'prioritaires_faites'
  | 'aucun_retard'
  /** 12/12 : la nuit en cours est en mode « sous le plancher » (exception `sous_plancher`), depuis son entrée. */
  | 'sous_plancher'
  | { heure: { apres?: string; avant?: string; decalePar?: 'prix_du_report'; prorata?: Prorata } }
  /**
   * 13/12 : cet engagement est dû aujourd'hui (la routine ou une exception le prévoit). Faux quand il
   * a été retiré pour la journée, avec sa raison : c'est la sortie honnête d'un verrou, à la place
   * d'une tâche cochée sans l'avoir faite. YAML : `{ engagement_du: planning }`.
   */
  | { engagementDu: string }
  /**
   * 13/12 : cet engagement est fait aujourd'hui, selon sa preuve (`verification` : une séance, une
   * tâche cochée). Pour un mode qui s'ouvre une fois la séance faite. YAML : `{ engagement_fait: salle }`.
   */
  | { engagementFait: string }
  | { nombreDeTaches: { filtre: FiltreTaches; auPlus: number } }
  | { tous: Condition[] }
  | { unParmi: Condition[] }
  | { pas: Condition };

/**
 * Ouverture au prorata des tâches faites (02/12, CDC §17 « Soirée libre ») : la borne `apres` est
 * l'heure normale (toutes faites) ; `rienFait` l'heure si aucune n'est faite ; entre les deux,
 * linéaire. Aucune tâche comptée : heure normale. Toutes faites avant l'heure normale : ouverture
 * dès la dernière cochée, pas avant `plancherBonus` (absent : pas de bonus).
 */
export interface Prorata {
  /** `prioritaires` : P1/P2 du jour et en retard ; `retards` : la photo des retards du jour. */
  taches: 'prioritaires' | 'retards';
  rienFait: string;
  plancherBonus?: string;
}

export interface FiltreTaches {
  jour: 'aujourd_hui' | 'retard' | 'les_deux';
  priorites?: Priorite[];
  etiquettesIncluses?: string[];
  etiquettesExclues?: string[];
}

export interface Effets {
  /** 'tout' ou liste d'identifiants de groupes ou d'apps. */
  bloque?: 'tout' | string[];
  sauf?: string[];
  verrouillerSession?: boolean;
  fermerComptesHorsTravail?: boolean;
  /** 12/12 : écran du PC en noir et blanc tant que le mode dure. */
  noirEtBlanc?: boolean;
  /** 12/12 : apps (ou groupes) dont les programmes sont fermés sur PC tant que le mode dure. */
  fermeProgrammes?: string[];
}

export interface Mode {
  quand: Condition;
  effets: Effets;
  /** Absent = tous les appareils. */
  appareils?: string[];
  sessions: 'autorisees' | 'interdites';
  /** Valeurs par défaut des paramètres ($ouverture…). */
  parametres?: Record<string, string>;
}

/** Surcharge d'un engagement par une routine ou un jour ; `sansHeure` : `heure: libre`. */
export type SurchargeEngagement = Partial<Engagement> | { sansHeure: true; obligatoire?: boolean };

export interface JourRoutine {
  engagements?: string[];
  /** Surcharge de l'horaire d'un engagement de ce jour (02/12 : cours à 07:30 le mardi), après celle de la routine. */
  surcharges?: Record<string, SurchargeEngagement>;
  parametres?: Record<string, Record<string, string>>;
  conditionsEnPlus?: Record<string, Condition[]>;
  retirer?: string[];
}

export interface Routine {
  fuseau: string;
  modes: string[];
  reveilLibre?: HeureLocale;
  engagements?: Record<string, SurchargeEngagement>;
  parametres?: Record<string, Record<string, string>>;
  jours: Partial<Record<JourSemaine, JourRoutine>>;
}

export interface PlageCalendrier {
  routine: string;
  du: DateLocale;
  au: DateLocale;
}

export interface ConfigTodoist {
  etiquettePlanning: string;
  etiquetteRecap: string;
  recapToleranceJours: number;
  prioritaires: Priorite[];
  etiquettesExclues: string[];
}

export interface ConfigPrixReport {
  parReportMin: number;
  plafondMin: number;
  commentaireMin: number;
  deadline: { reportsMax: number; joursMinimum: number };
}

export interface Config {
  version: 1;
  utilisateur: string;
  sommeil: ConfigSommeil;
  reveilLibre: HeureLocale;
  engagements: Record<string, Engagement>;
  apps: Record<string, App>;
  groupes: Record<string, string[]>;
  appareils: Record<string, Appareil>;
  modes: Record<string, Mode>;
  routines: Record<string, Routine>;
  routineParDefaut: string;
  calendrier: PlageCalendrier[];
  todoist: ConfigTodoist;
  prixDuReport: ConfigPrixReport;
  sessions: {
    plafondQuotidienMin: number;
    /**
     * Plafond propre à certaines apps (02/11 : Claude Code, 3 h), séparé du plafond commun. Une
     * session qui contient une de ces apps compte sur son plafond à elle (absent dans une config
     * normalisée d'avant le 02/11).
     */
    plafondsAppsMin?: Record<string, number>;
    attentesS: number[];
    /**
     * 12/12 : nombre minimal de caractères de la raison exigée pour ouvrir une session (à la place
     * des 10 s d'attente). 0 ou absent (config normalisée d'avant le 12/12) : pas exigée.
     */
    raisonMin?: number;
    /**
     * 12/12 : recherche rapide sur PC, sans tâche : apps choisies comme pour une session, `quotaMin`
     * par jour décompté au temps réel (« j'ai fini » arrête le compteur). Absent : pas de recherche rapide.
     */
    rechercheRapide?: { quotaMin: number };
    delaiNouvelleTacheMin: number;
    expirationQuestionS: number;
    intervalleQuestionMin: { pc: number; iphone: number };
  };
  /**
   * Cadences de synchronisation, en minutes (absent dans une config normalisée d'avant le 01/11 ;
   * `googleAgendaMin` absent avant le 02/11).
   */
  synchro?: { todoistMin: number; xiaomiMin: number; hevyMin: number; googleAgendaMin?: number };
  /** Google Agenda : agenda où écrire les nuits (identifiant `…@group.calendar.google.com`) ; absent : agenda principal. */
  googleAgenda?: { agenda?: string };
}

export type ResultatValidation =
  | { ok: true; config: Config }
  | { ok: false; erreurs: string[] };

// ─── Faits venus de l'extérieur ──────────────────────────────────────────────

export interface Tache {
  id: string;
  contenu: string;
  priorite: Priorite;
  etiquettes: string[];
  echeance: DateLocale | null;
  deadline: DateLocale | null;
  terminee: boolean;
  termineeLe: Instant | null;
  /**
   * Occurrences cochées vues dans le journal Todoist (`item:completed`, 02/12). Une récurrente
   * cochée reste ouverte avec l'échéance suivante : c'est la seule trace qu'elle a été faite.
   */
  cocheeLe?: Instant[];
  creeeLe: Instant;
  assigneeAMoi: boolean;
}

export interface Report {
  tacheId: string;
  priorite: Priorite;
  le: Instant;
  de: DateLocale;
  vers: DateLocale;
  deadline: DateLocale | null;
  deadlinePoseeLe: Instant | null;
  reportsPrecedents: number;
  /** Un commentaire ≥ commentaire_min caractères dans les 3 jours avant le report. */
  documente: boolean;
}

export interface FaitsTodoist {
  recupereLe: Instant;
  taches: Tache[];
  reports: Report[];
  /** Photo des retards prise à 00:00 locale, par date. */
  photosRetards: Record<DateLocale, string[]>;
}

// ─── Exceptions et sessions ──────────────────────────────────────────────────

/**
 * Répétition d'un engagement ajouté (12/12) : il est dû chaque semaine ces jours-là, de la date de
 * l'ajout (son premier jour dû) à `jusqu` inclus, ou sans fin. Elle s'évalue à la lecture : rien
 * n'est recopié jour par jour.
 */
export interface Repetition {
  jours: JourSemaine[];
  jusqu?: DateLocale;
}

/** Ce qui prouve qu'un engagement est fait : une mesure de ce type le jour même (§3.8). */
export interface Verification {
  mesure: TypeMesure;
  /** Type `coche` : seule une tâche cochée qui porte cette étiquette compte. */
  etiquette?: string;
}

export type DemandeException =
  /**
   * `de` (12/12) : ajouté parce que déplacé depuis ce jour (écrit avec le retrait correspondant).
   * `repete` (12/12) : l'engagement revient chaque semaine. `verification` (12/12) : sa preuve, pour
   * un engagement créé hors de la configuration (ex. sans heure, fait quand une tâche est cochée).
   */
  | {
      type: 'ajoute';
      date: DateLocale;
      libelle: string;
      heure?: HeureLocale;
      preparationMin?: number;
      reveil?: HeureLocale;
      obligatoire?: boolean;
      de?: DateLocale;
      repete?: Repetition;
      verification?: Verification;
    }
  /**
   * `vers` (12/12) : retiré parce que déplacé à ce jour. Écrit par l'API avec l'ajout correspondant,
   * jamais seul : l'engagement n'est alors plus dû le jour d'origine (ce n'est pas un engagement sauté).
   */
  | { type: 'retire'; date: DateLocale; engagement: string; vers?: DateLocale }
  /** `preparationMin` ne sert que pour un engagement sans heure (défaut : celle de la config, sinon 30). */
  | { type: 'decale'; date: DateLocale; engagement: string; heure: HeureLocale; preparationMin?: number }
  /**
   * 12/12 : à partir de `date`, l'engagement répété `engagement` n'est plus dû. Les jours d'avant
   * gardent leur histoire. Ne touche ni à la routine ni à un ajout d'un seul jour.
   */
  | { type: 'arrete'; date: DateLocale; engagement: string }
  | { type: 'coucher'; nuit: DateLocale; heure: HeureLocale }
  | { type: 'avancer_coucher'; nuit: DateLocale; a: Instant }
  /**
   * 12/12 : mode « sous le plancher » (« −6 h ») : plus de coucher imposé la nuit `nuit`, de la
   * création de l'exception jusqu'à « Je vais dormir » (ou un coucher redonné), au plus tard au lever.
   */
  | { type: 'sous_plancher'; nuit: DateLocale };

export interface Exception {
  id: string;
  demande: DemandeException;
  creeeLe: Instant;
  raison?: string;
  /** Vrai pour une décision de nuit : coucher repoussé après l'ouverture de la soirée. */
  pendantNuit: boolean;
  /**
   * Décision de nuit : la nuit qu'elle a desserrée (la nuit en cours, qui n'est pas toujours celle
   * de l'exception : retirer un engagement de jeudi peut reculer le coucher de ce soir). Absente :
   * la nuit de l'exception.
   */
  nuitDecision?: DateLocale;
}

export interface FrictionFournie {
  raison?: string;
  /** 12/12 : la phrase recopiée (frictions `verrou` et `sous_plancher`). */
  phrase?: string;
}

/** 12/12 : un engagement du lendemain qu'on peut retirer pour dormir plus, au lieu de passer sous le plancher. */
export interface RetraitPropose {
  date: DateLocale;
  engagement: string;
  nom: string;
  /** Lever du lendemain une fois l'engagement retiré, et sommeil gagné. */
  leverApres: Instant;
  gainMin: number;
  /** Vrai : le retirer demande une raison (engagement obligatoire). */
  raisonExigee: boolean;
}

export interface PrixException {
  admissible: boolean;
  motifRefus?: string;
  /**
   * 'raison' : tout desserrage d'un engagement obligatoire ou du coucher (02/12 : plus de phrase).
   * 12/12 : 'verrou' (coucher reculé après le verrou) et 'sous_plancher' (entrée dans le mode) :
   * raison de `raisonMin` caractères et, si `phraseAttendue` est donnée, cette phrase recopiée.
   */
  friction: 'aucune' | 'raison' | 'verrou' | 'sous_plancher';
  /** Longueur de raison exigée (absent : les 50 caractères habituels). */
  raisonMin?: number;
  /** Phrase à recopier, comparée sans casse, accents ni ponctuation. */
  phraseAttendue?: string;
  /** 12/12 : après le verrou, heure la plus tardive qu'un seul report peut donner (maintenant + pas). */
  coucherAuPlusTard?: Instant;
  /** 12/12 : refusé pour cause de sommeil trop court, ou entrée sous le plancher : ce qu'on peut retirer demain. */
  retirables?: RetraitPropose[];
  /** 12/12 : refusé pour cause de sommeil trop court, alors que le mode sous le plancher peut être demandé. */
  sousPlancherPossible?: boolean;
  /** Vrai si seule la friction manque : tout le reste est admissible. */
  frictionManquante?: boolean;
  /**
   * Décision de nuit acceptée (coucher repoussé après l'ouverture) : la nuit qu'elle desserre, à
   * enregistrer avec l'exception (`pendantNuit: true`). 02/12 : autant que voulu, chacune journalisée.
   */
  nuitDecision?: DateLocale;
  /**
   * 02/12 : la nuit en cours a commencé et le changement reculerait son coucher. Le verrou ne se
   * rouvre pas : enregistrer aussi `avancer_coucher` (nuit, a) pour qu'elle garde ce coucher.
   */
  coucherFige?: { nuit: DateLocale; a: Instant };
  /**
   * 04/11 : le lever obtenu est plus tôt que celui que la demande vise (engagement décalé ou
   * retiré) : `voulu` = lever sans plafond, `cause` = la règle qui le rogne (régularité des
   * levers, `ecart_lever_max`, ou plafond `reveil_libre`). Absent si rien n'est rogné.
   */
  leverPlafonne?: { voulu: Instant; cause: 'regularite' | 'reveil_libre' };
  resserre: boolean;
  coucherAvant: Instant;
  coucherApres: Instant;
  leverAvant: Instant;
  leverApres: Instant;
  detteAvantMin: number;
  detteApresMin: number;
}

/** Un coucher repoussé (02/12) : chaque report compte en dette et se relit au bilan. */
export interface ReportDuCoucher {
  nuit: DateLocale;
  exception: string;
  le: Instant;
  /** Coucher appliqué juste avant et juste après l'exception. */
  avant: Instant;
  apres: Instant;
  raison: string | null;
  /** 13/12 : le coucher a reculé parce qu'un engagement du lendemain a été retiré ou décalé. */
  engagement?: string;
  geste?: 'retire' | 'decale';
  /** 12/12 : le coucher a été levé pour la nuit (mode sous le plancher) : `apres` est le lever. */
  sansCoucher?: true;
}

// ─── Contexte et résultats ───────────────────────────────────────────────────

export interface Contexte {
  config: Config;
  maintenant: Instant;
  faits: FaitsTodoist;
  exceptions: Exception[];
  /**
   * Levers mesurés (fin de la nuit principale, montre), rangés par date du lever. Un jour mesuré
   * a pour lever sa mesure ; elle borne aussi les levers prévus des jours suivants (§3.1).
   */
  leversMesures?: Record<DateLocale, Instant>;
  /**
   * 13/12 : preuves récentes des engagements (séances, coches), au moins depuis la veille. Lues par
   * la condition `engagement_fait` ; absentes, elle est fausse.
   */
  mesuresDuJour?: Mesure[];
}

/** Le sommeil d'une journée : ce que `journee` en dit, sans ouverture de soirée ni prix du report. */
export type SommeilDuJour = Pick<Journee, 'date' | 'fuseau' | 'lever' | 'coucherApplique' | 'detteNuitMin'>;

export interface Journee {
  date: DateLocale;
  routine: string;
  fuseau: string;
  engagements: string[];
  lever: Instant;
  leverSuivant: Instant;
  coucherPrevu: Instant;
  coucherApplique: Instant;
  ouverture: Instant;
  prixDuReportMin: number;
  detteNuitMin: number;
  decisionDeNuitPrise: boolean;
  /**
   * 12/12 : la nuit est en mode « sous le plancher » depuis cet instant (plus de coucher imposé :
   * `coucherApplique` vaut alors le lever suivant, et la dette une nuit entière). Absent sinon.
   */
  sousPlancherDepuis?: Instant;
}

/**
 * Ouverture de la soirée au prorata, détaillée pour l'affichage (02/12) : par condition `prorata`
 * du mode qui porte `$ouverture` (dimanche : P1/P2 et retards), où on en est et ce que donnerait
 * « rien de plus » ou « tout fait ». Instants déjà augmentés du prix du report et bornés au coucher.
 */
export interface DetailProrata {
  taches: Prorata['taches'];
  faites: number;
  total: number;
  /** Ouverture actuelle de cette condition (si rien de plus n'est fait). */
  ouverture: Instant;
  /** Ouverture si tout est fait (heure normale), hors bonus. */
  siToutFait: Instant;
  /** Ouverture si rien n'est fait. */
  siRienFait: Instant;
  /** Plancher du bonus (tout fait avant l'heure normale : dès la dernière cochée, pas avant) ; null sans bonus. */
  bonusDes: Instant | null;
  /** 13/12 : minutes de prix du report déjà comprises dans ces heures (0 si la condition ne le subit pas). */
  reportMin: number;
}

/** Engagement d'un jour, exceptions appliquées (un décalage garde l'origine `routine`). */
export interface EngagementPrevu {
  id: string;
  /** Libellé pour une exception `ajoute`, sinon l'identifiant avec une majuscule. */
  nom: string;
  reveil: Instant | null;
  heure: Instant | null;
  obligatoire: boolean;
  origine: 'routine' | 'exception';
  /** 12/12 : il revient chaque semaine depuis `depuis` (engagement répété créé hors de la configuration). */
  repete?: Repetition & { depuis: DateLocale };
  /** 12/12 : sa preuve, quand il la porte lui-même (engagement créé hors de la configuration). */
  verification?: Verification;
}

export interface ActionsPc {
  bloquer_domaines: string[];
  verrouiller_session: boolean;
  fermer_comptes_hors_travail: boolean;
  /** 12/12, présents seulement quand le mode les demande (un client plus ancien les ignore). */
  noir_et_blanc?: true;
  fermer_programmes?: string[];
}

export interface ActionsIphone {
  bloquer_apps: string[];
}

export interface EtatAppareil {
  journee: Journee;
  mode: string;
  sessions: 'autorisees' | 'interdites';
  actions: ActionsPc | ActionsIphone;
  /** Phrase lisible : pourquoi ce mode. */
  raison: string;
}

export interface Segment {
  debut: Instant;
  fin: Instant;
  mode: string;
  sessions: 'autorisees' | 'interdites';
  actions: ActionsPc | ActionsIphone;
}

export type TypeConditionExpliquee = 'toujours' | 'heure' | 'planning' | 'recap' | 'prioritaires' | 'retard' | 'taches' | 'sous_plancher' | 'engagement_du' | 'engagement_fait';

/** Une condition d'un mode, jugée à l'instant du contexte. Libellé lisible, sans identifiant. */
export interface ConditionExpliquee {
  type: TypeConditionExpliquee;
  libelle: string;
  vraie: boolean;
  /** Ce qui reste, ex. « 2 restantes » ; null si rien à signaler. */
  detail: string | null;
  /** Condition d'heure : l'instant où le fait (plage horaire) devient vrai (null sinon). */
  a: Instant | null;
  /** Le mode exige le contraire du fait (`pas`) : `vraie` reste l'état du fait. */
  niee: boolean;
}

/** Un mode de la routine du jour, dans l'ordre de priorité, et pourquoi il gagne ou non. */
export interface ModeExplique {
  mode: string;
  nom: string;
  /** Faux si `appareils` exclut l'appareil ou si `retirer` l'enlève ce jour. */
  applicable: boolean;
  actif: boolean;
  conditions: ConditionExpliquee[];
  /** `pas` : le mode s'applique tant que ses conditions (faits positifs, `niee`) ne sont pas vraies. */
  logique: 'tous' | 'un_parmi' | 'pas' | 'simple';
}

/** Comment on sort du mode actuel. */
export interface SortieMode {
  texte: string;
  /** Vrai seulement si la sortie ne dépend que de l'heure. */
  certaine: boolean;
  /** Le prochain changement certain (coucher, lever, ou heure d'un mode prioritaire). */
  auPlusTard: Instant;
}

// ─── Vérification des engagements ────────────────────────────────────────────

/** Une mesure venue d'une source (séance, sommeil…), réduite à ce que le moteur juge. */
export interface Mesure {
  type: TypeMesure;
  debut: Instant;
  fin: Instant | null;
  /** Type `coche` : étiquettes de la tâche cochée. */
  etiquettes?: string[];
}

/**
 * `connecteur_inactif` (12/12, Frédéric : « juste à regarder si les connecteurs sont toujours
 * actifs ») : le jour est passé sans mesure, mais la source n'a pas synchronisé depuis ; rien ne
 * permet de dire « sauté ».
 */
export type StatutEngagement = 'fait' | 'saute_declare' | 'saute_non_declare' | 'facultatif_non_fait' | 'a_faire' | 'connecteur_inactif';

/**
 * Ce qu'on sait de chaque source de mesures (12/12) : `depuis`, sa première mesure connue (null :
 * elle n'en a jamais donné) et `synchronisee`, sa dernière synchronisation réussie (null : jamais).
 * Sans cela, un jour d'avant le suivi ou un jour de panne se lisait « sauté ».
 */
export type SuiviDesMesures = Partial<
  Record<
    TypeMesure,
    {
      depuis: Instant | null;
      synchronisee: Instant | null;
      /**
       * 13/12, type `coche` : première coche connue de chaque étiquette. Une étiquette suivie plus
       * tôt qu'une autre ne fait pas juger l'autre sur des jours où rien ne la mesurait.
       */
      depuisParEtiquette?: Record<string, Instant>;
    }
  >
>;

export interface EngagementVerifie {
  date: DateLocale;
  engagement: string;
  nom: string;
  statut: StatutEngagement;
}

// ─── Journal des levers ──────────────────────────────────────────────────────

export interface LeverJournalise {
  /** Date du lever. */
  date: DateLocale;
  /** Fuseau de la routine de ce jour : celui dans lequel lire ses heures (voyage). */
  fuseau: string;
  /** Lever prévu : celui du plan de la veille au soir. */
  prevu: Instant;
  /** Vrai si le prévu a été figé la veille au soir ; faux s'il est recalculé. */
  prevuFige: boolean;
  mesure: Instant | null;
  /** Mesuré − prévu, en minutes (positif : levé plus tard que prévu) ; null sans mesure. */
  ecartMin: number | null;
  /** Mesure ignorée comme référence (et hors de l'amplitude) : décalage horaire (§3.1). */
  ignore?: 'decalage_horaire';
}

export interface JournalDesLevers {
  jours: LeverJournalise[];
  /** Lever mesuré le plus tôt et le plus tard de la période (heures locales, mesures ignorées exclues) ; null sous 2 mesures. */
  amplitude: { plusTot: Instant; plusTard: Instant; ecartMin: number; mesures: number } | null;
  /** sommeil.ecart_lever_max, en minutes. */
  limiteMin: number;
}

// ─── Journal des couchers ────────────────────────────────────────────────────

export interface CoucherJournalise {
  /** Date de la nuit (le soir). */
  nuit: DateLocale;
  /** Fuseau de la routine du soir de la nuit : celui dans lequel lire ses heures (voyage). */
  fuseau: string;
  /** Coucher prévu de la nuit : celui du plan au coucher (photo de la nuit). */
  prevu: Instant;
  /** Vrai si le prévu a été figé par la photo de la nuit ; faux s'il est recalculé. */
  prevuFige: boolean;
  /** Endormissement mesuré (montre, nuit principale), ou null. */
  mesure: Instant | null;
  /** Mesuré − prévu, en minutes (positif : endormi plus tard que prévu) ; null sans mesure. */
  ecartMin: number | null;
  /** Mesure ignorée (et hors de l'amplitude) : décalage horaire, même règle que les levers (§3.1). */
  ignore?: 'decalage_horaire';
}

/** Affiché seulement : ne contraint rien, le coucher prévu reste déduit du lever (§3.1). */
export interface JournalDesCouchers {
  nuits: CoucherJournalise[];
  /** Endormissement mesuré le plus tôt et le plus tard (minutes depuis midi, mesures ignorées exclues) ; null sous 2 mesures. */
  amplitude: { plusTot: Instant; plusTard: Instant; ecartMin: number; mesures: number } | null;
  /** sommeil.ecart_lever_max, en minutes : repère, pas une limite des couchers. */
  limiteMin: number;
}

// ─── Fonctions exposées par le moteur (core/src/index.ts) ─────────────────────

export interface Moteur {
  validerConfig(yaml: string): ResultatValidation;
  journee(contexte: Contexte, date: DateLocale): Journee;
  /** Lever, coucher appliqué et dette d'une journée, sans le reste : pour relire des nuits passées à moindre coût. */
  sommeilDuJour(contexte: Contexte, date: DateLocale): SommeilDuJour;
  journeeCourante(contexte: Contexte): Journee;
  engagementsPrevus(contexte: Contexte, date: DateLocale): EngagementPrevu[];
  etat(contexte: Contexte, appareil: string): EtatAppareil;
  planifier(contexte: Contexte, appareil: string, horizonH?: number): Segment[];
  /** Les modes du jour et leurs conditions jugées maintenant (§3.7). */
  expliquer(contexte: Contexte, appareil: string): ModeExplique[];
  sortie(contexte: Contexte, appareil: string): SortieMode;
  prixException(contexte: Contexte, demande: DemandeException, friction?: FrictionFournie): PrixException;
  /** Couchers repoussés (exceptions `coucher` qui reculent le coucher) des nuits de `du` à `au` incluses (02/12). */
  reportsDuCoucher(contexte: Contexte, du: DateLocale, au: DateLocale): ReportDuCoucher[];
  /** 12/12 : le verrou de cette nuit a déjà été posé une fois (un coucher a été reculé ou levé après lui). */
  verrouDejaPose(contexte: Contexte, nuit: DateLocale): boolean;
  /** Détail de l'ouverture au prorata de la journée (vide si la config n'a pas de prorata, 02/12). */
  detailOuverture(contexte: Contexte, journee: Journee): DetailProrata[];
  /** Engagements vérifiables prévus de `du` à `au` (dates incluses) et leur statut (§3.8). `suivi` : l'état des sources, pour ne pas juger ce qu'elles n'ont pas pu mesurer. */
  verifierEngagements(contexte: Contexte, mesures: Mesure[], du: DateLocale, au: DateLocale, suivi?: SuiviDesMesures): EngagementVerifie[];
  /** Levers prévus et mesurés des jours finissant à `jusqua`, et leur écart (§3.1). */
  journalDesLevers(contexte: Contexte, jusqua: DateLocale, prevusFiges?: Record<DateLocale, Instant>, nbJours?: number): JournalDesLevers;
  /** Couchers prévus et endormissements mesurés des nuits finissant avant `jusqua`, et leur écart (§3.1). Affichage seul. */
  journalDesCouchers(
    contexte: Contexte,
    jusqua: DateLocale,
    endormissements: Record<DateLocale, Instant>,
    prevusFiges?: Record<DateLocale, Instant>,
    nbNuits?: number,
  ): JournalDesCouchers;
  /** Secondes d'attente exigées pour le n-ième « continue » (n commence à 0). */
  attenteContinue(config: Config, n: number): number;
}
