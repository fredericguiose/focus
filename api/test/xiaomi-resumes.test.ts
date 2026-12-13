// Résumés quotidiens de sommeil (12/12) : forme décrite dans le ticket n° 52 de
// ilyasaftr/better-mi-fitness-sync et les notes de Jenwein/mifit. Valeurs inventées.
import { describe, expect, it } from 'vitest';
import { fenetreDesResumes, sessionsDuResume } from '../src/xiaomi';

const segment = (bedtime: number, wake: number, plus: Record<string, unknown> = {}) => ({
  sid: '2100000001',
  bedtime,
  wake_up_time: wake,
  duration: Math.floor((wake - bedtime) / 60),
  sleep_deep_duration: 90,
  sleep_light_duration: 200,
  sleep_rem_duration: 60,
  sleep_awake_duration: 10,
  items: [{ start_time: bedtime, end_time: bedtime + 600, state: 3 }],
  ...plus,
});
const NUIT = 1_796_000_000;

describe('résumé quotidien de sommeil', () => {
  it('donne une session par segment, avec ses bornes et ses phases', () => {
    const [s, ...reste] = sessionsDuResume({
      sid: 'default',
      time: 1_795_996_800,
      value: JSON.stringify({ sidList: ['2100000001'], segment_details: [segment(NUIT, NUIT + 6 * 3600)], sleep_score: 76, total_duration: 360 }),
    });
    expect(reste).toEqual([]);
    expect(s).toMatchObject({
      id: `2100000001_${NUIT}`,
      debut: new Date(NUIT * 1000).toISOString().replace('.000Z', 'Z'),
      endormi_min: 350,
      eveille_min: 10,
      score: 76,
      supprimee: false,
    });
    expect(s!.complements.chronologie).toHaveLength(1);
  });

  it('ne reporte pas la note de la journée quand il y a une nuit et une sieste', () => {
    const sessions = sessionsDuResume({ value: { segment_details: [segment(NUIT, NUIT + 6 * 3600), segment(NUIT + 12 * 3600, NUIT + 13 * 3600)], sleep_score: 80 } });
    expect(sessions.map((s) => s.score)).toEqual([null, null]);
    expect(new Set(sessions.map((s) => s.id)).size).toBe(2);
  });

  it('ignore un résumé sans segment, un segment sans bornes et une valeur illisible', () => {
    expect(sessionsDuResume({ value: { total_duration: 300 } })).toEqual([]);
    expect(sessionsDuResume({ value: { segment_details: [{ sid: 'x', duration: 30 }, null] } })).toEqual([]);
    expect(sessionsDuResume({ value: '{' })).toEqual([]);
  });

  it('demande les minuits UTC qui encadrent la plage, début exclu', () => {
    const f = fenetreDesResumes(new Date('2026-12-09T19:51:45Z'), new Date('2026-12-12T19:51:45Z'));
    expect(new Date(f.start_time * 1000).toISOString()).toBe('2026-12-08T00:00:00.000Z');
    expect(new Date(f.end_time * 1000).toISOString()).toBe('2026-12-13T00:00:00.000Z');
  });
});

describe('écriture des nuits', () => {
  it('une nuit déjà gardée sous une autre clé (même début) n’est pas écrite deux fois', async () => {
    const { env } = await import('cloudflare:workers');
    const { enregistrerSessions } = await import('../src/sommeil');
    const [nuit] = sessionsDuResume({ sid: 'default', value: { segment_details: [segment(NUIT, NUIT + 6 * 3600)] } });
    const maintenant = new Date('2026-12-12T20:00:00Z');
    await enregistrerSessions(env.DB, 'alice', [nuit!], maintenant);
    await enregistrerSessions(env.DB, 'alice', [{ ...nuit!, id: `2100000001_${NUIT + 6 * 3600}` }], maintenant);
    // La même clé, elle, se met toujours à jour.
    await enregistrerSessions(env.DB, 'alice', [{ ...nuit!, endormi_min: 300 }], maintenant);
    const lignes = await env.DB.prepare(`SELECT cle, valeur FROM mesures WHERE type = 'sommeil'`).all();
    expect(lignes.results).toEqual([{ cle: `2100000001_${NUIT}`, valeur: 300 }]);
  });
});
