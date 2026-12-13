// GET /v1/sessions/historique (12/12, page Sessions) : les sessions par jour, avec leur raison.
import { beforeEach, describe, expect, it } from 'vitest';
import { Horloge, MARDI, client, creerJeton, installerConfig, poserTaches, tache } from './aides';

describe('historique des sessions', () => {
  const horloge = Horloge.a(MARDI.matin);
  const api = client(horloge);
  let web: string;

  beforeEach(async () => {
    horloge.regler(MARDI.matin);
    await installerConfig();
    await poserTaches([tache({ id: '1', contenu: 'DM de maths' }), tache({ id: '4', contenu: 'Exposé' })]);
    web = await creerJeton('interface', 'web');
  });

  it('sans session : aucun jour', async () => {
    const r = await api.get('/v1/sessions/historique', web);
    expect(r.statut).toBe(200);
    expect(r.corps).toEqual({ fuseau: 'Europe/Paris', depuis: '2026-10-28', jours: [] });
  });

  it('par jour, du plus récent au plus ancien : tâche, apps par leur nom, durée, motif de fin, raison', async () => {
    // Mardi 11:00 (locale) : une session fermée au bout de 20 min, avec sa raison.
    const premiere = (await api.post('/v1/sessions', web, { appareil: 'pc_linux', tache_id: '1', apps: ['chatgpt'], raison: 'Relire la correction du DM avec ChatGPT.' })).corps.session;
    horloge.avancer(20 * 60);
    expect((await api.post(`/v1/sessions/${premiere.id}/fermer`, web)).statut).toBe(200);
    // Mercredi : une session encore ouverte depuis 12 min.
    horloge.regler('2026-11-04T10:00:00Z');
    await poserTaches([tache({ id: '4', contenu: 'Exposé', echeance: '2026-11-04' })], '2026-11-04T00:00:00Z');
    const seconde = await api.post('/v1/sessions', web, { appareil: 'pc_linux', tache_id: '4', apps: ['youtube'] });
    expect(seconde.statut).toBe(201);
    horloge.avancer(12 * 60);

    const r = (await api.get('/v1/sessions/historique', web)).corps;
    expect(r.jours.map((j: { date: string }) => j.date)).toEqual(['2026-11-04', '2026-11-03']);
    expect(r.jours[0]).toMatchObject({ total_min: 12, sessions: [{ tache: { id: '4', nom: 'Exposé' }, apps: [{ id: 'youtube', nom: 'YouTube' }], fermee_le: null, motif_fin: null, raison: null, duree_min: 12 }] });
    expect(r.jours[1]).toMatchObject({
      total_min: 20,
      sessions: [{ tache: { id: '1', nom: 'DM de maths' }, apps: [{ id: 'chatgpt', nom: 'ChatGPT' }], ouverte_le: MARDI.matin, motif_fin: 'fermee', raison: 'Relire la correction du DM avec ChatGPT.', duree_min: 20 }],
    });
    // 13/12 : une session qui n'a ouvert que Claude Code n'y figure pas ; avec une autre app, si.
    await poserTaches([tache({ id: '4', contenu: 'Exposé', echeance: '2026-11-04' }), tache({ id: '5', contenu: 'Dev', echeance: '2026-11-04' }), tache({ id: '6', contenu: 'Mixte', echeance: '2026-11-04' })], '2026-11-04T00:00:00Z');
    expect((await api.post('/v1/sessions', web, { appareil: 'pc_linux', tache_id: '5', apps: ['claude_code'] })).statut).toBe(201);
    expect((await api.post('/v1/sessions', web, { appareil: 'pc_linux', tache_id: '6', apps: ['claude_code', 'chatgpt'] })).statut).toBe(201);
    const apres = (await api.get('/v1/sessions/historique', web)).corps;
    expect(apres.jours[0].sessions.map((s: { tache: { nom: string } }) => s.tache.nom).sort()).toEqual(['Exposé', 'Mixte']);
    // Dans la session mixte, Claude Code n'est pas listé parmi les apps.
    expect(apres.jours[0].sessions.find((s: { tache: { nom: string } }) => s.tache.nom === 'Mixte').apps).toEqual([{ id: 'chatgpt', nom: 'ChatGPT' }]);
    // Un seul jour demandé : celui d'aujourd'hui.
    const unJour = (await api.get('/v1/sessions/historique?jours=1', web)).corps;
    expect(unJour).toMatchObject({ depuis: '2026-11-04' });
    expect(unJour.jours).toHaveLength(1);
  });

  it('paramètre invalide : 400', async () => {
    for (const jours of ['0', '61', 'abc', '1.5']) {
      const r = await api.get(`/v1/sessions/historique?jours=${jours}`, web);
      expect(r.statut).toBe(400);
      expect(r.corps.champ).toBe('jours');
    }
  });
});
