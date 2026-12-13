import type { PrixException } from './contrat';

/**
 * Prix net de deux exceptions liées qui portent sur la même nuit (une répétition arrêtée puis
 * reprise à une autre heure) : de l'état d'avant la première à l'état d'après la seconde. Recevable
 * si les deux le sont ; une raison est due si l'une des deux en demande une ; un vrai refus
 * l'emporte sur une raison manquante.
 */
export function prixNet(premiere: PrixException, seconde: PrixException): PrixException {
  const toutes = [premiere, seconde];
  const refus = toutes.find((p) => !p.admissible && p.frictionManquante !== true);
  const sansRaison = toutes.find((p) => p.frictionManquante === true);
  const motif = (refus ?? sansRaison)?.motifRefus;
  return {
    admissible: toutes.every((p) => p.admissible),
    ...(motif ? { motifRefus: motif } : {}),
    friction: toutes.some((p) => p.friction === 'raison') ? 'raison' : 'aucune',
    ...(!refus && sansRaison ? { frictionManquante: true } : {}),
    resserre: toutes.every((p) => p.resserre),
    coucherAvant: premiere.coucherAvant,
    coucherApres: seconde.coucherApres,
    leverAvant: premiere.leverAvant,
    leverApres: seconde.leverApres,
    detteAvantMin: premiere.detteAvantMin,
    detteApresMin: seconde.detteApresMin,
    ...(seconde.leverPlafonne ? { leverPlafonne: seconde.leverPlafonne } : {}),
  };
}
