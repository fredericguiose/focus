// Arrêts du client d'un appareil (12/12, migration 0010) : le client constate à son redémarrage
// qu'il ne tournait pas et l'envoie avec ses événements. Le serveur les garde et les montre : un
// service de blocage coupé à la main doit se voir, au tableau de bord comme au bilan.

export type CauseArret = 'systeme' | 'service' | 'inconnue';
export const CAUSES_ARRET: readonly CauseArret[] = ['systeme', 'service', 'inconnue'];

export interface Arret {
  appareil: string;
  debut: string;
  fin: string;
  duree_min: number;
  cause: CauseArret;
}

/**
 * Arrêts finis depuis `depuis`, hors extinctions du PC (`systeme` : rien d'anormal). `nombre` et
 * `duree_min` portent sur ces seuls arrêts : focusd coupé seul, ou sans trace d'arrêt propre.
 */
export async function arretsDepuis(db: D1Database, utilisateur: string, depuis: string) {
  const { results } = await db
    .prepare(`SELECT appareil, debut, fin, cause FROM arrets WHERE utilisateur = ? AND fin >= ? AND cause <> 'systeme' ORDER BY debut`)
    .bind(utilisateur, depuis)
    .all<{ appareil: string; debut: string; fin: string; cause: CauseArret }>();
  const arrets: Arret[] = results.map((a) => ({ ...a, duree_min: Math.round((Date.parse(a.fin) - Date.parse(a.debut)) / 60_000) }));
  return { depuis, nombre: arrets.length, duree_min: arrets.reduce((total, a) => total + a.duree_min, 0), arrets };
}
