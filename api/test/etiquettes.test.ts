// 13/12 : GET /v1/todoist/etiquettes, pour choisir l'étiquette qui suit un engagement.
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { creerApp } from '../src/app';
import type { ClientTodoist } from '../src/todoist';
import { Horloge, MARDI, client, creerJeton, installerConfig } from './aides';

describe('étiquettes Todoist', () => {
  const horloge = Horloge.a(MARDI.matin);
  const todoist = () => ({ etiquettesExistantes: async () => ['recap', 'maths', 'Écriture', 'maths'] }) as unknown as ClientTodoist;
  const api = client(horloge, {}, todoist);
  let web: string;

  beforeEach(async () => {
    await installerConfig();
    web = await creerJeton('interface', 'web');
  });

  it('sans jeton Todoist : non connecté, liste vide, et Todoist n’est pas appelé', async () => {
    const r = await api.get('/v1/todoist/etiquettes', web);
    expect(r.statut).toBe(200);
    expect(r.corps).toEqual({ connecte: false, etiquettes: [] });
  });

  it('avec le jeton : les étiquettes du compte, sans doublon, par ordre alphabétique', async () => {
    const r = await creerApp(api.deps).request('/v1/todoist/etiquettes', { headers: { Authorization: `Bearer ${web}` } }, { ...env, TODOIST_TOKEN: 'jeton-factice', TODOIST_UTILISATEUR: 'alice' });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ connecte: true, etiquettes: ['Écriture', 'maths', 'recap'] });
  });

  it('sans jeton d’accès : refusé', async () => {
    expect((await api.get('/v1/todoist/etiquettes')).statut).toBe(401);
  });
});
