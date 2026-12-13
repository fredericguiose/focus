// Recherche rapide (12/12, spec des écrans §4) : sans tâche, sur PC, quota du jour décompté au
// temps réel. Tout dépend de `sessions.recherche_rapide` : absent, elle n'existe pas.
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { moteur } from '../../core/src/index';
import { Horloge, MARDI, client, creerJeton, exempleYaml, installerConfig, poserTaches, remplacer, tache } from './aides';

function configAvecRecherche(quota = '20min') {
  const r = moteur.validerConfig(remplacer(exempleYaml, '  delai_nouvelle_tache: "15min"\n', `  delai_nouvelle_tache: "15min"\n  recherche_rapide: { quota: "${quota}" }\n`));
  if (!r.ok) throw new Error(r.erreurs.join(' ; '));
  return r.config;
}
const OUVERTURE = { type: 'recherche_rapide', appareil: 'pc_linux', apps: ['youtube'] };

describe('recherche rapide', () => {
  const horloge = Horloge.a(MARDI.matin);
  const api = client(horloge);
  let web: string;
  let pc: string;

  beforeEach(async () => {
    horloge.regler(MARDI.matin); // 11:00 locale, mode WORK
    await installerConfig(configAvecRecherche());
    await poserTaches([tache({ id: '1', contenu: 'DM de maths' })]);
    web = await creerJeton('interface', 'web');
    pc = await creerJeton('appareil', 'pc_linux', 'pc_linux');
  });

  it('s’ouvre sans tâche, débloque les apps choisies, sans question, jusqu’à la fin du quota', async () => {
    const r = await api.post('/v1/sessions', web, { ...OUVERTURE, raison: 'Chercher la définition demandée dans le cours.' });
    expect(r.statut).toBe(201);
    expect(r.corps.session).toMatchObject({
      type: 'recherche_rapide',
      tache: null,
      apps: ['youtube'],
      question: null,
      raison: 'Chercher la définition demandée dans le cours.',
      ouverte_le: MARDI.matin,
      fin_au_plus_tard: '2026-11-03T10:20:00Z',
    });
    const planning = (await api.get('/v1/planning', pc)).corps;
    expect(planning.sessions).toHaveLength(1);
    expect(planning.sessions[0]).toMatchObject({ type: 'recherche_rapide', tache: null, domaines: expect.arrayContaining(['youtube.com']), fin_au_plus_tard: '2026-11-03T10:20:00Z' });
    const s = (await api.get('/v1/statut', web)).corps;
    expect(s.sessions_du_jour.recherche_rapide).toEqual({ quota_min: 20, utilise_min: 0, reste_s: 1200 });
    // Elle ne compte pas sur le plafond des sessions de travail.
    expect(s.sessions_du_jour.cumul_min).toBe(0);
  });

  it('« j’ai fini » arrête le compteur : le reste du quota sert plus tard', async () => {
    const premiere = (await api.post('/v1/sessions', web, OUVERTURE)).corps.session;
    horloge.avancer(8 * 60);
    expect((await api.post(`/v1/sessions/${premiere.id}/fermer`, web)).statut).toBe(200);
    horloge.avancer(60 * 60); // une heure plus tard : rien n'a été consommé entre-temps
    expect((await api.get('/v1/statut', web)).corps.sessions_du_jour.recherche_rapide).toEqual({ quota_min: 20, utilise_min: 8, reste_s: 720 });
    const seconde = await api.post('/v1/sessions', web, OUVERTURE);
    expect(seconde.statut).toBe(201);
    // 12 min restantes : fin à 12:20 locale.
    expect(seconde.corps.session.fin_au_plus_tard).toBe('2026-11-03T11:20:00Z');
  });

  it('se ferme seule quand le quota est écoulé ; ensuite, plus rien aujourd’hui', async () => {
    await api.post('/v1/sessions', web, OUVERTURE);
    horloge.avancer(21 * 60);
    const planning = (await api.get('/v1/planning', pc)).corps;
    expect(planning.sessions).toHaveLength(0);
    expect(await env.DB.prepare(`SELECT type, fermee_le, motif_fin FROM sessions`).first()).toEqual({ type: 'recherche_rapide', fermee_le: '2026-11-03T10:20:00Z', motif_fin: 'plafond_atteint' });
    const encore = await api.post('/v1/sessions', web, OUVERTURE);
    expect(encore.statut).toBe(409);
    expect(encore.corps).toMatchObject({ erreur: 'quota_epuise', message: 'Recherche rapide : les 20 min du jour sont utilisées.' });
    // Le lendemain, le quota est entier.
    horloge.regler('2026-11-04T10:00:00Z');
    expect((await api.get('/v1/statut', web)).corps.sessions_du_jour.recherche_rapide).toEqual({ quota_min: 20, utilise_min: 0, reste_s: 1200 });
  });

  it('une seule à la fois ; à côté d’une session de travail, chacune son compteur', async () => {
    expect((await api.post('/v1/sessions', web, OUVERTURE)).statut).toBe(201);
    const double = await api.post('/v1/sessions', web, OUVERTURE);
    expect(double.statut).toBe(409);
    expect(double.corps.erreur).toBe('recherche_deja_ouverte');
    const travail = await api.post('/v1/sessions', web, { appareil: 'pc_linux', tache_id: '1', apps: ['chatgpt'] });
    expect(travail.statut).toBe(201);
    horloge.avancer(10 * 60);
    const s = (await api.get('/v1/statut', web)).corps;
    expect(s.sessions).toHaveLength(2);
    expect(s.sessions_du_jour).toMatchObject({ cumul_min: 10, recherche_rapide: { utilise_min: 10, reste_s: 600 } });
  });

  it('refus : sur le téléphone, dans un mode qui interdit les sessions, sans app, ou sans la clé de configuration', async () => {
    const tel = await api.post('/v1/sessions', web, { ...OUVERTURE, appareil: 'iphone' });
    expect(tel.statut).toBe(409);
    expect(tel.corps.erreur).toBe('recherche_rapide_pc');
    expect((await api.post('/v1/sessions', web, { ...OUVERTURE, apps: [] })).statut).toBe(400);
    horloge.regler(MARDI.coucher); // nuit : sessions interdites
    expect((await api.post('/v1/sessions', web, OUVERTURE)).statut).toBe(409);
    horloge.regler(MARDI.matin);
    await env.DB.prepare(`DELETE FROM config_versions`).run();
    await installerConfig();
    const sans = await api.post('/v1/sessions', web, OUVERTURE);
    expect(sans.statut).toBe(409);
    expect(sans.corps.erreur).toBe('recherche_rapide_absente');
    expect((await api.get('/v1/statut', web)).corps.sessions_du_jour).not.toHaveProperty('recherche_rapide');
  });
});
