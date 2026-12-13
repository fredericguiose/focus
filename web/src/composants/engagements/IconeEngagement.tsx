import type { LucideProps } from 'lucide-react';
import type { ReactNode } from 'react';

import { useIcones } from '@/lib/icones';

/**
 * L'icône choisie pour un engagement. `secours` : ce qui s'affiche s'il n'en a pas, ou le temps
 * qu'elle se charge (rien par défaut : la couleur dit l'état, l'icône n'est qu'un repère).
 */
export function IconeEngagement({ nom, secours = null, ...props }: { nom: string | null; secours?: ReactNode } & LucideProps) {
  const icones = useIcones(nom !== null);
  const Icone = nom ? icones?.get(nom) : undefined;
  return Icone ? <Icone aria-hidden {...props} /> : <>{secours}</>;
}

/** Première lettre du nom, en repère quand l'engagement n'a pas d'icône. */
export const initiale = (nom: string) => (nom.trim().charAt(0) || '?').toUpperCase();
