// Page Engagements : le mois affiché (titre, navigation) et son bilan par engagement.
import type { DateLocale } from '../../../core/src/types';
import type { EngagementAuCalendrier, ReponseEngagements } from '@/api/contrat';

/** Mois « AAAA-MM » décalé de `n` mois. */
export function decalerMois(mois: string, n: number): string {
  const [annee, numero] = mois.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(annee, numero - 1 + n, 1)).toISOString().slice(0, 7);
}

const TITRE = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', month: 'long', year: 'numeric' });

const NOM = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', month: 'long' });

/** « décembre ». */
export const nomDuMois = (mois: string) => NOM.format(new Date(`${mois}-01T00:00:00Z`));

/** « Décembre 2026 ». */
export function titreMois(mois: string): string {
  const t = TITRE.format(new Date(`${mois}-01T00:00:00Z`));
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Du plus tôt au plus tard ; les engagements sans heure ensuite, dans l'ordre reçu. */
export function trierParHeure(engagements: EngagementAuCalendrier[]): EngagementAuCalendrier[] {
  return engagements
    .map((e, rang) => ({ e, rang }))
    .sort((a, b) => {
      if (a.e.heure && b.e.heure) return a.e.heure.localeCompare(b.e.heure) || a.rang - b.rang;
      if (a.e.heure || b.e.heure) return a.e.heure ? -1 : 1;
      return a.rang - b.rang;
    })
    .map(({ e }) => e);
}

export interface BilanEngagement {
  id: string;
  nom: string;
  /** Jours du mois, jusqu'à aujourd'hui, où il a été fait. */
  tenus: number;
  /** Jours du mois, jusqu'à aujourd'hui, où il était dû : fait, sauté ou retiré. */
  attendus: number;
}

/**
 * Par engagement vérifiable, dans l'ordre du catalogue : tenus / attendus sur les jours du mois
 * déjà jugés. Un engagement d'aujourd'hui pas encore fait n'est pas compté : la journée n'est pas finie.
 */
export function bilanDuMois(r: ReponseEngagements): BilanEngagement[] {
  const bilans = new Map<string, BilanEngagement>();
  for (const c of r.catalogue) if (c.verifiable) bilans.set(c.id, { id: c.id, nom: c.nom, tenus: 0, attendus: 0 });
  for (const jour of r.jours) {
    if (!dansLeMois(jour.date, r.mois) || jour.date > r.aujourdhui) continue;
    for (const e of jour.engagements) {
      const b = bilans.get(e.id);
      if (!b) continue;
      if (e.etat === 'fait') b.tenus++;
      if (e.etat === 'fait' || e.etat === 'saute_non_declare' || e.etat === 'saute_declare') b.attendus++;
    }
  }
  return [...bilans.values()].filter((b) => b.attendus > 0);
}

export const dansLeMois = (date: DateLocale, mois: string) => date.startsWith(mois);

/** Jour montré à l'ouverture sur téléphone : aujourd'hui s'il est dans le mois, sinon le 1er. */
export function jourInitial(r: ReponseEngagements): DateLocale {
  return dansLeMois(r.aujourdhui, r.mois) ? r.aujourdhui : `${r.mois}-01`;
}
