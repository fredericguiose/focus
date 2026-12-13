// GET /v1/aiguillage : extrait du statut, lisible avec un jeton d'appareil (hook de Claude Code).
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { creerApp } from '../src/app';
import { Horloge, MARDI, client, creerJeton, installerConfig, poserTaches, tache } from './aides';

describe('GET /v1/aiguillage', () => {
  const horloge = Horloge.a(MARDI.matin);
  const app = creerApp(client(horloge).deps);
  const appeler = async (jeton: string) => {
    const r = await app.request('/v1/aiguillage', { headers: { Authorization: `Bearer ${jeton}` } }, env);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { statut: r.status, corps: (await r.json()) as any };
  };

  beforeEach(async () => {
    horloge.regler(MARDI.matin);
    await installerConfig();
    await poserTaches([tache({ id: '7', contenu: 'Devis', priorite: 'p1' })]);
  });

  it('jeton d’appareil : journée, sessions et tâches bloquantes, sans les champs du sommeil', async () => {
    const pc = await creerJeton('appareil', 'pc_linux', 'pc_linux');
    const r = await appeler(pc);
    expect(r.statut).toBe(200);
    expect(Object.keys(r.corps)).toEqual(expect.arrayContaining(['heure_serveur', 'journee', 'sessions', 'taches_bloquantes', 'reports_coucher_semaine', 'arrets_semaine']));
    expect(r.corps).not.toHaveProperty('nuits');
    expect(r.corps).not.toHaveProperty('appareils');
  });

  it('sans jeton : 401', async () => {
    const r = await app.request('/v1/aiguillage', {}, env);
    expect(r.status).toBe(401);
  });
});
