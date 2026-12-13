import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { client, creerJeton, Horloge, installerConfig, MARDI, sourcesActives } from './aides';

const RAISON = 'Séance déplacée à samedi parce que la salle est fermée mercredi pour travaux.';

interface Jour {
  date: string;
  modifiable: boolean;
  engagements: { id: string; etat: string }[];
}

describe('GET /v1/engagements (mois, page Engagements)', () => {
  const horloge = Horloge.a(MARDI.matin);
  const api = client(horloge);
  let web: string;
  beforeEach(async () => {
    horloge.regler(MARDI.matin);
    await installerConfig();
    web = await creerJeton('interface', 'web');
    await env.DB.prepare(
      `INSERT INTO mesures (utilisateur, type, source, cle, debut, fin, valeur, recu_le) VALUES
       ('alice', 'seance', 'hevy', 'a', '2026-11-02T05:10:00Z', '2026-11-02T06:10:00Z', 60, '2026-11-02T07:00:00Z')`,
    ).run();
    await sourcesActives(MARDI.matin);
  });
  const etats = (jour: Jour) => Object.fromEntries(jour.engagements.map((e) => [e.id, e.etat]));
  const jour = (corps: { jours: Jour[] }, date: string) => corps.jours.find((j) => j.date === date)!;

  it('mois en cours : des semaines entières, avec la preuve quand il y en a une', async () => {
    const r = await api.get('/v1/engagements', web);
    expect(r.statut).toBe(200);
    expect(r.corps).toMatchObject({ mois: '2026-11', aujourdhui: '2026-11-03' });
    // Novembre 2026 : du lundi 26 octobre au dimanche 6 décembre (6 semaines).
    expect(r.corps.jours).toHaveLength(42);
    expect(r.corps.jours[0].date).toBe('2026-10-26');
    expect(r.corps.jours.at(-1).date).toBe('2026-12-06');
    expect(jour(r.corps, '2026-11-02').modifiable).toBe(false);
    expect(jour(r.corps, '2026-11-03').modifiable).toBe(true);
    expect(etats(jour(r.corps, '2026-11-02'))).toEqual({ sport: 'fait', travail: 'passe' });
    expect(etats(jour(r.corps, '2026-11-03'))).toEqual({ travail: 'prevu' });
    expect(etats(jour(r.corps, '2026-11-04'))).toEqual({ sport: 'a_faire', travail: 'prevu' });
    expect(etats(jour(r.corps, '2026-10-30'))).toEqual({ sport: 'saute_non_declare', travail: 'passe' });
    expect(jour(r.corps, '2026-11-04').engagements[0]).toMatchObject({ nom: 'Sport', heure: '2026-11-04T05:00:00Z', obligatoire: true, origine: 'routine', verifiable: true });
    expect(jour(r.corps, '2026-11-07').engagements).toEqual([]);
    expect(r.corps.catalogue).toEqual([
      { id: 'sport', nom: 'Sport', verifiable: true, heure: '06:00', preparation_min: 30, jours: ['lun', 'mer', 'ven'], suivi: { mesure: 'seance', etiquette: null }, icone: null },
      { id: 'travail', nom: 'Travail', verifiable: false, heure: null, preparation_min: null, jours: ['lun', 'mar', 'mer', 'jeu', 'ven'], suivi: null, icone: null },
    ]);
    // Un engagement de la configuration ne s'arrête pas depuis la page : il n'a pas de répétition à lui.
    expect(jour(r.corps, '2026-11-04').engagements[0]).toMatchObject({ repete: null, suivi: { mesure: 'seance', etiquette: null } });
  });

  it('avant la première mesure de la source, un jour passé n’est pas jugé : il s’affiche « passé », non mesuré', async () => {
    // Une seule séance connue (lundi 2 nov.), posée dans une base sans mesure plus ancienne.
    await env.DB.prepare(`DELETE FROM mesures WHERE cle = 'premiere'`).run();
    const r = await api.get('/v1/engagements', web);
    // Vendredi 30 oct. : la routine prévoit le sport, mais rien ne le mesurait encore.
    expect(etats(jour(r.corps, '2026-10-30'))).toMatchObject({ sport: 'passe' });
    expect(etats(jour(r.corps, '2026-11-02'))).toMatchObject({ sport: 'fait' });
  });

  it('icône d’un engagement (12/12) : choisie dans l’interface, rendue avec le mois, retirée par null', async () => {
    const choisir = (corps: object) => api.post('/v1/engagements/icone', web, corps);
    expect((await choisir({ engagement: 'sport', icone: 'dumbbell' })).corps).toEqual({ icones: { sport: 'dumbbell' } });
    expect((await choisir({ engagement: 'travail', icone: 'graduation-cap' })).statut).toBe(200);
    const r = await api.get('/v1/engagements', web);
    expect(jour(r.corps, '2026-11-04').engagements.map((e: { id: string; icone?: string | null }) => [e.id, e.icone])).toEqual([
      ['sport', 'dumbbell'],
      ['travail', 'graduation-cap'],
    ]);
    expect(r.corps.catalogue.map((c: { icone: string | null }) => c.icone)).toEqual(['dumbbell', 'graduation-cap']);
    expect((await choisir({ engagement: 'sport', icone: null })).corps).toEqual({ icones: { travail: 'graduation-cap' } });
    // Un nom d'icône : minuscules, chiffres, tirets.
    expect((await choisir({ engagement: 'sport', icone: '<svg>' })).statut).toBe(400);
    expect((await choisir({ engagement: 'sport' })).statut).toBe(400);
    expect((await choisir({ icone: 'dumbbell' })).statut).toBe(400);
  });

  it('un engagement retiré reste visible ce jour-là, et un engagement ajouté apparaît', async () => {
    expect((await api.post('/v1/exceptions', web, { type: 'retire', date: '2026-11-04', engagement: 'sport', raison: RAISON })).statut).toBe(201);
    expect((await api.post('/v1/exceptions', web, { type: 'ajoute', date: '2026-11-07', libelle: 'sport', heure: '09:00', raison: RAISON })).statut).toBe(201);
    const r = await api.get('/v1/engagements?mois=2026-11', web);
    expect(etats(jour(r.corps, '2026-11-04'))).toEqual({ travail: 'prevu', sport: 'saute_declare' });
    // 13/12 : la fiche du jour dit pourquoi il a été retiré.
    expect(jour(r.corps, '2026-11-04').engagements).toMatchObject([{ id: 'travail', raison_retrait: null }, { id: 'sport', raison_retrait: RAISON }]);
    expect(jour(r.corps, '2026-11-07').engagements).toMatchObject([{ id: 'sport', origine: 'exception', etat: 'a_faire', heure: '2026-11-07T08:00:00Z' }]);
    // Redéplacé de samedi à dimanche : samedi ne garde aucune trace.
    expect((await api.post('/v1/exceptions', web, { type: 'retire', date: '2026-11-07', engagement: 'sport', raison: RAISON })).statut).toBe(201);
    expect(jour((await api.get('/v1/engagements', web)).corps, '2026-11-07').engagements).toEqual([]);
  });

  it('mois passé : rien de modifiable ; mois à venir : tout l’est', async () => {
    const octobre = await api.get('/v1/engagements?mois=2026-10', web);
    expect(octobre.corps.jours[0].date).toBe('2026-09-28');
    expect(octobre.corps.jours.filter((j: Jour) => j.date.startsWith('2026-10')).every((j: Jour) => !j.modifiable)).toBe(true);
    const fevrier = await api.get('/v1/engagements?mois=2027-02', web);
    // Février 2027 commence un lundi et finit un dimanche : 4 semaines exactement.
    expect(fevrier.corps.jours).toHaveLength(28);
    expect(fevrier.corps.jours.every((j: Jour) => j.modifiable)).toBe(true);
  });

  it('refuse un mois illisible (400) et un jeton d’appareil', async () => {
    expect((await api.get('/v1/engagements?mois=2026-13', web)).statut).toBe(400);
    expect((await api.get('/v1/engagements?mois=hier', web)).statut).toBe(400);
    expect((await api.get('/v1/engagements', await creerJeton('appareil', 'pc_linux'))).statut).toBe(403);
  });
});
