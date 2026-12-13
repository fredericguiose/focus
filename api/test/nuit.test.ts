// La nuit du 12/12 par l'API : reculer le coucher après le verrou, renoncer au coucher (mode
// « −6 h »), ce que le statut et le planning du PC en disent. Les règles sont celles du moteur
// (core/test/nuit.test.ts) ; ici : la phrase transmise, l'enregistrement, les vues.
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { moteur } from '../../core/src/index';
import { chargerContexte } from '../src/contexte';
import { photoDeLaNuit } from '../src/planifie';
import { Horloge, MARDI, client, creerJeton, exempleYaml, installerConfig, poserTaches, remplacer, tache } from './aides';

function configDeNuit() {
  let yaml = remplacer(exempleYaml, '  ecart_lever_max: "2h"\n', `  ecart_lever_max: "2h"
  nuit:
    apres_verrou: { pas_max: "30min", raison_min: 100 }
    sous_plancher: { raison_min: 200 }
    retirables: [sport]
`);
  yaml = remplacer(yaml, '  safari:    { nom: Safari,   iphone: com.apple.mobilesafari }\n', `  safari:    { nom: Safari,   iphone: com.apple.mobilesafari }
  musique:   { nom: Spotify,  domaines: [open.spotify.com], programmes: [com.spotify.Client] }
`);
  yaml = remplacer(yaml, 'modes:\n  NIGHT_LOCK:', `modes:
  SHORT_NIGHT:
    quand: sous_plancher
    effets: { bloque: [musique], ferme_programmes: [musique], noir_et_blanc: true }
  NIGHT_LOCK:`);
  yaml = yaml.split('modes: [NIGHT_LOCK, MORNING_LOCK, EVENING_FREE, WORK]').join('modes: [SHORT_NIGHT, NIGHT_LOCK, MORNING_LOCK, EVENING_FREE, WORK]');
  const r = moteur.validerConfig(yaml);
  if (!r.ok) throw new Error(r.erreurs.join(' ; '));
  return r.config;
}

// Mardi 3 novembre (Europe/Paris) : coucher 21:30 locale (20:30Z), lever mercredi 05:30 (sport à 06:00).
const NUIT = '2026-11-03';
const APRES_VERROU = '2026-11-03T20:40:00Z';
const RAISON = 'Le rendu du client part demain à 8 h et il me reste la dernière page à intégrer, je ne peux pas la laisser.';
const LONGUE = `${RAISON} ${RAISON}`;
const PHRASE_22H = 'Je repousse mon coucher à 22:00 et je dormirai 7h30 au lieu de 8h00.';
const PHRASE_MODE = 'Je renonce à mon coucher de cette nuit. Je me lève à 05:30 et chaque minute passée debout est du sommeil perdu.';

describe('nuit du 12/12 (sommeil.nuit)', () => {
  const horloge = Horloge.a(MARDI.matin);
  const api = client(horloge);
  let web: string;
  let pc: string;

  beforeEach(async () => {
    horloge.regler(APRES_VERROU);
    await installerConfig(configDeNuit());
    // Une P1 du jour faite : le plancher de nuit (6 h) est ouvert.
    await poserTaches([tache({ id: 'p', contenu: 'Devis', priorite: 'p1', echeance: NUIT, terminee: true, termineeLe: '2026-11-03T10:00:00Z' })]);
    web = await creerJeton('interface', 'web');
    pc = await creerJeton('appareil', 'pc_linux', 'pc_linux');
  });

  it('après le verrou : le statut dit que le coucher recule encore, par pas de 30 min', async () => {
    const s = (await api.get('/v1/statut', web)).corps;
    expect(s.phase).toBe('nuit');
    expect(s.actions.decaler_coucher).toEqual({ mode: 'verrou', motif: 'verrou posé depuis 21:30 : le coucher recule de 30 min au plus à la fois', pas_max_min: 30 });
    expect(s.actions.sous_plancher).toEqual({ disponible: true, motif: null, en_cours: false, plancher_min: 360, effets: { noir_et_blanc: true, ferme: ['Spotify'] } });
    expect(s.journee.sous_plancher_depuis).toBeNull();
  });

  it('le prix donne la phrase et l\'heure limite ; sans la phrase, rien n\'est écrit', async () => {
    const demande = { type: 'coucher', nuit: NUIT, heure: '22:00' };
    const prix = (await api.post('/v1/exceptions/prix', web, demande)).corps.prix;
    expect(prix).toMatchObject({ admissible: false, friction: 'verrou', friction_manquante: true, raison_min: 100, phrase_attendue: PHRASE_22H, coucher_au_plus_tard: '2026-11-03T21:10:00Z' });
    const sansPhrase = await api.post('/v1/exceptions', web, { ...demande, raison: RAISON });
    expect(sansPhrase.statut).toBe(422);
    expect(sansPhrase.corps.message).toBe('la phrase recopiée ne correspond pas à la phrase demandée');
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM exceptions').first<{ n: number }>())!.n).toBe(0);
  });

  it('raison et phrase données : le coucher recule, la soirée rouvre, le PC n\'est plus verrouillé', async () => {
    expect((await api.get('/v1/planning', pc)).corps.segments[0]).toMatchObject({ mode: 'NIGHT_LOCK', actions: { verrouiller_session: true } });
    const r = await api.post('/v1/exceptions', web, { type: 'coucher', nuit: NUIT, heure: '22:00', raison: RAISON, phrase: 'je repousse mon coucher a 22:00 et je dormirai 7h30 au lieu de 8h00' });
    expect(r.statut).toBe(201);
    expect(r.corps.prix).toMatchObject({ friction: 'verrou', nuit_decision: NUIT });
    expect(await env.DB.prepare('SELECT type, pendant_nuit, nuit_decision, raison FROM exceptions').first()).toEqual({ type: 'coucher', pendant_nuit: 1, nuit_decision: NUIT, raison: RAISON });
    const s = (await api.get('/v1/statut', web)).corps;
    expect(s.phase).toBe('soiree');
    expect(s.journee.coucher_applique).toBe('2026-11-03T21:00:00Z');
    expect(s.reports_coucher_semaine.nombre).toBe(1);
    // La soirée est rouverte, mais le verrou de cette nuit a déjà été posé : mêmes règles jusqu'au lever.
    expect(s.actions.decaler_coucher).toEqual({ mode: 'verrou', motif: 'soirée rouverte après le verrou : le coucher recule de 30 min au plus à la fois', pas_max_min: 30 });
    horloge.regler('2026-11-03T20:50:00Z');
    const suite = (await api.post('/v1/exceptions/prix', web, { type: 'coucher', nuit: NUIT, heure: '23:00', raison: RAISON })).corps.prix;
    expect(suite).toMatchObject({ admissible: false, motif_refus: 'après le verrou, le coucher recule de 0h30 au plus à la fois : 22:20 au plus tard' });
    horloge.regler(APRES_VERROU);
    const planning = (await api.get('/v1/planning', pc)).corps;
    expect(planning.segments[0]).toMatchObject({ mode: 'EVENING_FREE', fin: '2026-11-03T21:00:00Z' });
    expect(planning.segments[1]).toMatchObject({ mode: 'NIGHT_LOCK', debut: '2026-11-03T21:00:00Z' });
  });

  it('sous 6 h : refus avec ce qu\'on peut retirer demain, et le mode proposé', async () => {
    horloge.regler('2026-11-03T20:45:00Z');
    // Lever 05:30 : un coucher à 23:45 laisserait 5 h 45. Le pas de 30 min le refuse d'abord ; on
    // regarde donc le refus du plancher depuis une soirée déjà repoussée à 23:30.
    for (const [heure, le] of [['22:00', '2026-11-03T20:45:00Z'], ['22:30', '2026-11-03T21:05:00Z'], ['23:00', '2026-11-03T21:35:00Z'], ['23:30', '2026-11-03T22:05:00Z']] as const) {
      horloge.regler(le);
      const prix = (await api.post('/v1/exceptions/prix', web, { type: 'coucher', nuit: NUIT, heure })).corps.prix;
      const ok = await api.post('/v1/exceptions', web, { type: 'coucher', nuit: NUIT, heure, raison: RAISON, phrase: prix.phrase_attendue });
      expect(ok.statut).toBe(201);
    }
    horloge.regler('2026-11-03T22:35:00Z');
    const prix = (await api.post('/v1/exceptions/prix', web, { type: 'coucher', nuit: NUIT, heure: '00:00', raison: RAISON })).corps.prix;
    expect(prix).toMatchObject({ admissible: false, motif_refus: 'sommeil prévu 5h30, sous le plancher de nuit de 6h00', sous_plancher_possible: true });
    expect(prix.retirables).toEqual([{ date: '2026-11-04', engagement: 'sport', nom: 'Sport', lever_apres: '2026-11-04T05:30:00Z', gain_min: 60, raison_exigee: true }]);
  });

  it('renoncer au coucher : journalisé, visible au statut, appliqué par le PC, fini par « Je vais dormir »', async () => {
    const prix = (await api.post('/v1/exceptions/prix', web, { type: 'sous_plancher' })).corps;
    expect(prix.demande).toEqual({ type: 'sous_plancher', nuit: NUIT });
    expect(prix.prix).toMatchObject({ friction: 'sous_plancher', friction_manquante: true, raison_min: 200, phrase_attendue: PHRASE_MODE });
    expect((await api.post('/v1/exceptions', web, { type: 'sous_plancher', raison: RAISON, phrase: PHRASE_MODE })).statut).toBe(422);
    const r = await api.post('/v1/exceptions', web, { type: 'sous_plancher', raison: LONGUE, phrase: PHRASE_MODE });
    expect(r.statut).toBe(201);
    expect(await env.DB.prepare('SELECT jour, type, pendant_nuit, nuit_decision, raison FROM exceptions').first()).toEqual({
      jour: NUIT, type: 'sous_plancher', pendant_nuit: 1, nuit_decision: NUIT, raison: LONGUE,
    });

    horloge.regler('2026-11-03T23:30:00Z'); // 00:30 locale
    const s = (await api.get('/v1/statut', web)).corps;
    expect(s.phase).toBe('sans_coucher');
    expect(s.journee).toMatchObject({ sous_plancher_depuis: APRES_VERROU, coucher_applique: '2026-11-04T04:30:00Z', lever_suivant: '2026-11-04T04:30:00Z', dette_nuit_min: 480 });
    expect(s.actions).toMatchObject({
      je_vais_dormir: { disponible: true, motif: null },
      decaler_coucher: { mode: 'indisponible' },
      sous_plancher: { disponible: false, en_cours: true },
    });
    expect(s.reports_coucher_semaine.reports).toEqual([
      { nuit: NUIT, le: APRES_VERROU, avant: '2026-11-03T20:30:00Z', apres: '2026-11-04T04:30:00Z', raison: LONGUE, sans_coucher: true },
    ]);
    const principal = s.appareils.find((a: { nom: string }) => a.nom === 'pc_linux');
    expect(principal).toMatchObject({ mode: 'SHORT_NIGHT' });
    const planning = (await api.get('/v1/planning', pc)).corps;
    expect(planning.segments[0]).toMatchObject({
      mode: 'SHORT_NIGHT',
      fin: '2026-11-04T04:30:00Z',
      actions: { verrouiller_session: false, noir_et_blanc: true, fermer_programmes: ['com.spotify.Client'], bloquer_domaines: ['open.spotify.com'] },
    });
    // Le client PC sait depuis quand le coucher est levé, et d'où compter le sommeil perdu.
    expect(planning.sans_coucher).toEqual({ depuis: APRES_VERROU, coucher_prevu: '2026-11-03T20:30:00Z', jusqua: '2026-11-04T04:30:00Z' });

    const dormir = await api.post('/v1/exceptions', web, { type: 'avancer_coucher' });
    expect(dormir.statut).toBe(201);
    expect(dormir.corps.prix).toMatchObject({ friction: 'aucune', dette_avant_min: 480, dette_apres_min: 180 });
    const apres = (await api.get('/v1/statut', web)).corps;
    expect(apres.phase).toBe('nuit');
    expect(apres.journee).toMatchObject({ sous_plancher_depuis: null, coucher_applique: '2026-11-03T23:30:00Z' });
    const nuit = (await api.get('/v1/planning', pc)).corps;
    expect(nuit.segments[0]).toMatchObject({ mode: 'NIGHT_LOCK', actions: { verrouiller_session: true } });
    expect(nuit).not.toHaveProperty('sans_coucher');
  });

  it('la photo de la nuit se prend dès l\'entrée dans le mode, même avant le coucher', async () => {
    horloge.regler('2026-11-03T19:00:00Z'); // 20:00 locale : soirée ouverte, coucher à 21:30
    expect((await api.post('/v1/exceptions', web, { type: 'sous_plancher', raison: LONGUE, phrase: PHRASE_MODE })).statut).toBe(201);
    const maintenant = horloge.maintenant();
    await photoDeLaNuit(env.DB, api.deps, 'alice', await chargerContexte(env.DB, 'alice', maintenant), maintenant);
    expect(await env.DB.prepare('SELECT nuit, coucher_prevu, coucher_applique, decision_de_nuit FROM nuits').first()).toEqual({
      nuit: NUIT, coucher_prevu: '2026-11-03T20:30:00Z', coucher_applique: '2026-11-04T04:30:00Z', decision_de_nuit: 1,
    });
  });
});

describe('sans sommeil.nuit : rien ne change', () => {
  const horloge = Horloge.a(APRES_VERROU);
  const api = client(horloge);

  it('ni mode proposé, ni report après le verrou, ni clé nouvelle dans le planning', async () => {
    horloge.regler(APRES_VERROU);
    await installerConfig();
    const web = await creerJeton('interface', 'web');
    const pc = await creerJeton('appareil', 'pc_linux', 'pc_linux');
    const s = (await api.get('/v1/statut', web)).corps;
    expect(s.actions).not.toHaveProperty('sous_plancher');
    expect(s.actions.decaler_coucher).toEqual({ mode: 'indisponible', motif: 'la nuit a commencé à 21:30 : le verrou est posé, le coucher ne recule plus' });
    const refus = await api.post('/v1/exceptions', web, { type: 'sous_plancher', raison: LONGUE, phrase: PHRASE_MODE });
    expect(refus.statut).toBe(422);
    expect(refus.corps.message).toBe("renoncer au coucher n'est pas prévu par la configuration (sommeil.nuit.sous_plancher)");
    const actions = (await api.get('/v1/planning', pc)).corps.segments[0].actions;
    expect(Object.keys(actions).sort()).toEqual(['bloquer_domaines', 'fermer_comptes_hors_travail', 'verrouiller_session']);
  });
});
