import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { client, creerJeton, Horloge, installerConfig, MARDI, sourcesActives } from './aides';

const RAISON = 'Le club de lecture change de jour à partir de la semaine prochaine, je l’arrête ici.';

interface Engagement {
  id: string;
  nom: string;
  etat: string;
  heure: string | null;
  repete: { depuis: string; jours: string[]; jusqu: string | null } | null;
  suivi: { mesure: string; etiquette: string | null } | null;
}
interface Jour {
  date: string;
  engagements: Engagement[];
}

// Mardi 3 nov. 2026, 11:00 à Paris. Lecture : sans heure, chaque mardi et jeudi, prouvée par une
// tâche Todoist cochée qui porte l'étiquette « lecture ».
describe('engagement répété créé hors de la configuration (12/12)', () => {
  const horloge = Horloge.a(MARDI.matin);
  const api = client(horloge);
  let web: string;
  const LECTURE = { type: 'ajoute', date: '2026-11-03', libelle: 'Lecture', repete: { jours: ['jeu', 'mar'] }, verification: { mesure: 'coche', etiquette: 'lecture' } };
  beforeEach(async () => {
    horloge.regler(MARDI.matin);
    await installerConfig();
    web = await creerJeton('interface', 'web');
  });
  const mois = async (m?: string) => (await api.get(`/v1/engagements${m ? `?mois=${m}` : ''}`, web)).corps as { jours: Jour[] };
  const lecture = (corps: { jours: Jour[] }, date: string) => corps.jours.find((j) => j.date === date)!.engagements.find((e) => e.id === 'Lecture');

  it('créé : dû chaque mardi et jeudi, avec sa règle et sa preuve', async () => {
    const r = await api.post('/v1/exceptions', web, LECTURE);
    expect(r.statut).toBe(201);
    // Les jours sont rangés dans l'ordre de la semaine.
    expect(r.corps.demande).toEqual({ ...LECTURE, repete: { jours: ['mar', 'jeu'] } });
    const novembre = await mois();
    expect(lecture(novembre, '2026-11-03')).toMatchObject({
      nom: 'Lecture',
      heure: null,
      etat: 'a_faire',
      repete: { depuis: '2026-11-03', jours: ['mar', 'jeu'], jusqu: null },
      suivi: { mesure: 'coche', etiquette: 'lecture' },
    });
    expect(lecture(novembre, '2026-11-04')).toBeUndefined();
    expect(lecture(novembre, '2026-11-05')).toMatchObject({ etat: 'a_faire' });
    expect(lecture(novembre, '2026-11-26')).toBeDefined();
    // Le statut du jour le compte parmi les engagements d'aujourd'hui.
    const statut = (await api.get('/v1/statut', web)).corps;
    expect(statut.engagements_du_jour.map((e: { id: string }) => e.id)).toContain('Lecture');
  });

  it('la date donnée n’est pas un jour de la règle : il commence au premier jour qui en fait partie', async () => {
    const r = await api.post('/v1/exceptions', web, { ...LECTURE, date: '2026-11-04' });
    expect(r.corps.demande.date).toBe('2026-11-05');
    expect(lecture(await mois(), '2026-11-05')).toBeDefined();
  });

  it('fait le jour où une tâche portant son étiquette est cochée ; sauté sinon', async () => {
    await api.post('/v1/exceptions', web, LECTURE);
    await env.DB.prepare(
      `INSERT INTO mesures (utilisateur, type, source, cle, debut, fin, valeur, details, recu_le)
       VALUES ('alice', 'coche', 'todoist', 't1@2026-11-03T16:00:00Z', '2026-11-03T16:00:00Z', NULL, NULL, '{"etiquettes":["lecture"]}', '2026-11-03T16:01:00Z')`,
    ).run();
    horloge.regler('2026-11-06T10:00:00Z');
    // Todoist n'a pas synchronisé depuis mardi : le jeudi sans coche n'est pas « sauté ».
    await env.DB.prepare(`INSERT INTO cache_todoist (utilisateur, cle, valeur, maj_le) VALUES ('alice', 'synchro_todoist', ?, ?)`)
      .bind(JSON.stringify({ tentee_le: '2026-11-06T09:00:00Z', reussie_le: '2026-11-03T17:00:00Z', erreur: 'todoist_indisponible' }), '2026-11-06T09:00:00Z')
      .run();
    expect(lecture(await mois(), '2026-11-05')?.etat).toBe('connecteur_inactif');
    // Synchronisé ce matin : il l'est.
    await env.DB.prepare(`UPDATE cache_todoist SET valeur = ? WHERE utilisateur = 'alice' AND cle = 'synchro_todoist'`)
      .bind(JSON.stringify({ tentee_le: '2026-11-06T09:00:00Z', reussie_le: '2026-11-06T09:00:00Z', erreur: null }))
      .run();
    const novembre = await mois();
    expect(lecture(novembre, '2026-11-03')?.etat).toBe('fait');
    expect(lecture(novembre, '2026-11-05')?.etat).toBe('saute_non_declare');
  });

  it('13/12 — chaque étiquette a son début de suivi ; une ligne de correction peut le déclarer sans valoir une coche', async () => {
    await api.post('/v1/exceptions', web, LECTURE); // mardi et jeudi, dès le mardi 3
    const inserer = (cle: string, debut: string, details: string) =>
      env.DB.prepare(`INSERT INTO mesures (utilisateur, type, source, cle, debut, fin, valeur, details, recu_le) VALUES ('alice', 'coche', 'todoist', ?, ?, NULL, NULL, ?, ?)`).bind(cle, debut, details, debut).run();
    // Une autre étiquette est suivie depuis le 2 ; « lecture » n'a sa première coche que le jeudi 5.
    await inserer('a@1', '2026-11-02T08:00:00Z', '{"etiquettes":["maths"]}');
    await inserer('b@1', '2026-11-05T16:00:00Z', '{"etiquettes":["lecture"]}');
    horloge.regler('2026-11-06T10:00:00Z');
    await env.DB.prepare(`INSERT INTO cache_todoist (utilisateur, cle, valeur, maj_le) VALUES ('alice', 'synchro_todoist', ?, ?)`)
      .bind(JSON.stringify({ tentee_le: '2026-11-06T09:00:00Z', reussie_le: '2026-11-06T09:00:00Z', erreur: null }), '2026-11-06T09:00:00Z')
      .run();
    // Le mardi 3 est d'avant la première coche « lecture » : pas jugé, malgré la coche « maths » du 2.
    expect(lecture(await mois(), '2026-11-03')?.etat).toBe('passe');
    // Correction : le suivi de « lecture » commence le 3, sans coche ce jour-là : il est sauté.
    await inserer('correction:lecture', '2026-11-02T23:00:00Z', '{"etiquettes":[],"suivi_depuis":["lecture"]}');
    const novembre = await mois();
    expect(lecture(novembre, '2026-11-03')?.etat).toBe('saute_non_declare');
    expect(lecture(novembre, '2026-11-05')?.etat).toBe('fait');
  });

  it('des semaines plus tard, la répétition vaut toujours (elle est relue quel que soit son âge)', async () => {
    await api.post('/v1/exceptions', web, LECTURE);
    horloge.regler('2026-12-08T10:00:00Z'); // mardi, 5 semaines après
    const decembre = await mois();
    expect(lecture(decembre, '2026-12-08')).toMatchObject({ etat: 'a_faire', repete: { depuis: '2026-11-03' } });
    expect(lecture(decembre, '2026-12-31')).toBeDefined();
    const statut = (await api.get('/v1/statut', web)).corps;
    expect(statut.engagements_du_jour.map((e: { id: string }) => e.id)).toContain('Lecture');
    // Le mois de sa création se relit aussi depuis décembre.
    expect(lecture(await mois('2026-11'), '2026-11-05')).toBeDefined();
  });

  it('« jusqu’au » : dernier jour dû', async () => {
    await api.post('/v1/exceptions', web, { ...LECTURE, repete: { jours: ['mar', 'jeu'], jusqu: '2026-11-10' } });
    const novembre = await mois();
    expect(lecture(novembre, '2026-11-10')).toMatchObject({ repete: { jusqu: '2026-11-10' } });
    expect(lecture(novembre, '2026-11-12')).toBeUndefined();
  });

  it('arrêter : une raison pour un engagement obligatoire ; les jours d’avant gardent leur histoire', async () => {
    await api.post('/v1/exceptions', web, LECTURE);
    const arret = { type: 'arrete', date: '2026-11-10', engagement: 'Lecture' };
    const sans = await api.post('/v1/exceptions/prix', web, arret);
    expect(sans.corps.demande).toEqual(arret);
    expect(sans.corps.prix).toMatchObject({ admissible: false, friction: 'raison', friction_manquante: true });
    expect((await api.post('/v1/exceptions', web, arret)).statut).toBe(422);
    expect((await api.post('/v1/exceptions', web, { ...arret, raison: RAISON })).statut).toBe(201);
    const novembre = await mois();
    expect(lecture(novembre, '2026-11-05')).toBeDefined();
    expect(lecture(novembre, '2026-11-10')).toBeUndefined();
    expect(lecture(novembre, '2026-11-26')).toBeUndefined();
    // Un mois plus tard, l'arrêt vaut toujours.
    horloge.regler('2026-12-08T10:00:00Z');
    expect(lecture(await mois(), '2026-12-08')).toBeUndefined();
  });

  it('changer l’heure pour ce jour et les suivants : une seule opération, les jours d’avant gardent l’ancienne', async () => {
    const natation = { type: 'ajoute', date: '2026-11-03', libelle: 'Natation', heure: '18:00', preparation_min: 30, repete: { jours: ['mar', 'jeu'] } };
    expect((await api.post('/v1/exceptions', web, natation)).statut).toBe(201);
    const suite = { type: 'decale_suite', date: '2026-11-10', engagement: 'Natation', heure: '19:30' };
    const apercu = await api.post('/v1/exceptions/prix', web, suite);
    expect(apercu.corps.demande).toEqual({ type: 'arrete', date: '2026-11-10', engagement: 'Natation' });
    // La reprise garde la règle, la préparation et le caractère obligatoire.
    expect(apercu.corps.demande_ajout).toEqual({ type: 'ajoute', date: '2026-11-10', libelle: 'Natation', heure: '19:30', preparation_min: 30, repete: { jours: ['mar', 'jeu'] } });
    // Obligatoire : une raison, comme pour tout changement d'heure.
    expect(apercu.corps.prix).toMatchObject({ friction: 'raison', friction_manquante: true });
    expect((await api.post('/v1/exceptions', web, suite)).statut).toBe(422);
    expect(lecture(await mois(), '2026-11-10')).toBeUndefined();
    const r = await api.post('/v1/exceptions', web, { ...suite, raison: RAISON });
    expect(r.statut).toBe(201);
    const heureDe = async (date: string) => (await mois()).jours.find((j) => j.date === date)!.engagements.find((e) => e.id === 'Natation')?.heure;
    expect(await heureDe('2026-11-05')).toBe('2026-11-05T17:00:00Z'); // 18:00 à Paris
    expect(await heureDe('2026-11-10')).toBe('2026-11-10T18:30:00Z'); // 19:30
    expect(await heureDe('2026-11-26')).toBe('2026-11-26T18:30:00Z');
    // Sans heure : la suite est due dans la journée.
    expect((await api.post('/v1/exceptions', web, { type: 'decale_suite', date: '2026-11-17', engagement: 'Natation', raison: RAISON })).statut).toBe(201);
    expect(await heureDe('2026-11-12')).toBe('2026-11-12T18:30:00Z');
    expect(await heureDe('2026-11-17')).toBeNull();
  });

  it('un engagement de la configuration, ou qui ne se répète pas, ne change pas « pour la suite »', async () => {
    const r = await api.post('/v1/exceptions/prix', web, { type: 'decale_suite', date: '2026-11-04', engagement: 'sport', heure: '07:00' });
    expect(r.statut).toBe(400);
    expect(r.corps.message).toContain('ne se répète pas le 4 nov.');
  });

  it('un engagement de la configuration ne s’arrête pas depuis l’API', async () => {
    const r = await api.post('/v1/exceptions/prix', web, { type: 'arrete', date: '2026-11-04', engagement: 'sport', raison: RAISON });
    expect(r.corps.prix).toMatchObject({ admissible: false, motif_refus: '« Sport » ne se répète pas à partir du 4 nov.' });
  });

  it('retirer une occurrence : elle reste affichée « retirée », les autres ne bougent pas', async () => {
    await sourcesActives(MARDI.matin);
    await api.post('/v1/exceptions', web, LECTURE);
    expect((await api.post('/v1/exceptions', web, { type: 'retire', date: '2026-11-05', engagement: 'Lecture', raison: RAISON })).statut).toBe(201);
    const novembre = await mois();
    expect(lecture(novembre, '2026-11-05')).toMatchObject({ etat: 'saute_declare', repete: { depuis: '2026-11-03' }, suivi: { mesure: 'coche', etiquette: 'lecture' } });
    expect(lecture(novembre, '2026-11-10')?.etat).toBe('a_faire');
  });

  it('refuse une règle ou une preuve mal formée (400)', async () => {
    const prix = (corps: object) => api.post('/v1/exceptions/prix', web, { ...LECTURE, ...corps });
    expect((await prix({ repete: { jours: [] } })).statut).toBe(400);
    expect((await prix({ repete: { jours: ['mardi'] } })).statut).toBe(400);
    expect((await prix({ repete: { jours: ['mar'], jusqu: '10/11/2026' } })).statut).toBe(400);
    expect((await prix({ verification: { mesure: 'coche' } })).statut).toBe(400);
    expect((await prix({ verification: { mesure: 'seance', etiquette: 'salle' } })).statut).toBe(400);
    expect((await prix({ verification: { mesure: 'inconnue' } })).statut).toBe(400);
    // La preuve d'un engagement de la configuration reste celle de la configuration.
    expect((await prix({ libelle: 'sport', date: '2026-11-05', repete: undefined })).statut).toBe(400);
    // La règle finit avant de commencer : jugé par le moteur, pas une erreur de forme.
    const finie = await prix({ repete: { jours: ['mar'], jusqu: '2026-11-01' } });
    expect(finie.corps.prix).toMatchObject({ admissible: false, motif_refus: 'la répétition finit avant de commencer' });
  });
});
