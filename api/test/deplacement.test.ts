import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { client, creerJeton, Horloge, installerConfig, MARDI, sourcesActives } from './aides';

const RAISON = 'La salle est fermée mercredi pour travaux, je reporte la séance à samedi matin.';
const nombre = async () => (await env.DB.prepare('SELECT COUNT(*) AS n FROM exceptions').first<{ n: number }>())!.n;

interface Jour {
  date: string;
  engagements: { id: string; etat: string; deplace_de: string | null; heure: string | null }[];
}

// Exemple (Europe/Paris) : sport lun/mer/ven à 06:00 (préparation 30 min, obligatoire, vérifié par
// une séance) ; travail du lundi au vendredi. Mardi 3 novembre 2026, 11:00 locale.
describe('déplacer un engagement (12/12)', () => {
  const horloge = Horloge.a(MARDI.matin);
  const api = client(horloge);
  let web: string;
  beforeEach(async () => {
    horloge.regler(MARDI.matin);
    await installerConfig();
    web = await creerJeton('interface', 'web');
    // La séance du lundi est faite : seule celle du mercredi est en jeu.
    await env.DB.prepare(
      `INSERT INTO mesures (utilisateur, type, source, cle, debut, fin, valeur, recu_le) VALUES
       ('alice', 'seance', 'hevy', 'a', '2026-11-02T05:10:00Z', '2026-11-02T06:10:00Z', 60, '2026-11-02T07:00:00Z')`,
    ).run();
    // Hevy synchronise jusqu'au dimanche : une séance manquée se juge « sautée ».
    await sourcesActives('2026-11-08T09:00:00Z');
  });
  const deplacement = { type: 'deplace', date: '2026-11-04', vers: '2026-11-07', engagement: 'sport', heure: '09:00' };
  const jour = async (date: string) => ((await api.get('/v1/engagements', web)).corps.jours as Jour[]).find((j) => j.date === date)!;

  it("l'aperçu donne le prix du retrait puis celui de l'ajout, sans rien écrire", async () => {
    const r = await api.post('/v1/exceptions/prix', web, deplacement);
    expect(r.statut).toBe(200);
    expect(r.corps.demande).toEqual({ type: 'retire', date: '2026-11-04', engagement: 'sport', vers: '2026-11-07' });
    expect(r.corps.demande_ajout).toEqual({ type: 'ajoute', date: '2026-11-07', libelle: 'sport', de: '2026-11-04', heure: '09:00', preparation_min: 30 });
    // Retirer le sport du mercredi recule le lever (05:30 → 06:30) : une raison est demandée.
    expect(r.corps.prix).toMatchObject({ admissible: false, friction: 'raison', friction_manquante: true, lever_avant: '2026-11-04T04:30:00Z', lever_apres: '2026-11-04T05:30:00Z' });
    // L'ajouter au samedi avance le lever de ce jour-là : plus strict, donc libre.
    expect(r.corps.prix_ajout).toMatchObject({ admissible: true, friction: 'aucune', resserre: true });
    expect(await nombre()).toBe(0);
  });

  it('sans raison : refusé, rien n’est écrit ; avec : les deux exceptions sont écrites ensemble', async () => {
    const sans = await api.post('/v1/exceptions', web, deplacement);
    expect(sans.statut).toBe(422);
    expect(await nombre()).toBe(0);

    const avec = await api.post('/v1/exceptions', web, { ...deplacement, raison: RAISON });
    expect(avec.statut).toBe(201);
    expect(avec.corps.id).toMatch(/^e_/);
    expect(avec.corps.id_ajout).toMatch(/^e_/);
    const lignes = await env.DB.prepare('SELECT jour, type, raison, details FROM exceptions ORDER BY rowid').all<{ jour: string; type: string; raison: string; details: string }>();
    expect(lignes.results.map((l) => [l.jour, l.type, l.raison])).toEqual([
      ['2026-11-04', 'retire', RAISON],
      ['2026-11-07', 'ajoute', RAISON],
    ]);
    expect(JSON.parse(lignes.results[0]!.details)).toMatchObject({ vers: '2026-11-07' });
    expect(JSON.parse(lignes.results[1]!.details)).toMatchObject({ de: '2026-11-04', libelle: 'sport', heure: '09:00', preparationMin: 30 });
  });

  it('déplacé : absent de son jour d’origine (ni retiré, ni sauté), dû à son jour d’arrivée', async () => {
    await api.post('/v1/exceptions', web, { ...deplacement, raison: RAISON });
    expect((await jour('2026-11-04')).engagements.map((e) => e.id)).toEqual(['travail']);
    expect((await jour('2026-11-07')).engagements).toMatchObject([{ id: 'sport', nom: 'Sport', etat: 'a_faire', deplace_de: '2026-11-04', heure: '2026-11-07T08:00:00Z', origine: 'exception' }]);
    // Le tableau de bord ne compte pas de séance sautée.
    const statut = await api.get('/v1/statut', web);
    expect(statut.corps.sautes_semaine).toBe(0);
    expect(statut.corps.engagements_verifies.filter((e: { date: string }) => e.date === '2026-11-04')).toEqual([]);
    // Une fois le samedi passé sans séance : c'est là qu'elle est sautée.
    horloge.regler('2026-11-08T10:00:00Z');
    expect((await jour('2026-11-07')).engagements).toMatchObject([{ id: 'sport', etat: 'saute_non_declare' }]);
    expect((await jour('2026-11-04')).engagements.map((e) => e.id)).toEqual(['travail']);
  });

  it('refuse le même jour, un jour qui a déjà l’engagement, et un engagement absent', async () => {
    expect((await api.post('/v1/exceptions/prix', web, { ...deplacement, vers: '2026-11-04' })).statut).toBe(400);
    const deja = await api.post('/v1/exceptions/prix', web, { ...deplacement, vers: '2026-11-06' });
    expect(deja.statut).toBe(400);
    expect(deja.corps.message).toBe('« Sport » est déjà prévu le 6 nov.');
    // Le jeudi n'a pas de sport : le moteur refuse le retrait, rien n'est écrit.
    const absent = await api.post('/v1/exceptions', web, { ...deplacement, date: '2026-11-05', raison: RAISON });
    expect(absent.statut).toBe(422);
    expect(await nombre()).toBe(0);
  });

  it('ajout refusé : le retrait n’est pas écrit non plus', async () => {
    // 00:10 : le réveil tomberait la veille au soir, le moteur refuse l'ajout.
    const demande = { ...deplacement, heure: '00:10', raison: RAISON };
    const apercu = await api.post('/v1/exceptions/prix', web, demande);
    expect(apercu.corps.prix.admissible).toBe(true);
    expect(apercu.corps.prix_ajout.admissible).toBe(false);
    const r = await api.post('/v1/exceptions', web, demande);
    expect(r.statut).toBe(422);
    expect(r.corps.prix_ajout.admissible).toBe(false);
    expect(await nombre()).toBe(0);
  });
});

describe('ajouter un engagement sans heure (12/12)', () => {
  const horloge = Horloge.a(MARDI.matin);
  const api = client(horloge);
  beforeEach(async () => {
    horloge.regler(MARDI.matin);
    await installerConfig();
  });

  it('accepté pour un engagement de la configuration comme pour un libellé libre : il est dû dans la journée', async () => {
    const web = await creerJeton('interface', 'web');
    expect((await api.post('/v1/exceptions', web, { type: 'ajoute', date: '2026-11-07', libelle: 'travail' })).statut).toBe(201);
    const libre = await api.post('/v1/exceptions', web, { type: 'ajoute', date: '2026-11-07', libelle: '  Appeler mamie ' });
    expect(libre.statut).toBe(201);
    expect(libre.corps.demande).toEqual({ type: 'ajoute', date: '2026-11-07', libelle: 'Appeler mamie' });
    expect(await nombre()).toBe(2);
  });
});
