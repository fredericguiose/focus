// La preuve d'un engagement (§3.8), à part : lue par la vérification des engagements et par la
// condition `engagement_fait`, sans dépendre ni de l'une ni de l'autre.
import { dateLocale, lireInstant } from './temps';
import type { DateLocale, Mesure, Verification } from './types';

/** La preuve est-elle là ce jour local : une mesure du type déclaré (et de l'étiquette, pour une coche) qui commence ce jour-là. */
export function prouve(verification: Verification, mesures: Mesure[], date: DateLocale, fuseau: string): boolean {
  const { mesure: type, etiquette } = verification;
  return mesures.some((m) => m.type === type && (etiquette === undefined || (m.etiquettes ?? []).includes(etiquette)) && dateLocale(lireInstant(m.debut), fuseau) === date);
}
