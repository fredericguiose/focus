import { CalendarCheck, Gauge, Layers, type LucideIcon, Moon, Settings } from 'lucide-react';

/** `court` : libellé de l'onglet du téléphone, quand le nom complet n'y tient pas. */
export const ECRANS = {
  statut: { libelle: 'Tableau de bord', court: 'Accueil', icone: Gauge },
  engagements: { libelle: 'Engagements', icone: CalendarCheck },
  sommeil: { libelle: 'Sommeil', icone: Moon },
  sessions: { libelle: 'Sessions', icone: Layers },
  // Page Réglages de la spécification (§5) ; l'ancre reste `#connecteurs` (retour de Google Agenda).
  connecteurs: { libelle: 'Réglages', icone: Settings },
} as const satisfies Record<string, { libelle: string; court?: string; icone: LucideIcon }>;

export type Ecran = keyof typeof ECRANS;
export const LISTE_ECRANS = Object.keys(ECRANS) as Ecran[];
export const estEcran = (valeur: string): valeur is Ecran => Object.hasOwn(ECRANS, valeur);
