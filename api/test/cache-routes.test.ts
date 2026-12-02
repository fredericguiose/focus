// /v1/taches et /v1/blocage gardés 60 s comme le planning (limite CPU du plan gratuit, CDC §17,
// mesure du 02/12) : un deuxième appel ne recalcule rien, une écriture d'état efface le cache.
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { creerApp } from '../src/app';
import { invaliderCache } from '../src/cache';
import type { Dependances } from '../src/env';
import { Horloge, MARDI, client, creerJeton, installerConfig, poserTaches, tache } from './aides';

describe('cache des routes /v1/taches et /v1/blocage', () => {
  const horloge = Horloge.a(MARDI.matin);
  const deps: Dependances = { ...client(horloge).deps, cacheCalculs: true };
  const app = creerApp(deps);
  const appeler = async (chemin: string, jeton: string) => {
    const r = await app.request(chemin, { headers: { Authorization: `Bearer ${jeton}` } }, env);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { statut: r.status, corps: (await r.json()) as any };
  };
  const lignes = async (prefixe: string) =>
    (await env.DB.prepare(`SELECT cle FROM cache_calculs WHERE utilisateur = 'alice' AND cle LIKE ?`).bind(`${prefixe}%`).all()).results.length;
  let pc: string;

  beforeEach(async () => {
    horloge.regler(MARDI.matin);
    await installerConfig();
    await poserTaches([tache({ id: '7', contenu: 'Devis', priorite: 'p1' })]);
    pc = await creerJeton('appareil', 'pc_linux', 'pc_linux');
  });

  it('/v1/taches : même réponse au deuxième appel, servie par le cache', async () => {
    const a = await appeler('/v1/taches', pc);
    expect(a.statut).toBe(200);
    expect(a.corps.taches.length).toBeGreaterThan(0);
    expect(await lignes('taches')).toBe(1);
    await poserTaches([]); // changement en base sans invalidation : le cache le masque 60 s au plus
    const b = await appeler('/v1/taches', pc);
    expect(b.corps).toEqual(a.corps);
    horloge.avancer(61);
    const c = await appeler('/v1/taches', pc);
    expect(c.corps.taches).toEqual([]);
  });

  it('/v1/taches : une écriture d’état (invalidation) donne une réponse fraîche', async () => {
    await appeler('/v1/taches', pc);
    await poserTaches([]);
    await invaliderCache(env.DB, 'alice');
    expect((await appeler('/v1/taches', pc)).corps.taches).toEqual([]);
  });

  it('/v1/blocage : une ligne de cache par cible, réponse identique', async () => {
    const a = await appeler('/v1/blocage?domaine=youtube.com', pc);
    expect(a.statut).toBe(200);
    const b = await appeler('/v1/blocage?domaine=youtube.com', pc);
    expect(b.corps).toEqual(a.corps);
    await appeler('/v1/blocage?domaine=chatgpt.com', pc);
    expect(await lignes('blocage:pc_linux:')).toBe(2);
  });

  it('/v1/blocage : paramètres manquants toujours refusés avant le cache', async () => {
    expect((await appeler('/v1/blocage', pc)).statut).toBe(400);
  });
});
