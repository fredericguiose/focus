import { describe, expect, it } from 'vitest';

import { lignesOuverture } from './soiree';

const p = {
  taches: 'prioritaires' as const,
  faites: 1,
  total: 3,
  ouverture: '2026-11-03T19:10:00Z',
  si_tout_fait: '2026-11-03T17:30:00Z',
  si_rien_fait: '2026-11-03T20:00:00Z',
  bonus_des: '2026-11-03T15:00:00Z',
};

describe('lignesOuverture', () => {
  it('où on en est, rien de plus / tout fait, et le bonus', () => {
    expect(lignesOuverture({ ouverture: p.ouverture, prorata: [p] }, 'UTC')).toEqual([
      {
        avancement: '1/3 tâches P1/P2 faites',
        bornes: 'Rien de plus : 19:10 · Tout fait : 17:30',
        bonus: 'Tout fait avant 17:30 : dès la dernière cochée, pas avant 15:00',
      },
    ]);
  });

  it('tout fait : plus de bornes ; aucune tâche : heure normale ; sans prorata : rien', () => {
    expect(lignesOuverture({ ouverture: p.ouverture, prorata: [{ ...p, faites: 3 }] }, 'UTC')[0]).toEqual({ avancement: '3/3 tâches P1/P2 faites', bornes: null, bonus: null });
    expect(lignesOuverture({ ouverture: p.ouverture, prorata: [{ ...p, faites: 0, total: 0 }] }, 'UTC')[0]?.avancement).toBe('Aucune tâche P1/P2 : heure normale');
    expect(lignesOuverture({ ouverture: p.ouverture, prorata: [{ ...p, taches: 'retards', faites: 2, total: 5, bonus_des: null }] }, 'UTC')[0]).toMatchObject({ avancement: '2/5 retards rattrapés', bonus: null });
    expect(lignesOuverture(undefined, 'UTC')).toEqual([]);
  });
});
