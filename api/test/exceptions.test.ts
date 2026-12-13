import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { Horloge, MARDI, client, creerJeton, installerConfig, poserTaches, tache } from './aides';

const RAISON = 'Une raison suffisamment longue pour dépasser les cinquante caractères.';
const nombre = async () => (await env.DB.prepare('SELECT COUNT(*) AS n FROM exceptions').first<{ n: number }>())!.n;

describe('exceptions (§3.4)', () => {
  const horloge = Horloge.a(MARDI.matin);
  const api = client(horloge);
  let web: string;

  beforeEach(async () => {
    horloge.regler(MARDI.matin);
    await installerConfig();
    web = await creerJeton('interface', 'web');
  });

  it("l'aperçu calcule le prix sans rien enregistrer", async () => {
    const r = await api.post('/v1/exceptions/prix', web, { type: 'coucher', nuit: '2026-11-03', heure: '22:00', raison: RAISON });
    expect(r.statut).toBe(200);
    expect(r.corps.prix).toMatchObject({
      admissible: true,
      friction: 'raison',
      resserre: false,
      coucher_avant: MARDI.coucher,
      coucher_apres: '2026-11-03T21:00:00Z',
    });
    expect(await nombre()).toBe(0);
  });

  it("avant l'ouverture, desserrer sans raison suffisante est refusé (422), sans écrire", async () => {
    const demande = { type: 'coucher', nuit: '2026-11-03', heure: '22:00' };
    const sans = await api.post('/v1/exceptions', web, demande);
    expect(sans.statut).toBe(422);
    expect(sans.corps).toMatchObject({
      erreur: 'exception_refusee',
      message: "raison d'au moins 50 caractères exigée (0 fournis)",
      prix: { admissible: false, friction: 'raison', friction_manquante: true },
    });
    const courte = await api.post('/v1/exceptions', web, { ...demande, raison: 'trop court' });
    expect(courte.corps.message).toBe("raison d'au moins 50 caractères exigée (10 fournis)");
    expect(await nombre()).toBe(0);
  });

  it("l'enregistrement applique les mêmes règles et écrit la raison ; la journée en tient compte", async () => {
    const r = await api.post('/v1/exceptions', web, { type: 'coucher', nuit: '2026-11-03', heure: '22:00', raison: RAISON });
    expect(r.statut).toBe(201);
    expect(r.corps.id).toMatch(/^e_/);
    expect(r.corps.prix).toMatchObject({ friction: 'raison', friction_manquante: false });
    expect(await env.DB.prepare('SELECT pendant_nuit, raison FROM exceptions').first()).toEqual({ pendant_nuit: 0, raison: RAISON });
    // Sans limite par nuit : une seconde exception avant l'ouverture passe aussi.
    expect((await api.post('/v1/exceptions', web, { type: 'coucher', nuit: '2026-11-03', heure: '22:10', raison: RAISON })).statut).toBe(201);
    expect(await nombre()).toBe(2);
    const statut = await api.get('/v1/statut', web);
    expect(statut.corps.journee.coucher_applique).toBe('2026-11-03T21:10:00Z');
  });

  it('refuse (422) ce que le moteur juge inadmissible, sans écrire', async () => {
    const demande = { type: 'coucher', nuit: '2026-11-03', heure: '23:30', raison: RAISON };
    const apercu = await api.post('/v1/exceptions/prix', web, demande);
    expect(apercu.corps.prix.admissible).toBe(false);
    const r = await api.post('/v1/exceptions', web, demande);
    expect(r.statut).toBe(422);
    expect(r.corps).toMatchObject({ erreur: 'exception_refusee', prix: { admissible: false } });
    expect(await nombre()).toBe(0);
  });

  it("après l'ouverture : raison exigée (plus de phrase), chaque report journalisé en décision de nuit (02/12)", async () => {
    horloge.regler('2026-11-03T19:00:00Z');
    const demande = { type: 'coucher', nuit: '2026-11-03', heure: '22:00' };
    const sans = await api.post('/v1/exceptions', web, demande);
    expect(sans.statut).toBe(422);
    expect(sans.corps).toMatchObject({ erreur: 'exception_refusee', prix: { friction: 'raison', friction_manquante: true } });
    // Un ancien client qui envoie encore la phrase n'est pas refusé.
    const avec = await api.post('/v1/exceptions', web, { ...demande, raison: RAISON, phrase: 'JE NE PEUX PAS DECALER' });
    expect(avec.statut).toBe(201);
    expect(avec.corps.prix).toMatchObject({ friction: 'raison', nuit_decision: '2026-11-03' });
    horloge.regler('2026-11-03T19:30:00Z');
    const encore = await api.post('/v1/exceptions', web, { ...demande, heure: '22:15', raison: RAISON });
    expect(encore.statut).toBe(201);
    const lignes = await env.DB.prepare('SELECT pendant_nuit, nuit_decision, raison, jour FROM exceptions ORDER BY cree_le').all();
    expect(lignes.results).toEqual([
      { pendant_nuit: 1, nuit_decision: '2026-11-03', raison: RAISON, jour: '2026-11-03' },
      { pendant_nuit: 1, nuit_decision: '2026-11-03', raison: RAISON, jour: '2026-11-03' },
    ]);
    const statut = await api.get('/v1/statut', web);
    expect(statut.corps.journee.coucher_applique).toBe('2026-11-03T21:15:00Z');
    expect(statut.corps.reports_coucher_semaine).toMatchObject({ debut: '2026-11-01', fin: '2026-11-07', nombre: 2, alerte: false });
    // Verrou posé (22:15) : plus de réouverture.
    horloge.regler('2026-11-03T21:20:00Z');
    const tard = await api.post('/v1/exceptions', web, { ...demande, heure: '23:00', raison: RAISON });
    expect(tard.statut).toBe(422);
    expect(tard.corps.message).toBe('la nuit a commencé à 22:15 : le verrou est posé, le coucher ne recule plus');
  });

  it('resserrer est toujours permis, même la nuit ; « je vais dormir » prend l’heure du serveur', async () => {
    horloge.regler('2026-11-03T19:10:00Z');
    const r = await api.post('/v1/exceptions', web, { type: 'avancer_coucher', a: '2030-01-01T00:00:00Z' });
    expect(r.statut).toBe(201);
    expect(r.corps.demande).toEqual({ type: 'avancer_coucher', nuit: '2026-11-03', a: '2026-11-03T19:10:00Z' });
    expect(r.corps.prix).toMatchObject({ resserre: true, friction: 'aucune' });
  });

  it('valide la forme de la demande (400)', async () => {
    expect((await api.post('/v1/exceptions/prix', web, { type: 'inconnu' })).statut).toBe(400);
    expect((await api.post('/v1/exceptions/prix', web, { type: 'coucher', nuit: '03/11/2026', heure: '22:00' })).statut).toBe(400);
    expect((await api.post('/v1/exceptions/prix', web, { type: 'ajoute', date: '2026-11-04', libelle: '   ' })).statut).toBe(400);
    expect((await api.post('/v1/exceptions/prix', web, { type: 'ajoute', date: '2026-11-04', libelle: 'x', heure: '08:00', obligatoire: 'non' })).statut).toBe(400);
    expect((await api.post('/v1/exceptions/prix', web, { type: 'decale', date: '2026-11-04', engagement: 'sport', heure: '07:00', preparation_min: -1 })).statut).toBe(400);
  });

  it('ajout facultatif : le retirer ensuite est libre', async () => {
    await api.post('/v1/exceptions', web, { type: 'ajoute', date: '2026-11-04', libelle: 'Dentiste', heure: '08:00', obligatoire: false });
    const r = await api.post('/v1/exceptions/prix', web, { type: 'retire', date: '2026-11-04', engagement: 'Dentiste' });
    expect(r.corps.demande).toEqual({ type: 'retire', date: '2026-11-04', engagement: 'Dentiste' });
    expect(r.corps.prix).toMatchObject({ admissible: true, friction: 'aucune' });
  });

  it('décaler avec une préparation : renvoyée en preparation_min', async () => {
    const r = await api.post('/v1/exceptions/prix', web, { type: 'decale', date: '2026-11-04', engagement: 'sport', heure: '05:30', preparation_min: 10 });
    expect(r.corps.demande).toEqual({ type: 'decale', date: '2026-11-04', engagement: 'sport', heure: '05:30', preparation_min: 10 });
    // 12/12 : l'heure d'un engagement obligatoire ne change pas sans raison, même vers plus tôt.
    expect(r.corps.prix).toMatchObject({ admissible: false, resserre: true, friction: 'raison', friction_manquante: true });
    const avec = await api.post('/v1/exceptions/prix', web, { type: 'decale', date: '2026-11-04', engagement: 'sport', heure: '05:30', preparation_min: 10, raison: RAISON });
    expect(avec.corps.prix).toMatchObject({ admissible: true, resserre: true, friction: 'raison' });
  });

  it('retirer un engagement : le lever du lendemain recule', async () => {
    const r = await api.post('/v1/exceptions/prix', web, { type: 'retire', date: '2026-11-04', engagement: 'sport', raison: RAISON });
    expect(r.corps.prix).toMatchObject({ admissible: true, friction: 'raison', lever_avant: '2026-11-04T04:30:00Z', lever_apres: '2026-11-04T05:30:00Z' });
  });
});

// ─── Revue du 01/11 ──────────────────────────────────────────────────────────────────────────

describe('exceptions — revue du 01/11', () => {
  const horloge = Horloge.a('2026-11-02T22:00:00Z'); // lundi 23:00 Paris, NIGHT_LOCK
  const api = client(horloge);
  let web: string;
  let pc: string;

  beforeEach(async () => {
    horloge.regler('2026-11-02T22:00:00Z');
    await installerConfig();
    web = await creerJeton('interface', 'web');
    pc = await creerJeton('appareil', 'pc_linux', 'pc_linux');
  });

  it('un engagement « 00:00 + 600 min » ne sort pas du NIGHT_LOCK (préparation bornée, réveil ≥ plancher)', async () => {
    const leurre = { type: 'ajoute', date: '2026-11-03', libelle: 'leurre', heure: '00:00', preparation_min: 600, obligatoire: false };
    expect((await api.post('/v1/exceptions', web, leurre)).statut).toBe(400);
    const r = await api.post('/v1/exceptions', web, { ...leurre, preparation_min: 240 });
    expect(r.statut).toBe(422);
    expect(r.corps.message).toBe('réveil à 20:00 (la veille), avant le lever plancher de 04:30');
    expect(await nombre()).toBe(0);
    const p = await api.get('/v1/planning', pc);
    expect(p.corps.segments[0]).toMatchObject({ mode: 'NIGHT_LOCK', fin: '2026-11-03T05:30:00Z' });
  });

  it('plancher de 6 h seulement si une P1/P2 du jour est faite (02/12)', async () => {
    horloge.regler('2026-11-03T19:00:00Z'); // soirée ouverte ; lever mercredi 05:30 : 22:45 = 6 h 45
    await poserTaches([tache({ id: 'a' })]);
    const demande = { type: 'coucher', nuit: '2026-11-03', heure: '22:45', raison: RAISON };
    const refus = await api.post('/v1/exceptions/prix', web, demande);
    expect(refus.corps.prix).toMatchObject({ admissible: false, motif_refus: 'sommeil prévu 6h45, sous le minimum (aucune tâche P1/P2 faite : pas de plancher de nuit) de 7h00' });
    await poserTaches([tache({ id: 'a', terminee: true, termineeLe: '2026-11-03T12:00:00Z' })], '2026-11-03T12:00:01Z');
    expect((await api.post('/v1/exceptions', web, demande)).statut).toBe(201);
  });

  it('deux reports simultanés : tous deux journalisés, plus d\'index unique (migration 0007)', async () => {
    horloge.regler('2026-11-02T20:00:00Z');
    const rs = await Promise.all([
      api.post('/v1/exceptions', web, { type: 'coucher', nuit: '2026-11-02', heure: '23:15', raison: RAISON }),
      api.post('/v1/exceptions', web, { type: 'coucher', nuit: '2026-11-02', heure: '22:45', raison: RAISON }),
    ]);
    expect(rs.map((r) => r.statut)).toEqual([201, 201]);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM exceptions WHERE pendant_nuit = 1').first<{ n: number }>();
    expect(n!.n).toBe(2);
  });

  it('au-delà de 2 reports dans la semaine : alerte pour le bilan', async () => {
    horloge.regler('2026-11-03T10:00:00Z');
    for (const heure of ['21:45', '22:00', '22:15']) {
      expect((await api.post('/v1/exceptions', web, { type: 'coucher', nuit: '2026-11-03', heure, raison: RAISON })).statut).toBe(201);
    }
    // Avancer le coucher n'est pas un report.
    expect((await api.post('/v1/exceptions', web, { type: 'coucher', nuit: '2026-11-03', heure: '21:30' })).statut).toBe(201);
    const s = (await api.get('/v1/statut', web)).corps.reports_coucher_semaine;
    expect(s).toMatchObject({ nombre: 3, alerte: true });
    expect(s.reports[0]).toEqual({ nuit: '2026-11-03', le: '2026-11-03T10:00:00Z', avant: MARDI.coucher, apres: '2026-11-03T20:45:00Z', raison: RAISON });
  });

  it('engagement retiré pendant la nuit : admis, le verrou reste (coucher figé, 02/12)', async () => {
    horloge.regler('2026-11-02T22:00:00Z'); // lundi 23:00 Paris, nuit commencée à 22:30
    const r = await api.post('/v1/exceptions', web, { type: 'retire', date: '2026-11-03', engagement: 'travail', raison: RAISON });
    expect(r.statut).toBe(201);
    expect(r.corps.prix).toMatchObject({ coucher_fige: { nuit: '2026-11-02', a: '2026-11-02T21:30:00Z' }, coucher_apres: '2026-11-02T21:30:00Z' });
    const lignes = await env.DB.prepare('SELECT type, jour FROM exceptions ORDER BY rowid').all();
    expect(lignes.results).toEqual([
      { type: 'retire', jour: '2026-11-03' },
      { type: 'avancer_coucher', jour: '2026-11-02' },
    ]);
    const statut = await api.get('/v1/statut', web);
    expect(statut.corps.phase).toBe('nuit');
    expect(statut.corps.journee.coucher_applique).toBe('2026-11-02T21:30:00Z');
  });

  it('retirer un engagement la nuit ne consomme pas la décision de nuit (04/11)', async () => {
    horloge.regler('2026-11-02T20:00:00Z'); // lundi 21:00 Paris, soirée ouverte
    const r = await api.post('/v1/exceptions', web, { type: 'retire', date: '2026-11-03', engagement: 'travail', raison: RAISON });
    expect(r.statut).toBe(201);
    expect(r.corps.prix).toMatchObject({ friction: 'raison', nuit_decision: null });
    const ligne = await env.DB.prepare('SELECT jour, pendant_nuit, nuit_decision FROM exceptions').first();
    expect(ligne).toEqual({ jour: '2026-11-03', pendant_nuit: 0, nuit_decision: null });
    const statut = await api.get('/v1/statut', web);
    expect(statut.corps.journee.decision_de_nuit_prise).toBe(false);
  });
});

describe('changer un engagement le jour même (02/12)', () => {
  // Mercredi 04/11 (Paris, UTC+1) : sport 06:00 (réveil 05:30), travail réveil 06:30 ; lever 05:30.
  const horloge = Horloge.a('2026-11-04T04:40:00Z'); // 05:40, levé
  const api = client(horloge);
  let web: string;

  beforeEach(async () => {
    horloge.regler('2026-11-04T04:40:00Z');
    await installerConfig();
    web = await creerJeton('interface', 'web');
  });

  it('avant son heure : retiré avec une raison ; la journée garde son lever ; statut à jour', async () => {
    const avant = await api.get('/v1/statut', web);
    expect(avant.corps.engagements_du_jour.map((e: { id: string }) => e.id)).toEqual(['sport', 'travail']);
    const sans = await api.post('/v1/exceptions', web, { type: 'retire', date: '2026-11-04', engagement: 'sport' });
    expect(sans.statut).toBe(422);
    expect(sans.corps.prix).toMatchObject({ friction: 'raison', friction_manquante: true });
    const r = await api.post('/v1/exceptions', web, { type: 'retire', date: '2026-11-04', engagement: 'sport', raison: RAISON });
    expect(r.statut).toBe(201);
    const apres = await api.get('/v1/statut', web);
    expect(apres.corps.journee).toMatchObject({ date: '2026-11-04', lever: '2026-11-04T04:30:00Z', coucher_applique: avant.corps.journee.coucher_applique });
    expect(apres.corps.engagements_du_jour.map((e: { id: string }) => e.id)).toEqual(['travail']);
    expect(apres.corps.engagements_verifies).toContainEqual({ date: '2026-11-04', engagement: 'sport', nom: 'Sport', statut: 'saute_declare' });
  });

  it('heure passée : 422, engagement manqué, rien d\'enregistré', async () => {
    horloge.regler('2026-11-04T05:05:00Z');
    const r = await api.post('/v1/exceptions', web, { type: 'retire', date: '2026-11-04', engagement: 'sport', raison: RAISON });
    expect(r.statut).toBe(422);
    expect(r.corps.message).toBe('« Sport » était à 06:00 : heure passée, engagement manqué');
    expect(await nombre()).toBe(0);
  });
});
