// Friction d'un desserrage (conception §3.4) : une raison d'au moins 50 caractères, avant comme
// après l'ouverture, autant de fois que voulu jusqu'au verrou (02/12 : plus de phrase à recopier).
// L'API reste juge ; l'interface désactive seulement le bouton tant que la demande serait refusée
// à coup sûr.

export const RAISON_MIN = 50;

/**
 * Longueur comptée sans les espaces de bord et en caractères réels (pas en unités UTF-16) :
 * c'est le compte le plus bas possible, donc le bouton ne s'active jamais pour une raison que
 * l'API, quelle que soit sa façon de compter, jugerait trop courte.
 */
export function longueurRaison(raison: string): number {
  return [...raison.trim()].length;
}

export interface ValidationFriction {
  longueur: number;
  valide: boolean;
}

export function validerFriction(raison: string): ValidationFriction {
  const longueur = longueurRaison(raison);
  return { longueur, valide: longueur >= RAISON_MIN };
}
