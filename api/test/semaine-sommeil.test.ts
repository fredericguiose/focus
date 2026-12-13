// 13/12 : GET /v1/sommeil/semaine, une semaine close pour les cartes Sommeil et Régularité.
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { enregistrerSessions } from '../src/sommeil';
import type { SessionSommeil } from '../src/xiaomi';
import { Horloge, MARDI, client, creerJeton, installerConfig } from './aides';

// Mardi 3 nov. 2026 (Paris). Semaine close demandée : du lundi 26 oct. au dimanche 1er nov.
const nuit = (id: string, debut: string, fin: string, endormi: number): SessionSommeil => ({
  id, debut, fin, endormi_min: endormi, eveille_min: 0, phases: null, score: null, sieste: false, supprimee: false, complements: {} as SessionSommeil['complements'],
});

describe('semaine passée du sommeil', () => {
  const horloge = Horloge.a(MARDI.matin);
  const api = client(horloge);
  let web: string;

  beforeEach(async () => {
    horloge.regler(MARDI.matin);
    await installerConfig();
    web = await creerJeton('interface', 'web');
  });

  it('rend le compte, les nuits, les levers et les couchers de la semaine demandée', async () => {
    // Nuit de mardi 27 à mercredi 28 : 7 h dormies pour 8 h visées ; nuit de jeudi à vendredi : 8 h 30.
    await enregistrerSessions(env.DB, 'alice', [
      nuit('a', '2026-10-27T21:00:00Z', '2026-10-28T04:10:00Z', 420),
      nuit('b', '2026-10-29T20:30:00Z', '2026-10-30T05:10:00Z', 510),
    ], new Date(MARDI.matin));
    const r = await api.get('/v1/sommeil/semaine?debut=2026-10-26', web);
    expect(r.statut).toBe(200);
    expect(r.corps).toMatchObject({ debut: '2026-10-26', fin: '2026-11-01', precedente_consultable: true });
    expect(r.corps.semaine).toMatchObject({ debut: '2026-10-26', dette_min: 60, rattrape_min: 30, non_rattrape_min: 30, nuits_mesurees: 2, nuits_total: 7 });
    expect(r.corps.precedente).toMatchObject({ debut: '2026-10-19', nuits_mesurees: 0 });
    expect(r.corps.nuits.map((n: { nuit: string }) => n.nuit)).toEqual(['2026-10-25', '2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31']);
    expect(r.corps.nuits[2]).toMatchObject({ nuit: '2026-10-27', endormi_min: 420 });
    expect(r.corps.levers.jours.map((j: { date: string }) => j.date)).toEqual(['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01']);
    expect(r.corps.levers.jours[2].mesure).toBe('2026-10-28T04:10:00Z');
    expect(r.corps.couchers.nuits.map((n: { nuit: string }) => n.nuit)).toEqual(['2026-10-25', '2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31']);
    expect(r.corps.couchers.nuits[2].mesure).toBe('2026-10-27T21:00:00Z');
    // 13/12 : chaque nuit a sa bande, centrée sur les mesures des 7 nuits qui finissent avec elle.
    // Endormi à 22:00 le 27 (600 min après midi) puis à 21:30 le 29 (570) : milieu 585 à partir du 29.
    const demi = r.corps.couchers.limite_min / 2;
    expect(r.corps.couchers.nuits[2].bande).toBeNull();
    expect(r.corps.couchers.nuits[4].bande).toEqual({ bas_min: 585 - demi, haut_min: 585 + demi });
    expect(r.corps.couchers.nuits[6].bande).toEqual({ bas_min: 585 - demi, haut_min: 585 + demi });
    // Levers : 05:10 le 28 (310 min) et 06:10 le 30 (370) à Paris.
    expect(r.corps.levers.jours[2].bande).toBeNull();
    expect(r.corps.levers.jours[4].bande).toEqual({ bas_min: 340 - r.corps.levers.limite_min / 2, haut_min: 340 + r.corps.levers.limite_min / 2 });
  });

  it('refuse un jour qui n’est pas un lundi, la semaine en cours et une semaine trop ancienne', async () => {
    expect((await api.get('/v1/sommeil/semaine?debut=2026-10-27', web)).statut).toBe(400);
    expect((await api.get('/v1/sommeil/semaine?debut=2026-11-02', web)).statut).toBe(400);
    expect((await api.get('/v1/sommeil/semaine?debut=2025-11-03', web)).statut).toBe(400);
    expect((await api.get('/v1/sommeil/semaine', web)).statut).toBe(400);
    expect((await api.get('/v1/sommeil/semaine?debut=2026-10-26')).statut).toBe(401);
  });
});
