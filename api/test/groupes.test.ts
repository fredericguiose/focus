// Groupes d'apps de l'utilisateur (12/12) : GET et PUT /v1/sessions/groupes.
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { creerApp } from '../src/app';
import { Horloge, MARDI, client, creerJeton, installerConfig } from './aides';

describe('groupes d’apps des sessions', () => {
  const horloge = Horloge.a(MARDI.matin);
  const api = client(horloge);
  let web: string;
  const app = creerApp(api.deps);
  // Le client de test ne sait que lire et poster : la requête PUT est écrite ici.
  const mettre = async (groupes: unknown) => {
    const r = await app.request(
      '/v1/sessions/groupes',
      { method: 'PUT', headers: { Authorization: `Bearer ${web}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ groupes }) },
      env,
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { statut: r.status, corps: (await r.json()) as any };
  };

  beforeEach(async () => {
    horloge.regler(MARDI.matin);
    await installerConfig();
    web = await creerJeton('interface', 'web');
  });

  it('au départ : aucun groupe, et le catalogue des apps de la configuration, par nom', async () => {
    const r = await api.get('/v1/sessions/groupes', web);
    expect(r.statut).toBe(200);
    expect(r.corps.groupes).toEqual([]);
    const noms = r.corps.catalogue.map((a: { nom: string }) => a.nom);
    expect(noms).toEqual([...noms].sort((a: string, b: string) => a.localeCompare(b, 'fr')));
    expect(r.corps.catalogue).toContainEqual({ id: 'youtube', nom: 'YouTube' });
  });

  it('enregistrer remplace la liste, garde l’ordre et les identifiants ; un appareil les lit aussi', async () => {
    const premier = await mettre([{ nom: '  IA ', apps: ['chatgpt', 'chatgpt', 'claude_ai'], preselection: true }, { nom: 'Vidéo', apps: ['youtube'] }]);
    expect(premier.statut).toBe(200);
    expect(premier.corps.groupes).toEqual([
      { id: expect.stringMatching(/^g_/), nom: 'IA', apps: ['chatgpt', 'claude_ai'], preselection: true },
      { id: expect.stringMatching(/^g_/), nom: 'Vidéo', apps: ['youtube'], preselection: false },
    ]);
    const [ia, video] = premier.corps.groupes;
    // Renommé et réordonné : mêmes identifiants.
    const second = await mettre([{ ...video, nom: 'Vidéos' }, ia]);
    expect(second.corps.groupes.map((g: { id: string; nom: string }) => [g.id, g.nom])).toEqual([[video.id, 'Vidéos'], [ia.id, 'IA']]);
    const pc = await creerJeton('appareil', 'pc_linux', 'pc_linux');
    expect((await api.get('/v1/sessions/groupes', pc)).corps.groupes).toHaveLength(2);
    // Liste vide : tout est retiré.
    expect((await mettre([])).corps.groupes).toEqual([]);
  });

  it('refus : nom vide ou en double, app inconnue, groupe sans app, trop de groupes', async () => {
    const refus = async (groupes: unknown) => {
      const r = await mettre(groupes);
      expect(r.statut).toBe(400);
      return r.corps.message as string;
    };
    expect(await refus([{ nom: ' ', apps: ['youtube'] }])).toBe('Groupe 1 : nom de 1 à 40 caractères attendu.');
    expect(await refus([{ nom: 'IA', apps: ['youtube'] }, { nom: 'ia', apps: ['x'] }])).toBe("Groupe 2 : un autre groupe s'appelle déjà « ia ».");
    expect(await refus([{ nom: 'IA', apps: ['minitel'] }])).toBe('Groupe 1 : app inconnue « minitel ».');
    expect(await refus([{ nom: 'IA', apps: [] }])).toBe('Groupe 1 : de 1 à 40 apps attendues.');
    expect(await refus(Array.from({ length: 13 }, (_, i) => ({ nom: `G${i}`, apps: ['youtube'] })))).toBe('Au plus 12 groupes.');
    expect((await api.get('/v1/sessions/groupes', web)).corps.groupes).toEqual([]);
  });
});
