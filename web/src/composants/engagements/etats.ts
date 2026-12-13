import { Check, Circle, CircleDashed, Dot, type LucideIcon, Minus, Unplug, X } from 'lucide-react';

import type { EngagementAuCalendrier, EtatEngagement } from '@/api/contrat';

/** « à faire » d'un jour à venir se lit « à venir » : seul celui d'aujourd'hui presse. */
export type EtatAffiche = EtatEngagement | 'a_venir';

export function etatAffiche(e: EngagementAuCalendrier, date: string, aujourdhui: string): EtatAffiche {
  return e.etat === 'a_faire' && date > aujourdhui ? 'a_venir' : e.etat;
}

/** `texte` : couleur de l'état écrit en toutes lettres (fiche) ; `pastille` : fond et texte d'une pastille ; `point` : le point du mois compact (téléphone) ; `barre` : nom barré. */
export const ETATS: Record<EtatAffiche, { libelle: string; icone: LucideIcon; texte: string; pastille: string; point: string; barre?: true }> = {
  fait: { libelle: 'Fait', icone: Check, texte: 'text-succes', pastille: 'bg-succes/15 text-succes', point: 'bg-succes' },
  a_faire: { libelle: 'À faire aujourd’hui', icone: Circle, texte: 'text-avertissement', pastille: 'bg-avertissement/15 text-avertissement', point: 'bg-avertissement' },
  a_venir: { libelle: 'À venir', icone: Circle, texte: '', pastille: 'bg-secondary text-secondary-foreground', point: 'bg-muted-foreground/60' },
  prevu: { libelle: 'Prévu', icone: Circle, texte: '', pastille: 'bg-secondary text-secondary-foreground', point: 'bg-muted-foreground/60' },
  passe: { libelle: 'Non mesuré', icone: Dot, texte: 'text-muted-foreground', pastille: 'text-muted-foreground bg-muted/50', point: 'bg-muted-foreground/30' },
  retire: { libelle: 'Retiré', icone: Minus, texte: 'text-muted-foreground', pastille: 'text-muted-foreground', point: 'border-muted-foreground/50 border', barre: true },
  saute_declare: { libelle: 'Retiré à l’avance', icone: Minus, texte: 'text-muted-foreground', pastille: 'text-muted-foreground', point: 'border-muted-foreground/50 border', barre: true },
  saute_non_declare: { libelle: 'Sauté', icone: X, texte: 'text-destructive', pastille: 'bg-destructive/10 text-destructive dark:bg-destructive/20', point: 'bg-destructive' },
  // La source (Hevy, Todoist) n'a pas synchronisé depuis ce jour : ni fait, ni sauté.
  connecteur_inactif: { libelle: 'Connecteur inactif', icone: Unplug, texte: 'text-muted-foreground', pastille: 'text-muted-foreground border-avertissement/50 border border-dashed', point: 'border-avertissement/70 border border-dashed' },
  facultatif_non_fait: { libelle: 'Non fait (facultatif)', icone: CircleDashed, texte: 'text-muted-foreground', pastille: 'text-muted-foreground border border-dashed', point: 'border-muted-foreground/50 border border-dashed' },
};

/** Ce que la légende du calendrier explique : la couleur de chaque état. */
export const LEGENDE: EtatAffiche[] = ['fait', 'a_faire', 'a_venir', 'saute_non_declare', 'saute_declare'];
