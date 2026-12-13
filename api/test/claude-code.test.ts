// 13/12 : activité de Claude Code envoyée par le collecteur local, et son usage par semaine.
import { beforeEach, describe, expect, it } from 'vitest';
import { dureeReunie, nomDuDossier } from '../src/claude-code';
import { Horloge, client, creerJeton, installerConfig } from './aides';

// Mercredi 4 nov. 2026, 18:00 à Paris (UTC+1). Semaine du lundi 2.
const MERCREDI_SOIR = '2026-11-04T17:00:00Z';
const i = (conversation: string, debut: string, fin: string, messages = 1, dossier = '/home/a/Documents/conversations/focus', profil = 'perso') => ({ conversation, profil, dossier, debut, fin, messages });

describe('activité de Claude Code', () => {
  const horloge = Horloge.a(MERCREDI_SOIR);
  const api = client(horloge);
  let web: string;
  let pc: string;

  beforeEach(async () => {
    horloge.regler(MERCREDI_SOIR);
    await installerConfig();
    web = await creerJeton('interface', 'web');
    pc = await creerJeton('appareil', 'pc_linux');
  });

  it('réunit les conversations parallèles, coupe à minuit local, compte par dossier et par compte', async () => {
    const envoi = await api.post('/v1/claude-code/activite', pc, {
      intervalles: [
        i('a', '2026-11-03T09:00:00Z', '2026-11-03T10:00:00Z', 4),
        // En même temps, dans un autre dossier et sur un autre compte : la demi-heure commune compte une fois.
        i('b', '2026-11-03T09:30:00Z', '2026-11-03T10:30:00Z', 2, '/home/a/site', 'travail'),
        // À cheval sur minuit à Paris (23:00Z = minuit) : 30 min mardi, 30 min mercredi.
        i('c', '2026-11-03T22:30:00Z', '2026-11-03T23:30:00Z', 1),
        // La semaine d'avant : hors de la semaine demandée.
        i('d', '2026-10-28T09:00:00Z', '2026-10-28T09:10:00Z', 1),
      ],
    });
    expect(envoi.statut).toBe(200);
    expect(envoi.corps).toEqual({ recus: 4, ecrits: 4 });
    const u = (await api.get('/v1/claude-code/usage', web)).corps;
    expect(u).toMatchObject({ debut: '2026-11-02', fin: '2026-11-08', aujourdhui: '2026-11-04', precedente_consultable: true });
    // Mardi : 09:00 → 10:31 (réunion, une minute de queue) + 23:30 → minuit ; mercredi : minuit → 00:31.
    expect(u.jours.map((j: { minutes: number }) => j.minutes)).toEqual([0, 121, 31, 0, 0, 0, 0]);
    expect(u.jours[1].messages).toBe(7);
    expect(u.total_min).toBe(152);
    expect(u.par_dossier).toEqual([{ nom: 'conversations/focus', minutes: 122 }, { nom: 'a/site', minutes: 61 }]);
    expect(u.par_profil).toEqual([{ nom: 'perso', minutes: 122 }, { nom: 'travail', minutes: 61 }]);
    // La semaine d'avant se lit par son lundi ; elle n'a rien avant elle.
    const avant = (await api.get('/v1/claude-code/usage?debut=2026-10-26', web)).corps;
    expect(avant).toMatchObject({ total_min: 11, precedente_consultable: false });
  });

  it('idempotent : renvoyer ne double rien ; une conversation qui continue allonge son intervalle', async () => {
    const un = [i('a', '2026-11-04T09:00:00Z', '2026-11-04T09:10:00Z', 1)];
    await api.post('/v1/claude-code/activite', pc, { intervalles: un });
    expect((await api.post('/v1/claude-code/activite', pc, { intervalles: un })).corps).toEqual({ recus: 1, ecrits: 0 });
    expect((await api.post('/v1/claude-code/activite', pc, { intervalles: [i('a', '2026-11-04T09:00:00Z', '2026-11-04T09:40:00Z', 5)] })).corps.ecrits).toBe(1);
    const u = (await api.get('/v1/claude-code/usage', web)).corps;
    expect(u.jours[2]).toEqual({ date: '2026-11-04', minutes: 41, messages: 5 });
  });

  it('une activité en cours ne compte pas au-delà de maintenant ; sans donnée, tout est à zéro', async () => {
    expect((await api.get('/v1/claude-code/usage', web)).corps).toMatchObject({ total_min: 0, par_dossier: [], derniere_activite: null, precedente_consultable: false });
    await api.post('/v1/claude-code/activite', pc, { intervalles: [i('a', '2026-11-04T16:30:00Z', '2026-11-04T17:00:00Z')] });
    expect((await api.get('/v1/claude-code/usage', web)).corps.total_min).toBe(30);
  });

  it('refuse ce qui est mal formé, et l’envoi par un jeton d’interface', async () => {
    const refuse = async (x: unknown) => (await api.post('/v1/claude-code/activite', pc, { intervalles: [x] })).statut;
    expect(await refuse(i('a', '2026-11-04T10:00:00Z', '2026-11-04T09:00:00Z'))).toBe(400);
    expect(await refuse(i('a', '2026-11-02T10:00:00Z', '2026-11-04T10:00:00Z'))).toBe(400);
    expect(await refuse(i('a', '2026-11-05T10:00:00Z', '2026-11-05T11:00:00Z'))).toBe(400);
    expect(await refuse({ ...i('a', '2026-11-04T09:00:00Z', '2026-11-04T09:10:00Z'), messages: -1 })).toBe(400);
    expect((await api.post('/v1/claude-code/activite', web, { intervalles: [] })).statut).toBe(403);
    expect((await api.get('/v1/claude-code/usage?debut=2026-11-03', web)).statut).toBe(400);
    expect((await api.get('/v1/claude-code/usage?debut=2026-11-09', web)).statut).toBe(400);
  });

  it('réunion d’intervalles et nom court d’un dossier', () => {
    expect(dureeReunie([[0, 10], [5, 20], [30, 40], [50, 50]])).toBe(30);
    expect(nomDuDossier('/home/a/Documents/conversations/focus')).toBe('conversations/focus');
    expect(nomDuDossier('')).toBe('(sans dossier)');
  });
});
