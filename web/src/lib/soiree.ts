// Ouverture de la soirée au prorata (02/12, CDC §17), dite en clair : où on en est, l'heure si
// rien de plus n'est fait, l'heure si tout est fait, et le bonus.
import type { ProrataSoiree, SoireeStatut } from '@/api/contrat';
import { formaterHeure } from '@/lib/temps';

export interface LigneProrata {
  /** « 1/3 tâches P1/P2 faites », « Retards : 2/5 faits ». */
  avancement: string;
  /** « Rien de plus : 19:30 · Tout fait : 17:00 » ; null si les deux sont égales. */
  bornes: string | null;
  /** « Tout fait avant 17:00 : dès la dernière cochée, pas avant 16:00 » ; null sans bonus. */
  bonus: string | null;
}

function ligne(p: ProrataSoiree, fuseau: string): LigneProrata {
  const h = (t: string) => formaterHeure(t, fuseau);
  const quoi = p.taches === 'retards' ? 'retards' : 'tâches P1/P2';
  if (p.total === 0) {
    return { avancement: p.taches === 'retards' ? 'Aucun retard : heure normale' : 'Aucune tâche P1/P2 : heure normale', bornes: null, bonus: null };
  }
  const toutFait = p.faites === p.total;
  const bonus = p.bonus_des !== null && Date.parse(p.bonus_des) < Date.parse(p.si_tout_fait)
    ? `Tout fait avant ${h(p.si_tout_fait)} : dès la dernière cochée, pas avant ${h(p.bonus_des)}`
    : null;
  return {
    avancement: `${p.faites}/${p.total} ${quoi} ${p.taches === 'retards' ? 'rattrapés' : 'faites'}`,
    bornes: toutFait ? null : `Rien de plus : ${h(p.ouverture)} · Tout fait : ${h(p.si_tout_fait)}`,
    bonus: toutFait ? null : bonus,
  };
}

/** Une ligne par condition au prorata ; vide sans prorata (config plus ancienne). */
export function lignesOuverture(soiree: SoireeStatut | undefined, fuseau: string): LigneProrata[] {
  return (soiree?.prorata ?? []).map((p) => ligne(p, fuseau));
}
