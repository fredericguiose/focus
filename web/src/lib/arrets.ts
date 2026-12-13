import type { ArretsSemaine, StatutAppareil } from '@/api/contrat';
import { libelleAppareil } from '@/lib/appareils';
import { formaterDuree, formaterHeureRelative } from '@/lib/temps';

type Arret = ArretsSemaine['arrets'][number];

/** Ce que la cause dit, en mots : le client ne sait pas qui l'a arrêté, seulement comment. */
export function libelleCause(cause: Arret['cause']): string {
  if (cause === 'service') return 'arrêté alors que l’appareil tournait';
  if (cause === 'systeme') return 'appareil éteint';
  return 'arrêt sans trace (tué, planté ou coupure de courant)';
}

export interface LigneArret {
  cle: string;
  appareil: string;
  /** « ven. 23:15 → sam. 10:08 » : le jour n'est écrit que s'il diffère (d'aujourd'hui, puis du début). */
  periode: string;
  duree: string;
  cause: string;
}

/** Texte de l'alerte du tableau de bord : rien à afficher sans arrêt cette semaine. */
export function texteDesArrets(
  semaine: ArretsSemaine | undefined,
  appareils: Pick<StatutAppareil, 'appareil' | 'type'>[],
  fuseau: string,
  maintenantMs: number,
): { titre: string; lignes: LigneArret[] } | null {
  if (!semaine || semaine.nombre === 0) return null;
  const nom = (appareil: string) => {
    const connu = appareils.find((a) => a.appareil === appareil);
    return connu ? libelleAppareil(connu) : appareil;
  };
  const lignes = semaine.arrets.map((a) => ({
    cle: `${a.appareil}|${a.debut}`,
    appareil: nom(a.appareil),
    periode: `${formaterHeureRelative(a.debut, fuseau, maintenantMs)} → ${formaterHeureRelative(a.fin, fuseau, Date.parse(a.debut))}`,
    duree: formaterDuree(a.duree_min),
    cause: libelleCause(a.cause),
  }));
  const fois = semaine.nombre === 1 ? '1 fois' : `${semaine.nombre} fois`;
  return { titre: `Focus coupé ${fois} cette semaine : ${formaterDuree(semaine.duree_min)} sans blocage`, lignes };
}
