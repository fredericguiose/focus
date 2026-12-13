// Page Engagements : un geste (glisser-déposer ou clic) devient une demande à l'API : une exception
// (retirer, ajouter, créer, changer l'heure) ou un déplacement, que l'API écrit en une seule opération.
import { ajouterJours, JOURS_SEMAINE, jourSemaine } from '../../../core/src/temps';
import type { DateLocale, HeureLocale, JourSemaine } from '../../../core/src/types';
import type { CorpsDecalageSuite, CorpsDeplacement, DemandeException, EngagementAuCalendrier, EngagementAuCatalogue, JourDEngagements } from '@/api/contrat';
import { PREPARATION_DEFAUT } from '@/lib/engagement';
import { formaterDate, heureLocale } from '@/lib/temps';

export type Geste =
  | { type: 'retirer'; date: DateLocale; engagement: EngagementAuCalendrier }
  | { type: 'deplacer'; de: DateLocale; vers: DateLocale; engagement: EngagementAuCalendrier }
  /** Un engagement de la configuration, un jour où il n'est pas prévu. */
  | { type: 'ajouter'; date: DateLocale; modele: EngagementAuCatalogue }
  /** Un engagement nouveau : un jour seulement, ou chaque semaine. Tout le reste est saisi. */
  | { type: 'creer'; date: DateLocale }
  | { type: 'changer_heure'; date: DateLocale; engagement: EngagementAuCalendrier }
  /** Un engagement répété créé ici n'est plus dû à partir de ce jour ; les jours d'avant gardent leur histoire. */
  | { type: 'arreter'; date: DateLocale; engagement: EngagementAuCalendrier };

/**
 * Comment un engagement créé ici est suivi : pas du tout, ou par une tâche Todoist cochée. La séance
 * Hevy ne se choisit plus ici (13/12 : « garde le que dans focus YAML ») : seule la salle s'en sert.
 */
export type ChoixDeSuivi = 'aucun' | 'coche';

/** Ce que la fenêtre fait saisir. Hors création, seule l'heure sert. */
export interface Saisie {
  heure: string;
  /** Le jour, ou le premier jour d'une répétition. */
  date: DateLocale;
  libelle: string;
  /** Minutes entre le réveil et l'heure ; 0 : pas de préparation. Sans heure, elle ne sert pas. */
  preparationMin: number;
  /** Facultatif : y renoncer ensuite ne demandera pas de raison. */
  facultatif: boolean;
  /** Jours de la semaine où il revient ; vide : ce jour-là seulement. */
  jours: JourSemaine[];
  /** Dernier jour d'une répétition ; vide : sans fin. */
  jusqu: string;
  suivi: ChoixDeSuivi;
  /** Étiquette Todoist de la tâche à cocher (suivi « coche »). */
  etiquette: string;
  /** Icône choisie (nom Lucide) ; null : aucune. */
  icone: string | null;
  /** Changer l'heure d'un engagement répété : ce jour-là seulement, ou ce jour et tous les suivants. */
  portee: 'jour' | 'suite';
}

/** Longueur maximale d'un nom d'engagement (celle que l'API accepte). */
export const LIBELLE_MAX = 100;

const HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const estHeure = (v: string): v is HeureLocale => HEURE.test(v);

/** Heure proposée à l'ouverture de la fenêtre : celle de l'engagement, sinon celle de la configuration, sinon aucune. */
export function heureInitiale(geste: Geste, catalogue: EngagementAuCatalogue[], fuseau: string): string {
  if (geste.type === 'creer') return '';
  if (geste.type === 'ajouter') return geste.modele.heure ?? '';
  const e = geste.engagement;
  if (e.heure) return heureLocale(Date.parse(e.heure), fuseau);
  return catalogue.find((c) => c.id === e.id)?.heure ?? '';
}

/** Ce que la fenêtre propose à l'ouverture. */
export function saisieInitiale(geste: Geste, catalogue: EngagementAuCatalogue[], fuseau: string): Saisie {
  return {
    heure: heureInitiale(geste, catalogue, fuseau),
    date: geste.type === 'deplacer' ? geste.vers : geste.date,
    libelle: '',
    preparationMin: PREPARATION_DEFAUT,
    facultatif: false,
    jours: [],
    jusqu: '',
    suivi: 'aucun',
    etiquette: '',
    icone: null,
    portee: 'jour',
  };
}

/** Le geste demande-t-il une heure ? Retirer ou arrêter : non. */
export const avecHeure = (geste: Geste) => geste.type !== 'retirer' && geste.type !== 'arreter';

/**
 * L'heure peut-elle rester vide ? Oui pour tout engagement ajouté, créé ou déplacé : sans heure, il
 * ne fixe pas le réveil, il est dû dans la journée. Non quand on change l'heure : c'est l'objet du geste.
 */
export const heureFacultative = (geste: Geste) => geste.type === 'ajouter' || geste.type === 'deplacer' || geste.type === 'creer';

/** Un engagement répété créé ici peut changer d'heure pour toute la suite, pas seulement ce jour-là. */
export const choixDeLaPortee = (geste: Geste) => geste.type === 'changer_heure' && geste.engagement.repete !== null;

/** Le nom désigne-t-il un engagement de la configuration ? (Sa preuve est alors celle de la configuration.) */
export function engagementConnu(libelle: string, catalogue: EngagementAuCatalogue[]): EngagementAuCatalogue | undefined {
  const nom = libelle.trim().toLowerCase();
  return catalogue.find((c) => c.id === nom || c.nom.toLowerCase() === nom);
}

/** Pourquoi la création n'est pas encore envoyable ; null : tout est là. Sert à le dire sous le formulaire. */
export function manqueALaCreation(saisie: Saisie): string | null {
  const nom = saisie.libelle.trim();
  if (!nom) return 'Donnez-lui un nom.';
  if (nom.length > LIBELLE_MAX) return `Le nom fait ${LIBELLE_MAX} caractères au plus.`;
  if (!saisie.date) return 'Choisissez le jour.';
  if (saisie.heure !== '' && !estHeure(saisie.heure)) return 'L’heure s’écrit HH:MM.';
  if (saisie.suivi === 'coche' && !saisie.etiquette.trim()) return 'Indiquez l’étiquette Todoist de la tâche à cocher.';
  if (saisie.jours.length > 0 && saisie.jusqu && saisie.jusqu < saisie.date) return 'La répétition finit avant de commencer.';
  return null;
}

/** Ce que le geste demande à l'API. */
export type Action =
  | { type: 'exception'; demande: DemandeException }
  | { type: 'deplacement'; corps: Omit<CorpsDeplacement, 'friction'> }
  | { type: 'suite'; corps: Omit<CorpsDecalageSuite, 'friction'> };

/** La demande à envoyer ; null tant que la saisie est incomplète (heure mal écrite, heure ou nom manquant quand ils sont exigés). */
export function actionDuGeste(geste: Geste, saisie: Saisie, catalogue: EngagementAuCatalogue[]): Action | null {
  const { heure } = saisie;
  if (heure !== '' && !estHeure(heure)) return null;
  switch (geste.type) {
    case 'retirer':
      return { type: 'exception', demande: { type: 'retire', date: geste.date, engagement: geste.engagement.id } };
    case 'changer_heure':
      // Pour la suite : la répétition reprend ce jour-là avec la nouvelle heure ; vide, elle est sans heure.
      if (choixDeLaPortee(geste) && saisie.portee === 'suite') {
        return { type: 'suite', corps: { date: geste.date, engagement: geste.engagement.id, ...(estHeure(heure) ? { heure } : {}) } };
      }
      return estHeure(heure) ? { type: 'exception', demande: { type: 'decale', date: geste.date, engagement: geste.engagement.id, heure } } : null;
    case 'ajouter': {
      const preparation = catalogue.find((c) => c.id === geste.modele.id)?.preparation_min;
      const avecHeure = estHeure(heure) ? { heure, ...(preparation != null ? { preparationMin: preparation } : {}) } : {};
      return { type: 'exception', demande: { type: 'ajoute', date: geste.date, libelle: geste.modele.id, ...avecHeure } };
    }
    case 'creer': {
      if (manqueALaCreation(saisie) !== null) return null;
      // Le nom d'un engagement de la configuration désigne cet engagement-là (même suivi, même preuve).
      const connu = engagementConnu(saisie.libelle, catalogue);
      const etiquette = saisie.etiquette.trim();
      const jours = JOURS_SEMAINE.filter((j) => saisie.jours.includes(j));
      return {
        type: 'exception',
        demande: {
          type: 'ajoute',
          date: saisie.date,
          libelle: connu?.id ?? saisie.libelle.trim(),
          ...(estHeure(heure) ? { heure, preparationMin: saisie.preparationMin } : {}),
          ...(saisie.facultatif ? { obligatoire: false } : {}),
          ...(jours.length > 0 ? { repete: { jours, ...(saisie.jusqu ? { jusqu: saisie.jusqu } : {}) } } : {}),
          ...(connu || saisie.suivi === 'aucun' ? {} : { verification: { mesure: 'coche' as const, etiquette } }),
        },
      };
    }
    case 'arreter':
      return { type: 'exception', demande: { type: 'arrete', date: geste.date, engagement: geste.engagement.id } };
    case 'deplacer':
      return { type: 'deplacement', corps: { date: geste.de, vers: geste.vers, engagement: geste.engagement.id, ...(estHeure(heure) ? { heure } : {}) } };
  }
}

export function titreDuGeste(geste: Geste): string {
  switch (geste.type) {
    case 'retirer':
      return `Retirer ${geste.engagement.nom}`;
    case 'changer_heure':
      return `Changer l’heure de ${geste.engagement.nom}`;
    case 'ajouter':
      return `Ajouter ${geste.modele.nom}`;
    case 'creer':
      return 'Nouvel engagement';
    case 'deplacer':
      return `Déplacer ${geste.engagement.nom}`;
    case 'arreter':
      return `Arrêter ${geste.engagement.nom}`;
  }
}

/** Le bouton qui confirme dit ce qu'il fait. */
export function verbeDuGeste(geste: Geste): string {
  switch (geste.type) {
    case 'retirer':
      return 'Retirer';
    case 'changer_heure':
      return 'Changer l’heure';
    case 'ajouter':
    case 'creer':
      return 'Ajouter';
    case 'deplacer':
      return 'Déplacer';
    case 'arreter':
      return 'Arrêter';
  }
}

/** Ce que dit la confirmation une fois le geste enregistré. */
export function confirmationDuGeste(geste: Geste, saisie: Saisie): string {
  switch (geste.type) {
    case 'creer':
      return `${saisie.libelle.trim()} ajouté`;
    case 'retirer':
      return `${geste.engagement.nom} retiré`;
    case 'changer_heure':
      return `Heure de ${geste.engagement.nom} changée`;
    case 'ajouter':
      return `${geste.modele.nom} ajouté`;
    case 'deplacer':
      return `${geste.engagement.nom} déplacé`;
    case 'arreter':
      return `${geste.engagement.nom} arrêté`;
  }
}

const capitale = (texte: string) => texte.charAt(0).toUpperCase() + texte.slice(1);

/** Le ou les jours du geste : « Lundi 14 décembre → dimanche 20 décembre ». */
export function joursDuGeste(geste: Geste): string {
  if (geste.type === 'deplacer') return capitale(`${formaterDate(geste.de)} → ${formaterDate(geste.vers)}`);
  if (geste.type === 'arreter') return `À partir du ${formaterDate(geste.date)}. Les jours d’avant gardent leur histoire.`;
  // Créer : le jour se choisit dans la fenêtre ; la phrase dit ce qu'on peut y faire.
  if (geste.type === 'creer') return 'Un jour seulement, ou chaque semaine.';
  return capitale(formaterDate(geste.date));
}

/** Premier jour dû d'une répétition : le premier jour de la règle à partir de `date` (la même règle que l'API). */
export function premierJourDu(date: DateLocale, jours: JourSemaine[]): DateLocale {
  for (let i = 0; i < 7; i++) {
    const jour = ajouterJours(date, i);
    if (jours.includes(jourSemaine(jour))) return jour;
  }
  return date;
}

/** Ce qui vient d'être créé, pour la confirmation : « Chaque mardi et jeudi, à partir du mardi 15 décembre ». */
export function resumeDeLaCreation(saisie: Saisie): string {
  if (saisie.jours.length === 0) return capitale(formaterDate(saisie.date));
  return `${resumeDesJours(saisie.jours)}, à partir du ${formaterDate(premierJourDu(saisie.date, saisie.jours))}`;
}

const NOMS_DES_JOURS: Record<JourSemaine, string> = { lun: 'lundi', mar: 'mardi', mer: 'mercredi', jeu: 'jeudi', ven: 'vendredi', sam: 'samedi', dim: 'dimanche' };
const SEMAINE: JourSemaine[] = ['lun', 'mar', 'mer', 'jeu', 'ven'];

/** « Chaque lundi et jeudi », « Du lundi au vendredi », « Tous les jours ». */
export function resumeDesJours(jours: JourSemaine[]): string {
  const tries = JOURS_SEMAINE.filter((j) => jours.includes(j));
  if (tries.length === 7) return 'Tous les jours';
  if (tries.length === 5 && SEMAINE.every((j) => tries.includes(j))) return 'Du lundi au vendredi';
  const noms = tries.map((j) => NOMS_DES_JOURS[j]);
  return `Chaque ${noms.length > 1 ? `${noms.slice(0, -1).join(', ')} et ${noms.at(-1)}` : noms[0]}`;
}

/** Ce qui prouve qu'il est fait, en une ligne. */
export function resumeDuSuivi(suivi: { mesure: string; etiquette: string | null }): string {
  if (suivi.mesure === 'coche') return `Fait quand une tâche Todoist « ${suivi.etiquette ?? ''} » est cochée`;
  if (suivi.mesure === 'seance') return 'Fait quand une séance Hevy est enregistrée';
  return 'Suivi par une mesure';
}

/** Un engagement encore à faire, un jour qui n'est pas passé : lui seul se déplace, se retire ou change d'heure. */
export function modifiable(e: EngagementAuCalendrier, jour: JourDEngagements): boolean {
  return jour.modifiable && (e.etat === 'a_faire' || e.etat === 'prevu');
}

/** Engagements présents ce jour-là (un engagement retiré ne compte pas : on peut le remettre). */
export function presents(jour: JourDEngagements): string[] {
  return jour.engagements.filter((e) => e.etat !== 'retire' && e.etat !== 'saute_declare').map((e) => e.id);
}

/** Ce qu'on peut ajouter ce jour-là depuis la configuration : le catalogue, moins ce qui y est déjà. */
export function ajoutables(jour: JourDEngagements, catalogue: EngagementAuCatalogue[]): EngagementAuCatalogue[] {
  if (!jour.modifiable) return [];
  const ids = presents(jour);
  return catalogue.filter((c) => !ids.includes(c.id));
}

/** Ce que donne un lâcher sur un jour : rien si c'est le jour d'origine, un jour passé, ou un jour qui a déjà cet engagement. */
export function gesteAuLacher(source: { date: DateLocale; engagement: EngagementAuCalendrier }, cible: JourDEngagements): Geste | null {
  if (!cible.modifiable || source.date === cible.date || presents(cible).includes(source.engagement.id)) return null;
  return { type: 'deplacer', de: source.date, vers: cible.date, engagement: source.engagement };
}
