// Arrêts du client d'un appareil (12/12) : envoyés avec les événements, gardés par le serveur,
// montrés dans le statut de la semaine (hors extinctions du PC).
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { creerApp } from '../src/app';
import { Horloge, MARDI, client, creerJeton, installerConfig, poserTaches } from './aides';

/** Config d'exemple en Europe/Paris (UTC+1) : la semaine du mardi 3 novembre commence dimanche 23:00 UTC. */
const LUNDI = '2026-11-01T23:00:00Z';

describe('arrêts du client', () => {
  const horloge = Horloge.a(MARDI.matin);
  const app = creerApp(client(horloge).deps);
  let pc: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const appeler = async (methode: string, chemin: string, corps?: unknown): Promise<{ statut: number; corps: any }> => {
    const r = await app.request(
      chemin,
      { method: methode, headers: { Authorization: `Bearer ${pc}`, 'Content-Type': 'application/json' }, body: corps === undefined ? undefined : JSON.stringify(corps) },
      env,
    );
    return { statut: r.status, corps: await r.json() };
  };
  const envoyer = (evenements: unknown[]) => appeler('POST', '/v1/evenements', { evenements });
  const semaine = async () => (await appeler('GET', '/v1/aiguillage')).corps.arrets_semaine;

  beforeEach(async () => {
    horloge.regler(MARDI.matin);
    await installerConfig();
    await poserTaches([]);
    pc = await creerJeton('appareil', 'pc_linux', 'pc_linux');
  });

  it('sans arrêt : la semaine est vide', async () => {
    expect(await semaine()).toEqual({ depuis: LUNDI, nombre: 0, duree_min: 0, arrets: [] });
  });

  it('focusd coupé à la main : gardé, compté, daté', async () => {
    const r = await envoyer([{ type: 'arret', debut: '2026-11-03T02:15:00Z', fin: '2026-11-03T09:08:00Z', cause: 'service' }]);
    expect(r).toEqual({ statut: 200, corps: { recus: 1, enregistres: { reconnexion: 0, acces: 0, arret: 1 }, doublons_ignores: 0, rejetes: [] } });
    expect(await semaine()).toEqual({
      depuis: LUNDI,
      nombre: 1,
      duree_min: 413,
      arrets: [{ appareil: 'pc_linux', debut: '2026-11-03T02:15:00Z', fin: '2026-11-03T09:08:00Z', duree_min: 413, cause: 'service' }],
    });
  });

  it('le statut gardé en cache est refait dès qu’un arrêt arrive', async () => {
    expect((await semaine()).nombre).toBe(0);
    await envoyer([{ type: 'arret', debut: '2026-11-03T02:15:00Z', fin: '2026-11-03T02:45:00Z', cause: 'inconnue' }]);
    expect((await semaine()).nombre).toBe(1);
  });

  it('PC éteint : gardé en base, pas montré', async () => {
    await envoyer([{ type: 'arret', debut: '2026-11-03T02:15:00Z', fin: '2026-11-03T09:08:00Z', cause: 'systeme' }]);
    expect((await semaine()).nombre).toBe(0);
    const { results } = await env.DB.prepare(`SELECT appareil, cause FROM arrets`).all();
    expect(results).toEqual([{ appareil: 'pc_linux', cause: 'systeme' }]);
  });

  it('renvoyé deux fois (file rejouée hors ligne) : un seul enregistrement', async () => {
    const arret = { type: 'arret', debut: '2026-11-03T02:15:00Z', fin: '2026-11-03T09:08:00Z', cause: 'service' };
    await envoyer([arret]);
    const r = await envoyer([arret]);
    expect(r.corps).toMatchObject({ enregistres: { arret: 0 }, doublons_ignores: 1 });
    expect((await semaine()).nombre).toBe(1);
  });

  it('semaine en cours seulement : un arrêt fini avant lundi sort, un arrêt à cheval reste', async () => {
    await envoyer([
      { type: 'arret', debut: '2026-10-31T02:00:00Z', fin: '2026-10-31T10:00:00Z', cause: 'service' },
      { type: 'arret', debut: '2026-11-01T21:00:00Z', fin: '2026-11-02T00:00:00Z', cause: 'service' },
    ]);
    const s = await semaine();
    expect(s.arrets.map((a: { debut: string }) => a.debut)).toEqual(['2026-11-01T21:00:00Z']);
    expect(s.duree_min).toBe(180);
  });

  it('arrêt mal formé : rejeté avec sa raison, le reste du lot passe', async () => {
    const r = await envoyer([
      { type: 'arret', debut: '2026-11-03T09:00:00Z', fin: '2026-11-03T02:00:00Z', cause: 'service' },
      { type: 'arret', debut: '2026-11-03T02:00:00Z', fin: '2026-11-03T09:00:00Z', cause: 'envie' },
      { type: 'arret', debut: '2026-11-03T02:00:00Z', cause: 'service' },
      { type: 'arret', debut: '2026-11-03T02:15:00Z', fin: '2026-11-03T09:08:00Z', cause: 'service' },
    ]);
    expect(r.corps.enregistres.arret).toBe(1);
    expect(r.corps.rejetes).toEqual([
      { index: 0, raison: 'fin : avant le début' },
      { index: 1, raison: 'cause : un parmi systeme, service, inconnue' },
      { index: 2, raison: 'fin : instant ISO 8601 attendu' },
    ]);
  });
});
