import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { Horloge, MARDI, client, configExemple, creerJeton, installerConfig, poserTaches, tache } from './aides';

const OUVERTURE = { appareil: 'pc_linux', tache_id: '1', apps: ['chatgpt'] };

describe('sessions (§4.5)', () => {
  const horloge = Horloge.a(MARDI.matin);
  const api = client(horloge);
  let web: string;
  let pc: string;

  beforeEach(async () => {
    horloge.regler(MARDI.matin);
    await installerConfig();
    await poserTaches([
      tache({ id: '1', contenu: 'DM de maths' }),
      tache({ id: '2', creeeLe: '2026-11-03T09:50:00Z' }),
      tache({ id: '3', terminee: true, termineeLe: '2026-11-03T09:00:00Z' }),
    ]);
    web = await creerJeton('interface', 'web');
    pc = await creerJeton('appareil', 'pc_linux');
  });

  async function ouvrir() {
    const r = await api.post('/v1/sessions', web, OUVERTURE);
    expect(r.statut).toBe(201);
    return r.corps.session;
  }

  const repondre = (s: { id: string }, questionId: string, reponse: string) =>
    api.post(`/v1/sessions/${s.id}/reponse`, web, { question_id: questionId, reponse });

  it('ouvre une session : première question à + 25 min (PC), attente 0, expire 60 s après', async () => {
    const s = await ouvrir();
    expect(s).toMatchObject({
      tache: { id: '1', nom: 'DM de maths' },
      apps: ['chatgpt'],
      domaines: ['chat.openai.com', 'chatgpt.com'],
      ouverte_le: MARDI.matin,
      question: { posee_a: '2026-11-03T10:25:00Z', attente_s: 0, expire_a: '2026-11-03T10:26:00Z' },
    });
    const planning = await api.get('/v1/planning', pc);
    expect(planning.corps.sessions).toHaveLength(1);
    expect(planning.corps.sessions[0].id).toBe(s.id);
  });

  it('raison d\'ouverture (12/12) : gardée quand elle est donnée, sans être exigée par défaut', async () => {
    const s = await ouvrir();
    expect(s.raison).toBeNull();
    await api.post(`/v1/sessions/${s.id}/fermer`, web, {});
    const r = await api.post('/v1/sessions', web, { ...OUVERTURE, raison: '  Relire la correction du DM avec ChatGPT.  ' });
    expect(r.statut).toBe(201);
    expect(r.corps.session.raison).toBe('Relire la correction du DM avec ChatGPT.');
    expect((await api.get('/v1/planning', pc)).corps.sessions[0].raison).toBe('Relire la correction du DM avec ChatGPT.');
    expect((await api.get('/v1/taches', web)).corps.raison_min).toBe(0);
  });

  it('raison d\'ouverture : exigée si la configuration pose raison_min, avec le compte de caractères', async () => {
    const config = configExemple();
    config.sessions.raisonMin = 20;
    await installerConfig(config, 'c0ffee2');
    expect((await api.get('/v1/taches', web)).corps.raison_min).toBe(20);
    const sans = await api.post('/v1/sessions', web, OUVERTURE);
    expect(sans).toMatchObject({ statut: 400, corps: { erreur: 'raison_requise', champ: 'raison', minimum: 20, fournis: 0 } });
    const courte = await api.post('/v1/sessions', web, { ...OUVERTURE, raison: '   trop court   ' });
    expect(courte.corps).toMatchObject({ erreur: 'raison_requise', minimum: 20, fournis: 10 });
    const longue = await api.post('/v1/sessions', web, { ...OUVERTURE, raison: 'x'.repeat(501) });
    expect(longue.statut).toBe(400);
    const ok = await api.post('/v1/sessions', web, { ...OUVERTURE, raison: 'Relire la correction du DM.' });
    expect(ok.statut).toBe(201);
    // Une session impossible pour une autre cause le dit d'abord : la raison n'y changerait rien.
    const recente = await api.post('/v1/sessions', web, { ...OUVERTURE, tache_id: '2' });
    expect(recente.corps.erreur).toBe('tache_trop_recente');
  });

  it('apps : un identifiant de groupe est déplié (apps du catalogue, sans doublon) ; inconnu refusé', async () => {
    const r = await api.post('/v1/sessions', web, { ...OUVERTURE, apps: ['ia_conversationnelle', 'chatgpt', 'youtube'] });
    expect(r.statut).toBe(201);
    expect(r.corps.session.apps).toEqual(['chatgpt', 'gemini', 'claude_ai', 'youtube']);
    const ajout = await api.post(`/v1/sessions/${r.corps.session.id}/apps`, web, { apps: ['divertissement'] });
    expect(ajout.corps.session.apps).toEqual(['chatgpt', 'gemini', 'claude_ai', 'youtube', 'x']);
    const inconnu = await api.post(`/v1/sessions/${r.corps.session.id}/apps`, web, { app: 'jeux' });
    expect(inconnu).toMatchObject({ statut: 422, corps: { erreur: 'app_inconnue' } });
  });

  it('intervalle iPhone : 10 min', async () => {
    const r = await api.post('/v1/sessions', web, { ...OUVERTURE, appareil: 'iphone' });
    expect(r.corps.session).toMatchObject({ question: { posee_a: '2026-11-03T10:10:00Z' }, identifiants_iphone: ['com.openai.chat'] });
  });

  it('refuse quand le mode en vigueur interdit les sessions', async () => {
    horloge.regler('2026-11-03T21:00:00Z');
    const r = await api.post('/v1/sessions', web, OUVERTURE);
    expect(r.statut).toBe(409);
    expect(r.corps).toMatchObject({
      erreur: 'session_impossible',
      mode: 'NIGHT_LOCK',
      motif: "Nuit jusqu'à 05:30",
    });
  });

  it('refuse sur un PC sans compte de travail, quel que soit le mode', async () => {
    const r = await api.post('/v1/sessions', web, { ...OUVERTURE, appareil: 'pc_windows' });
    expect(r.statut).toBe(409);
    expect(r.corps).toMatchObject({ erreur: 'session_impossible', motif: 'aucun compte de travail sur ce PC' });
  });

  it('refuse quand rien n\'est bloqué (soirée libre) ; ajouter une app aussi', async () => {
    horloge.regler('2026-11-03T18:20:00Z');
    const s = await ouvrir();
    await poserTaches([tache({ id: '1', contenu: 'DM de maths', priorite: 'p3' })]);
    horloge.regler('2026-11-03T18:35:00Z');
    const r = await api.post(`/v1/sessions/${s.id}/apps`, web, { app: 'gemini' });
    expect(r.statut).toBe(409);
    expect(r.corps).toMatchObject({ erreur: 'session_impossible', mode: 'EVENING_FREE', motif: "rien n'est bloqué en ce moment" });
    await api.post(`/v1/sessions/${s.id}/fermer`, web);
    const iphone = await api.post('/v1/sessions', web, { ...OUVERTURE, appareil: 'iphone' });
    expect(iphone.corps).toMatchObject({ erreur: 'session_impossible', motif: "rien n'est bloqué en ce moment" });
  });

  it('refuse une tâche terminée, trop récente ou inconnue', async () => {
    expect((await api.post('/v1/sessions', web, { ...OUVERTURE, tache_id: '3' })).corps.erreur).toBe('tache_terminee');
    const recente = await api.post('/v1/sessions', web, { ...OUVERTURE, tache_id: '2' });
    expect(recente.corps).toMatchObject({ erreur: 'tache_trop_recente', eligible_le: '2026-11-03T10:05:00Z' });
    expect((await api.post('/v1/sessions', web, { ...OUVERTURE, tache_id: '99' })).statut).toBe(404);
    horloge.regler('2026-11-03T10:05:00Z');
    expect((await api.post('/v1/sessions', web, { ...OUVERTURE, tache_id: '2' })).statut).toBe(201);
  });

  it('refuse au-delà du plafond quotidien de 3 h (toutes sessions de la journée)', async () => {
    const ins = env.DB.prepare(
      `INSERT INTO sessions (id, utilisateur, type, tache_id, appareil, apps, ouverte_le, fermee_le, motif_fin, version_config)
       VALUES (?, 'alice', 'travail', '1', ?, '[]', ?, ?, 'fermee', 'c0ffee1')`,
    );
    await env.DB.batch([
      ins.bind('s_a', 'pc_linux', '2026-11-03T05:40:00Z', '2026-11-03T07:40:00Z'),
      ins.bind('s_b', 'iphone', '2026-11-03T08:00:00Z', '2026-11-03T08:59:00Z'),
      // Veille : ne compte pas.
      ins.bind('s_c', 'pc_linux', '2026-11-02T10:00:00Z', '2026-11-02T13:00:00Z'),
    ]);
    expect((await api.post('/v1/sessions', web, OUVERTURE)).statut).toBe(201);
    horloge.avancer(60);
    const r = await api.post('/v1/sessions', web, { ...OUVERTURE, appareil: 'iphone' });
    expect(r.statut).toBe(409);
    expect(r.corps).toMatchObject({ erreur: 'plafond_atteint', cumul_min: 180, plafond_min: 180 });
  });

  it('une seule session ouverte par tâche et par appareil ; ajouter une app est gratuit', async () => {
    const s = await ouvrir();
    expect((await api.post('/v1/sessions', web, OUVERTURE)).corps.erreur).toBe('session_deja_ouverte');
    const r = await api.post(`/v1/sessions/${s.id}/apps`, web, { app: 'gemini' });
    expect(r.corps.session.apps).toEqual(['chatgpt', 'gemini']);
    expect(r.corps.session.question.id).toBe(s.question.id);
    expect((await api.post(`/v1/sessions/${s.id}/apps`, web, { app: 'inconnue' })).statut).toBe(422);
  });

  it('sessions en parallèle sur un même appareil, une par tâche (02/12)', async () => {
    await poserTaches([tache({ id: '1', contenu: 'DM de maths' }), tache({ id: '4', contenu: 'Démo CDG' })]);
    const a = await api.post('/v1/sessions', web, OUVERTURE);
    expect(a.statut).toBe(201);
    const b = await api.post('/v1/sessions', web, { ...OUVERTURE, tache_id: '4', apps: ['gemini'] });
    expect(b.statut).toBe(201);
    expect(b.corps.session.id).not.toBe(a.corps.session.id);
    const planning = await api.get('/v1/planning', pc);
    expect(planning.corps.sessions.map((s: { tache: { id: string } }) => s.tache.id).sort()).toEqual(['1', '4']);
  });

  it('attente progressive : 0, 3, 5, 10, 15, 20, 20 s ; « continue » trop tôt refusé', async () => {
    let s = await ouvrir();
    const attentes: number[] = [];
    for (let n = 0; n < 7; n++) {
      const q = s.question;
      attentes.push(q.attente_s);
      expect(Date.parse(q.expire_a) - Date.parse(q.posee_a)).toBe((60 + q.attente_s) * 1000);
      horloge.regler(q.posee_a);
      if (q.attente_s > 0) {
        const tot = await repondre(s, q.id, 'continue');
        expect(tot.statut).toBe(409);
        expect(tot.corps.erreur).toBe('continue_trop_tot');
        horloge.avancer(q.attente_s);
      }
      const r = await repondre(s, q.id, 'continue');
      expect(r.statut).toBe(200);
      s = r.corps.session;
      expect(Date.parse(s.question.posee_a) - horloge.t).toBe(25 * 60_000);
    }
    expect(attentes).toEqual([0, 3, 5, 10, 15, 20, 20]);
  });

  it("le rang des « continue » suit la tâche sur toute la journée, d'une session à l'autre", async () => {
    let s = await ouvrir();
    horloge.regler(s.question.posee_a);
    s = (await repondre(s, s.question.id, 'continue')).corps.session;
    await api.post(`/v1/sessions/${s.id}/fermer`, web);
    const r = await api.post('/v1/sessions', web, OUVERTURE);
    expect(r.corps.session.question.attente_s).toBe(3);
  });

  it('« continue » avant que la question soit posée : refusé', async () => {
    const s = await ouvrir();
    const r = await repondre(s, s.question.id, 'continue');
    expect(r.corps.erreur).toBe('question_pas_encore_posee');
  });

  it("pas de réponse avant expire_a : session fermée, motif sans_reponse", async () => {
    const s = await ouvrir();
    horloge.regler(s.question.expire_a);
    const planning = await api.get('/v1/planning', pc);
    expect(planning.corps.sessions).toEqual([]);
    const r = await repondre(s, s.question.id, 'continue');
    expect(r.corps.erreur).toBe('question_expiree');
    const ligne = await env.DB.prepare(`SELECT fermee_le, motif_fin FROM sessions WHERE id = ?`).bind(s.id).first();
    expect(ligne).toEqual({ fermee_le: s.question.expire_a, motif_fin: 'sans_reponse' });
    const q = await env.DB.prepare(`SELECT reponse FROM questions WHERE id = ?`).bind(s.question.id).first();
    expect(q).toEqual({ reponse: 'aucune' });
  });

  it('« arrête » ferme tout de suite', async () => {
    const s = await ouvrir();
    horloge.avancer(120);
    const r = await repondre(s, s.question.id, 'arrete');
    expect(r.corps.session).toMatchObject({ fermee_le: '2026-11-03T10:02:00Z', motif_fin: 'arretee', question: null });
  });

  it('tâche terminée dans Todoist : session fermée', async () => {
    const s = await ouvrir();
    horloge.avancer(600);
    await poserTaches([tache({ id: '1', terminee: true, termineeLe: '2026-11-03T10:07:00Z' })]);
    expect((await api.get('/v1/planning', pc)).corps.sessions).toEqual([]);
    const ligne = await env.DB.prepare(`SELECT fermee_le, motif_fin FROM sessions WHERE id = ?`).bind(s.id).first();
    expect(ligne).toEqual({ fermee_le: '2026-11-03T10:07:00Z', motif_fin: 'tache_terminee' });
  });

  it('question périmée, réponse invalide', async () => {
    const s = await ouvrir();
    expect((await repondre(s, 'q_autre', 'continue')).corps.erreur).toBe('question_perimee');
    expect((await repondre(s, s.question.id, 'peut-etre')).statut).toBe(400);
  });

  it('un jeton appareil ne touche que ses sessions', async () => {
    const iphone = await creerJeton('appareil', 'iphone');
    expect((await api.post('/v1/sessions', iphone, OUVERTURE)).statut).toBe(403);
    const s = await ouvrir();
    expect((await api.post(`/v1/sessions/${s.id}/fermer`, iphone)).statut).toBe(403);
    const r = await api.post(`/v1/sessions/${s.id}/fermer`, pc);
    expect(r.corps.session.motif_fin).toBe('fermee');
  });
});

// Revue du 01/11 : une session gardée en vie par des « continue » survivait au NIGHT_LOCK et au plafond.
describe('sessions — fin imposée par le mode et le plafond (revue 01/11)', () => {
  const horloge = Horloge.a('2026-11-03T17:00:00Z'); // mardi 18:00 Paris, WORK
  const api = client(horloge);
  let tel: string;
  let web: string;

  beforeEach(async () => {
    horloge.regler('2026-11-03T17:00:00Z');
    await installerConfig();
    await poserTaches([tache({ id: 't1' })]);
    tel = await creerJeton('appareil', 'iphone', 'iphone');
    web = await creerJeton('interface', 'web');
  });

  const continuer = async (s: { id: string; question: { id: string; posee_a: string; attente_s: number } }) => {
    horloge.regler(s.question.posee_a);
    horloge.avancer(s.question.attente_s + 1);
    return api.post(`/v1/sessions/${s.id}/reponse`, web, { question_id: s.question.id, reponse: 'continue' });
  };

  it('le plafond quotidien ferme la session ; « continue » est refusé ; le cumul ne dépasse pas le plafond', async () => {
    const o = await api.post('/v1/sessions', tel, { tache_id: 't1', apps: ['youtube'] });
    expect(o.statut).toBe(201);
    // Plafond 3 h (18:00 → 21:00), avant le coucher de 21:30.
    expect(o.corps.session.fin_au_plus_tard).toBe('2026-11-03T20:00:00Z');
    let s = o.corps.session;
    let refus: { statut: number; corps: { erreur: string; motif_fin?: string } } | null = null;
    for (let i = 0; i < 40 && !refus; i++) {
      const r = await continuer(s);
      if (r.statut !== 200) refus = r;
      else s = r.corps.session;
    }
    expect(refus).toMatchObject({ statut: 409, corps: { erreur: 'session_fermee', motif_fin: 'plafond_atteint' } });
    const ligne = await env.DB.prepare('SELECT fermee_le, motif_fin FROM sessions').first();
    expect(ligne).toEqual({ fermee_le: '2026-11-03T20:00:00Z', motif_fin: 'plafond_atteint' });
    const st = await api.get('/v1/statut', web);
    expect(st.corps.sessions_du_jour).toEqual({ cumul_min: 180, plafond_min: 180 });
    const b = await api.get('/v1/blocage?domaine=youtube.com&bundle=com.google.ios.youtube', tel);
    expect(b.corps).toMatchObject({ bloque: true, session: null });
  });

  it('le NIGHT_LOCK ferme la session au coucher ; le planning n\'en libère plus aucune', async () => {
    horloge.regler('2026-11-03T19:00:00Z'); // 20:00 Paris : coucher à 21:30, avant le plafond (23:00)
    const o = await api.post('/v1/sessions', tel, { tache_id: 't1', apps: ['youtube'] });
    expect(o.corps.session.fin_au_plus_tard).toBe(MARDI.coucher);
    const planning = await api.get('/v1/planning', tel);
    expect(planning.corps.sessions[0].fin_au_plus_tard).toBe(MARDI.coucher);
    // « continue » à chaque question jusqu'au refus : la nuit commence à 21:30.
    let s = o.corps.session;
    let r = await continuer(s);
    while (r.statut === 200) {
      s = r.corps.session;
      r = await continuer(s);
    }
    const apres = await api.get('/v1/planning', tel);
    expect(apres.corps.segments[0].mode).toBe('NIGHT_LOCK');
    expect(apres.corps.sessions).toEqual([]);
    const ligne = await env.DB.prepare('SELECT fermee_le, motif_fin FROM sessions').first();
    expect(ligne).toEqual({ fermee_le: MARDI.coucher, motif_fin: 'mode_interdit' });
    expect(r).toMatchObject({ statut: 409, corps: { erreur: 'session_fermee', motif_fin: 'mode_interdit' } });
  });
});

// 02/11 : plafond propre à certaines apps (Claude Code, 3 h), séparé du plafond commun.
describe('sessions — plafond propre à une app (02/11)', () => {
  const horloge = Horloge.a(MARDI.matin); // 11:00 Paris, WORK
  const api = client(horloge);
  let web: string;

  beforeEach(async () => {
    horloge.regler(MARDI.matin);
    const config = configExemple();
    await installerConfig({ ...config, sessions: { ...config.sessions, plafondsAppsMin: { gemini: 60 } } });
    await poserTaches([tache({ id: '1' })]);
    web = await creerJeton('interface', 'web');
  });

  const inserer = (id: string, appareil: string, de: string, a: string, compteur: string | null) =>
    env.DB.prepare(
      `INSERT INTO sessions (id, utilisateur, type, tache_id, appareil, apps, ouverte_le, fermee_le, motif_fin, version_config, compteur, compteur_depuis)
       VALUES (?, 'alice', 'travail', '1', ?, '[]', ?, ?, 'fermee', 'c0ffee1', ?, ?)`,
    ).bind(id, appareil, de, a, compteur, compteur === null ? null : de);

  it('une session avec l\'app compte sur son plafond, pas sur le commun ; et inversement', async () => {
    // 3 h de commun déjà consommées : une session sur l'app à plafond propre reste possible.
    await inserer('s_a', 'pc_linux', '2026-11-03T06:00:00Z', '2026-11-03T09:00:00Z', null).run();
    const o = await api.post('/v1/sessions', web, { appareil: 'pc_linux', tache_id: '1', apps: ['gemini', 'chatgpt'] });
    expect(o.statut).toBe(201);
    expect(o.corps.session.fin_au_plus_tard).toBe('2026-11-03T11:00:00Z'); // 1 h de plafond propre
    expect((await api.post('/v1/sessions', web, { appareil: 'iphone', tache_id: '1', apps: ['chatgpt'] })).corps).toMatchObject({
      erreur: 'plafond_atteint',
      plafond_min: 180,
    });
    horloge.regler('2026-11-03T10:30:00Z');
    const st = await api.get('/v1/statut', web);
    expect(st.corps.sessions_du_jour).toEqual({
      cumul_min: 180,
      plafond_min: 180,
      par_app: [{ app: 'gemini', nom: 'Gemini', cumul_min: 30, plafond_min: 60 }],
    });
  });

  it('plafond propre atteint : refus nommé, le commun reste ouvert', async () => {
    await inserer('s_a', 'iphone', '2026-11-03T08:00:00Z', '2026-11-03T09:00:00Z', 'gemini').run();
    const r = await api.post('/v1/sessions', web, { appareil: 'pc_linux', tache_id: '1', apps: ['gemini'] });
    expect(r).toMatchObject({
      statut: 409,
      corps: { erreur: 'plafond_atteint', app: 'gemini', cumul_min: 60, plafond_min: 60, message: 'Plafond quotidien de Gemini atteint (60 min).' },
    });
    expect((await api.post('/v1/sessions', web, { appareil: 'pc_linux', tache_id: '1', apps: ['chatgpt'] })).statut).toBe(201);
  });

  it('ajouter l\'app en cours de session : le temps compte sur son plafond à partir de l\'ajout', async () => {
    const o = await api.post('/v1/sessions', web, { appareil: 'pc_linux', tache_id: '1', apps: ['chatgpt'] });
    horloge.regler('2026-11-03T10:20:00Z');
    const r = await api.post(`/v1/sessions/${o.corps.session.id}/apps`, web, { app: 'gemini' });
    expect(r.statut).toBe(200);
    expect(r.corps.session.fin_au_plus_tard).toBe('2026-11-03T11:20:00Z');
    // Sans question en attente, seule la fin imposée (plafond) ferme la session.
    await env.DB.prepare('DELETE FROM questions').run();
    horloge.regler('2026-11-03T10:50:00Z');
    const st = await api.get('/v1/statut', web);
    expect(st.corps.sessions_du_jour).toMatchObject({ cumul_min: 20, par_app: [{ app: 'gemini', cumul_min: 30 }] });
    // Au plafond propre, la session est fermée.
    horloge.regler('2026-11-03T11:21:00Z');
    await api.get('/v1/statut', web);
    const ligne = await env.DB.prepare('SELECT fermee_le, motif_fin FROM sessions').first();
    expect(ligne).toEqual({ fermee_le: '2026-11-03T11:20:00Z', motif_fin: 'plafond_atteint' });
  });

  it('ajout refusé si le plafond propre est déjà atteint ; la session reste sur le commun', async () => {
    await inserer('s_a', 'iphone', '2026-11-03T08:00:00Z', '2026-11-03T09:00:00Z', 'gemini').run();
    const o = await api.post('/v1/sessions', web, { appareil: 'pc_linux', tache_id: '1', apps: ['chatgpt'] });
    const r = await api.post(`/v1/sessions/${o.corps.session.id}/apps`, web, { app: 'gemini' });
    expect(r).toMatchObject({ statut: 409, corps: { erreur: 'plafond_atteint', app: 'gemini' } });
    const ligne = await env.DB.prepare(`SELECT apps, compteur FROM sessions WHERE id = ?`).bind(o.corps.session.id).first();
    expect(ligne).toEqual({ apps: '["chatgpt"]', compteur: null });
  });
});
