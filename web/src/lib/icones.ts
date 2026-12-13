// Icônes des engagements (12/12). Le nom choisi, en minuscules et tirets (« graduation-cap »),
// désigne une icône Lucide. L'ensemble (plus de 1 500 icônes) est chargé à la demande, en un seul
// morceau : quand un engagement en porte une, ou à l'ouverture du sélecteur. Le reste de
// l'application n'en paie pas le poids.
import type { LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';

export type Icones = ReadonlyMap<string, LucideIcon>;

/** « GraduationCap » → « graduation-cap » ; « AArrowDown » → « a-arrow-down ». */
export const nomEnTirets = (nom: string) =>
  nom
    .replace(/(?!^)([A-Z])/g, '-$1')
    .replace(/([a-zA-Z])(\d)/g, '$1-$2')
    .toLowerCase();

/** Proposées d'emblée dans le sélecteur : ce qu'un engagement est le plus souvent. */
export const SUGGESTIONS = [
  'dumbbell', 'bike', 'footprints', 'heart-pulse', 'trophy', 'waves',
  'graduation-cap', 'book-open', 'calculator', 'pencil', 'notebook-pen', 'languages', 'brain', 'flask-conical',
  'calendar-check', 'briefcase', 'laptop', 'code', 'presentation', 'users', 'phone',
  'music', 'guitar', 'palette', 'camera',
  'bed', 'alarm-clock', 'utensils', 'shopping-cart', 'stethoscope', 'pill', 'bus', 'car', 'house', 'dog', 'sparkles',
];

let chargement: Promise<Icones> | null = null;
let chargees: Icones | null = null;

export function chargerIcones(): Promise<Icones> {
  chargement ??= import('lucide-react/dist/esm/icons/index.mjs').then((module) => {
    const icones = new Map<string, LucideIcon>();
    for (const [nom, composant] of Object.entries(module as unknown as Record<string, LucideIcon>)) {
      if (nom !== 'default') icones.set(nomEnTirets(nom), composant);
    }
    chargees = icones;
    return icones;
  });
  return chargement;
}

/** Les icônes, dès qu'elles sont chargées ; null d'ici là. `actif` faux : rien n'est chargé. */
export function useIcones(actif: boolean): Icones | null {
  const [icones, setIcones] = useState<Icones | null>(chargees);
  useEffect(() => {
    if (!actif || icones) return;
    let annule = false;
    void chargerIcones().then((toutes) => {
      if (!annule) setIcones(toutes);
    });
    return () => {
      annule = true;
    };
  }, [actif, icones]);
  return icones;
}
