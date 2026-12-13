// 13/12 : POST /v1/synchroniser/:source, la relecture d'une source par le bouton « actualiser ».
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { creerApp } from '../src/app';
import type { ClientHevy } from '../src/hevy';
import { Horloge, MARDI, client, creerJeton, installerConfig } from './aides';

describe('relecture forcée d’une source', () => {
  const horloge = Horloge.a(MARDI.matin);
  const api = client(horloge);
  let web: string;
  let appels = 0;
  const hevy = (): ClientHevy => ({
    seances: async () => {
      appels++;
      return [{ id: 's1', debut: '2026-11-03T05:10:00Z', fin: '2026-11-03T06:10:00Z', titre: 'Haut A' }] as never;
    },
  });
  const secrets = { ...env, HEVY_API_KEY: 'cle-factice', HEVY_UTILISATEUR: 'alice' };
  const poster = async (source: string, jeton = web, liaisons: typeof env = secrets) => {
    const r = await creerApp({ ...api.deps, hevy }).request(`/v1/synchroniser/${source}`, { method: 'POST', headers: { Authorization: `Bearer ${jeton}` } }, liaisons);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { statut: r.status, corps: (await r.json()) as any };
  };

  beforeEach(async () => {
    horloge.regler(MARDI.matin);
    appels = 0;
    await installerConfig();
    web = await creerJeton('interface', 'web');
  });

  it('Hevy : relue tout de suite, la séance arrive dans les mesures ; pas deux fois en 30 s', async () => {
    expect(await poster('hevy')).toEqual({ statut: 200, corps: { source: 'hevy', fait: true } });
    expect(appels).toBe(1);
    const n = await env.DB.prepare(`SELECT COUNT(*) AS n FROM mesures WHERE utilisateur = 'alice' AND type = 'seance'`).first<{ n: number }>();
    expect(n?.n).toBe(1);
    expect((await poster('hevy')).corps).toEqual({ source: 'hevy', fait: false, motif: 'trop_tot' });
    horloge.avancer(31);
    expect((await poster('hevy')).corps.fait).toBe(true);
  });

  it('source non configurée : pas une erreur ; source inconnue : 404 ; jeton d’appareil : refusé', async () => {
    expect((await poster('hevy', web, env)).corps).toEqual({ source: 'hevy', fait: false, motif: 'non_configuree' });
    expect((await poster('xiaomi')).corps).toEqual({ source: 'xiaomi', fait: false, motif: 'non_configuree' });
    expect((await poster('todoist')).statut).toBe(404);
    const pc = await creerJeton('appareil', 'pc_linux');
    expect((await poster('hevy', pc)).statut).toBeGreaterThanOrEqual(400);
  });
});
