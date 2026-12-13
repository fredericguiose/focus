import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { enregistrerCoches, lireMesuresDesEngagements } from '../src/coches';
import type { Coche } from '../src/todoist';

// 12/12 : les tâches cochées qui portent une étiquette suivie deviennent des mesures « coche ».
describe('coches Todoist dans les mesures', () => {
  const maintenant = new Date('2026-11-03T17:00:00Z');
  const coches: Coche[] = [
    { tacheId: 'm', le: '2026-11-03T16:00:00Z', etiquettes: ['maths', 'lycee'] },
    { tacheId: 'p', le: '2026-11-03T09:00:00Z', etiquettes: ['planning'] },
    { tacheId: 'x', le: '2026-11-03T10:00:00Z', etiquettes: ['autre'] },
    { tacheId: 'y', le: '2026-11-03T11:00:00Z', etiquettes: [] },
  ];

  it('ne garde que les étiquettes suivies, sans doublon au passage suivant', async () => {
    expect(await enregistrerCoches(env.DB, 'alice', coches, ['maths', 'planning'], maintenant)).toBe(true);
    expect(await enregistrerCoches(env.DB, 'alice', coches, ['maths', 'planning'], maintenant)).toBe(false);
    // Récurrente recochée le lendemain : une deuxième mesure.
    const lendemain: Coche[] = [...coches, { tacheId: 'm', le: '2026-11-04T16:00:00Z', etiquettes: ['maths'] }];
    expect(await enregistrerCoches(env.DB, 'alice', lendemain, ['maths', 'planning'], maintenant)).toBe(true);
    await env.DB.prepare(
      `INSERT INTO mesures (utilisateur, type, source, cle, debut, fin, valeur, details, recu_le) VALUES ('alice', 'seance', 'hevy', 's1', '2026-11-03T08:00:00Z', '2026-11-03T09:00:00Z', 60, NULL, '2026-11-03T09:05:00Z')`,
    ).run();

    expect(await lireMesuresDesEngagements(env.DB, 'alice', '2026-11-03T00:00:00Z')).toEqual([
      { type: 'seance', debut: '2026-11-03T08:00:00Z', fin: '2026-11-03T09:00:00Z' },
      { type: 'coche', debut: '2026-11-03T09:00:00Z', fin: null, etiquettes: ['planning'] },
      { type: 'coche', debut: '2026-11-03T16:00:00Z', fin: null, etiquettes: ['maths'] },
      { type: 'coche', debut: '2026-11-04T16:00:00Z', fin: null, etiquettes: ['maths'] },
    ]);
    expect(await lireMesuresDesEngagements(env.DB, 'bob', '2026-11-03T00:00:00Z')).toEqual([]);
  });

  it('aucune étiquette suivie : rien n\'est écrit', async () => {
    expect(await enregistrerCoches(env.DB, 'carol', coches, [], maintenant)).toBe(false);
    expect(await lireMesuresDesEngagements(env.DB, 'carol', '2026-11-01T00:00:00Z')).toEqual([]);
  });
});
