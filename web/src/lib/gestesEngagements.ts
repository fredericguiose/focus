// Page Engagements : un geste (glisser-déposer ou clic) devient une demande à l'API : une exception
// (retirer, ajouter, changer l'heure) ou un déplacement, que l'API écrit en une seule opération.
import type { DateLocale, HeureLocale } from '../../../core/src/types';
import type { CorpsDeplacement, DemandeException, EngagementAuCalendrier, EngagementAuCatalogue, JourDEngagements } from '@/api/contrat';
import { formaterDate, heureLocale } from '@/lib/temps';

export type Geste =
  | { type: 'retirer'; date: DateLocale; engagement: EngagementAuCalendrier }
  | { type: 'deplacer'; de: DateLocale; vers: DateLocale; engagement: EngagementAuCalendrier }
  | { type: 'ajouter'; date: DateLocale; modele: EngagementAuCatalogue }
  | { type: 'changer_heure'; date: DateLocale; engagement: EngagementAuCalendrier };

const HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const estHeure = (v: string): v is HeureLocale => HEURE.test(v);

/** Heure proposée à l'ouverture de la fenêtre : celle de l'engagement, sinon celle de la configuration, sinon aucune. */
export function heureInitiale(geste: Geste, catalogue: EngagementAuCatalogue[], fuseau: string): string {
  if (geste.type === 'ajouter') return geste.modele.heure ?? '';
  const e = geste.engagement;
  if (e.heure) return heureLocale(Date.parse(e.heure), fuseau);
  return catalogue.find((c) => c.id === e.id)?.heure ?? '';
}

/** Le geste demande-t-il une heure ? Retirer : non. Changer l'heure : oui, obligatoire. */
export const avecHeure = (geste: Geste) => geste.type !== 'retirer';

/** Ce que le geste demande à l'API. */
export type Action = { type: 'exception'; demande: DemandeException } | { type: 'deplacement'; corps: Omit<CorpsDeplacement, 'friction'> };

/** La demande à envoyer ; null tant que la saisie est incomplète (heure mal écrite, ou manquante quand elle est exigée). */
export function actionDuGeste(geste: Geste, heure: string, catalogue: EngagementAuCatalogue[]): Action | null {
  if (heure !== '' && !estHeure(heure)) return null;
  switch (geste.type) {
    case 'retirer':
      return { type: 'exception', demande: { type: 'retire', date: geste.date, engagement: geste.engagement.id } };
    case 'changer_heure':
      return estHeure(heure) ? { type: 'exception', demande: { type: 'decale', date: geste.date, engagement: geste.engagement.id, heure } } : null;
    case 'ajouter': {
      const preparation = catalogue.find((c) => c.id === geste.modele.id)?.preparation_min;
      const avecHeure = estHeure(heure) ? { heure, ...(preparation != null ? { preparationMin: preparation } : {}) } : {};
      return { type: 'exception', demande: { type: 'ajoute', date: geste.date, libelle: geste.modele.id, ...avecHeure } };
    }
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
    case 'deplacer':
      return `Déplacer ${geste.engagement.nom}`;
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
      return 'Ajouter';
    case 'deplacer':
      return 'Déplacer';
  }
}

/** Ce que dit la confirmation une fois le geste enregistré. */
export function confirmationDuGeste(geste: Geste): string {
  switch (geste.type) {
    case 'retirer':
      return `${geste.engagement.nom} retiré`;
    case 'changer_heure':
      return `Heure de ${geste.engagement.nom} changée`;
    case 'ajouter':
      return `${geste.modele.nom} ajouté`;
    case 'deplacer':
      return `${geste.engagement.nom} déplacé`;
  }
}

const capitale = (texte: string) => texte.charAt(0).toUpperCase() + texte.slice(1);

/** Le ou les jours du geste : « Lundi 14 décembre → dimanche 20 décembre ». */
export function joursDuGeste(geste: Geste): string {
  return capitale(geste.type === 'deplacer' ? `${formaterDate(geste.de)} → ${formaterDate(geste.vers)}` : formaterDate(geste.date));
}

/** Un engagement encore à faire, un jour qui n'est pas passé : lui seul se déplace, se retire ou change d'heure. */
export function modifiable(e: EngagementAuCalendrier, jour: JourDEngagements): boolean {
  return jour.modifiable && (e.etat === 'a_faire' || e.etat === 'prevu');
}

/** Engagements présents ce jour-là (un engagement retiré ne compte pas : on peut le remettre). */
export function presents(jour: JourDEngagements): string[] {
  return jour.engagements.filter((e) => e.etat !== 'retire' && e.etat !== 'saute_declare').map((e) => e.id);
}

/** Ce qu'on peut ajouter ce jour-là : le catalogue, moins ce qui y est déjà. */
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
