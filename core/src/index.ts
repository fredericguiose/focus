// Point d'entrée du moteur : un objet conforme à `Moteur`, plus les fonctions nommées.

import type { Config, Moteur } from './types';
import { validerConfig } from './config';
import { etat } from './etat';
import { expliquer, sortie } from './explication';
import { prixException, reportsDuCoucher, verrouDejaPose } from './exceptions';
import { detailOuverture, engagementsPrevus, journee, journeeCourante, sommeilDuJour } from './journee';
import { journalDesCouchers, journalDesLevers } from './levers';
import { planifier } from './planning';
import { verifierEngagements } from './verification';

/** Secondes d'attente du n-ième « continue » (n à partir de 0) ; la dernière valeur se répète. */
export function attenteContinue(config: Config, n: number): number {
  const attentes = config.sessions.attentesS;
  const rang = Math.min(Math.max(0, Math.floor(n)), attentes.length - 1);
  return attentes[rang] ?? 0;
}

export const moteur: Moteur = {
  validerConfig,
  journee,
  sommeilDuJour,
  journeeCourante,
  engagementsPrevus,
  etat,
  planifier,
  expliquer,
  sortie,
  prixException,
  reportsDuCoucher,
  verrouDejaPose,
  detailOuverture,
  verifierEngagements,
  journalDesLevers,
  journalDesCouchers,
  attenteContinue,
};

export { validerConfig, lireConfig } from './config';
export { journee, sommeilDuJour, journeeCourante, routineDuJour, nuitDe, engagementsPrevus, lever, leverPrevu, leverMesure, coucherPrevu, mesureIgnoree } from './journee';
export type { RaisonMesureIgnoree } from './journee';
export { journalDesCouchers, journalDesLevers, JOURS_DU_JOURNAL_DES_LEVERS } from './levers';
export { etat, actionsDuMode } from './etat';
export { planifier } from './planning';
export { expliquer, sortie, NOMS_DES_MODES } from './explication';
export { prixException, RAISON_MIN_CARACTERES, reportsDuCoucher } from './exceptions';
export { prixDuReport } from './report';
export {
  planningRestant,
  recapRestant,
  prioritairesRestantes,
  retardsRestants,
  tachesFiltrees,
  tachesQuiRetiennent,
} from './conditions';
export { etiquettesVerifiees, repetesDuJour, retraitsDuJour, verifierEngagements } from './verification';
export { TYPES_DE_MESURE } from './types';
export type * from './types';
