import { beforeEach, describe, expect, it } from 'vitest';
import { CLES_APPAREIL, CLES_JOURNEE, CLES_STATUT } from '../src/cles-statut';
import { appareilPrincipal, vueTachesBloquantes } from '../src/planning';
import { moteur } from '../../core/src/index';
import type { Config } from '../../core/src/types';
import { Horloge, MARDI, client, configExemple, creerJeton, exempleYaml, installerConfig, poserTaches, remplacer, tache } from './aides';

function moteurValider(yaml: string): Config {
  const r = moteur.validerConfig(yaml);
  if (!r.ok) throw new Error(r.erreurs.join(' ; '));
  return r.config;
}

const RAISON = 'Une raison suffisamment longue pour dépasser les cinquante caractères.';

// Mardi 03/11 (Europe/Paris, UTC+1) : ouverture 19:30 (18:30Z), coucher 21:30 (20:30Z).
// Mercredi 04/11 : sport 06:00 (réveil 05:30), travail réveil 06:30.
describe('GET /v1/statut : phase, actions, engagements de demain, nuits', () => {
  const horloge = Horloge.a(MARDI.matin);
  const api = client(horloge);
  let web: string;

  beforeEach(async () => {
    horloge.regler(MARDI.matin);
    await installerConfig();
    web = await creerJeton('interface', 'web');
  });

  it('renvoie exactement les champs listés dans cles-statut.ts (la web app vérifie qu’elle les reprend tous)', async () => {
    const r = await api.get('/v1/statut', web);
    const tries = (x: readonly string[]) => [...x].sort();
    expect(tries(Object.keys(r.corps))).toEqual(tries(CLES_STATUT));
    expect(tries(Object.keys(r.corps.journee))).toEqual(tries(CLES_JOURNEE));
    for (const a of r.corps.appareils) expect(tries(Object.keys(a))).toEqual(tries(CLES_APPAREIL));
  });

  it('journée : je_vais_dormir disponible, décalage sur raison', async () => {
    const r = await api.get('/v1/statut', web);
    expect(r.corps.phase).toBe('journee');
    expect(r.corps.actions).toEqual({
      je_vais_dormir: { disponible: true, motif: null },
      decaler_coucher: { mode: 'raison', motif: null },
    });
  });

  it('soirée : décision de nuit, toujours disponible après un premier report (02/12)', async () => {
    horloge.regler('2026-11-03T19:00:00Z');
    const r = await api.get('/v1/statut', web);
    expect(r.corps.phase).toBe('soiree');
    expect(r.corps.actions.je_vais_dormir).toEqual({ disponible: true, motif: null });
    expect(r.corps.actions.decaler_coucher).toEqual({
      mode: 'decision_de_nuit',
      motif: 'soirée ouverte depuis 19:30',
    });
    const decision = await api.post('/v1/exceptions', web, { type: 'coucher', nuit: '2026-11-03', heure: '22:00', raison: RAISON });
    expect(decision.statut).toBe(201);
    const apres = await api.get('/v1/statut', web);
    expect(apres.corps.journee.decision_de_nuit_prise).toBe(true);
    expect(apres.corps.actions.decaler_coucher.mode).toBe('decision_de_nuit');
  });

  it('nuit : je_vais_dormir indisponible, et la demande est refusée sans exiger de décision de nuit', async () => {
    horloge.regler('2026-11-03T21:49:00Z'); // 22:49, coucher 21:30
    const r = await api.get('/v1/statut', web);
    expect(r.corps.phase).toBe('nuit');
    expect(r.corps.actions.je_vais_dormir).toEqual({ disponible: false, motif: 'la nuit a déjà commencé à 21:30' });
    expect(r.corps.actions.decaler_coucher).toEqual({
      mode: 'indisponible',
      motif: 'la nuit a commencé à 21:30 : le verrou est posé, le coucher ne recule plus',
    });
    const dormir = await api.post('/v1/exceptions', web, { type: 'avancer_coucher' });
    expect(dormir.statut).toBe(422);
    expect(dormir.corps).toMatchObject({
      erreur: 'exception_refusee',
      message: 'la nuit a déjà commencé à 21:30',
      prix: { admissible: false, friction: 'aucune', coucher_apres: MARDI.coucher },
    });
  });

  it('appareils : session possible ou motif (§4.5)', async () => {
    const possibilites = async () =>
      Object.fromEntries(
        (await api.get('/v1/statut', web)).corps.appareils.map((a: { nom: string; session_possible: boolean; session_motif: string | null }) => [
          a.nom,
          [a.session_possible, a.session_motif],
        ]),
      );
    expect(await possibilites()).toEqual({
      pc_linux: [true, null],
      pc_windows: [false, 'aucun compte de travail sur ce PC'],
      iphone: [true, null],
    });
    horloge.regler('2026-11-03T21:00:00Z');
    expect(await possibilites()).toEqual({
      pc_linux: [false, "Nuit jusqu'à 05:30"],
      pc_windows: [false, 'aucun compte de travail sur ce PC'],
      iphone: [false, "Nuit jusqu'à 05:30"],
    });
  });

  it('engagements de demain : routine et exceptions appliquées', async () => {
    expect((await api.get('/v1/statut', web)).corps.engagements_demain).toEqual([
      { id: 'sport', nom: 'Sport', reveil: '2026-11-04T04:30:00Z', heure: '2026-11-04T05:00:00Z', obligatoire: true, sans_heure: false, origine: 'routine' },
      { id: 'travail', nom: 'Travail', reveil: '2026-11-04T05:30:00Z', heure: null, obligatoire: true, sans_heure: false, origine: 'routine' },
    ]);
    await api.post('/v1/exceptions', web, { type: 'retire', date: '2026-11-04', engagement: 'travail', raison: RAISON });
    await api.post('/v1/exceptions', web, { type: 'ajoute', date: '2026-11-04', libelle: 'Dentiste', heure: '08:00', preparation_min: 45, obligatoire: false });
    expect((await api.get('/v1/statut', web)).corps.engagements_demain).toEqual([
      { id: 'sport', nom: 'Sport', reveil: '2026-11-04T04:30:00Z', heure: '2026-11-04T05:00:00Z', obligatoire: true, sans_heure: false, origine: 'routine' },
      { id: 'Dentiste', nom: 'Dentiste', reveil: '2026-11-04T06:15:00Z', heure: '2026-11-04T07:00:00Z', obligatoire: false, sans_heure: false, origine: 'exception' },
    ]);
  });

  it('nuits : les 7 dernières nuits terminées, avec les exceptions enregistrées ; dette cumulée', async () => {
    // Dimanche 01/11, avant l'ouverture (14:00) : coucher 22:00 au lieu de 21:30 → 30 min de dette.
    horloge.regler('2026-11-01T10:00:00Z');
    expect((await api.post('/v1/exceptions', web, { type: 'coucher', nuit: '2026-11-01', heure: '22:00', raison: RAISON })).statut).toBe(201);
    horloge.regler(MARDI.matin);
    const r = await api.get('/v1/statut', web);
    expect(r.corps.nuits.map((n: { nuit: string }) => n.nuit)).toEqual([
      '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02',
    ]);
    expect(r.corps.nuits.find((n: { nuit: string }) => n.nuit === '2026-11-01').dette_min).toBe(30);
    expect(r.corps.dette_cumulee_min).toBe(r.corps.nuits.reduce((s: number, n: { dette_min: number }) => s + n.dette_min, 0));
    expect(r.corps.dette_cumulee_min).toBe(30);
  });

  it('appareils : jusqua = fin du segment en cours', async () => {
    const pc = await creerJeton('appareil', 'pc_linux');
    const planning = await api.get('/v1/planning', pc);
    const r = await api.get('/v1/statut', web);
    const pcLinux = r.corps.appareils.find((a: { nom: string }) => a.nom === 'pc_linux');
    expect(pcLinux.jusqua).toBe(planning.corps.segments[0].fin);
    expect(pcLinux.jusqua).toBe(MARDI.ouverture);
    for (const a of r.corps.appareils) expect(Date.parse(a.jusqua)).toBeGreaterThan(Date.parse(MARDI.matin));
  });

  it('exemple complet', async () => {
    horloge.regler('2026-11-03T19:00:00Z');
    const r = await api.get('/v1/statut', web);
    expect(r.corps).toMatchObject({
      phase: 'soiree',
      nuits: expect.any(Array),
      dette_cumulee_min: 0,
      engagements_demain: [{ id: 'sport' }, { id: 'travail' }],
    });
    expect(r.corps.appareils.map((a: { jusqua: string }) => a.jusqua)).toEqual([MARDI.coucher, MARDI.coucher, MARDI.coucher]);
  });

  it('parcours et sortie : MORNING_LOCK à 18:00, planning pas fait ; appareil principal', async () => {
    await poserTaches([tache({ id: 'plan', etiquettes: ['planning'], priorite: 'p4' })]);
    horloge.regler('2026-11-03T17:00:00Z');
    const r = await api.get('/v1/statut', web);
    expect(r.corps.appareil_principal).toBe('pc_linux');
    const pc = r.corps.appareils.find((a: { nom: string }) => a.nom === 'pc_linux');
    expect(pc.mode).toBe('MORNING_LOCK');
    expect(pc.session_motif).toBe('Journée verrouillée : planning du jour à faire');
    expect(pc.sortie).toEqual({ texte: 'dès que le planning du jour est fait', certaine: false, au_plus_tard: MARDI.coucher });
    expect(pc.parcours[1]).toEqual({
      mode: 'MORNING_LOCK',
      nom: 'Journée verrouillée',
      applicable: true,
      actif: true,
      logique: 'pas',
      // Le fait positif et son état réel ; `niee` porte la négation du mode.
      conditions: [{ type: 'planning', libelle: 'Planning du jour', vraie: false, detail: 'à faire', a: null, niee: true }],
    });
    expect(pc.parcours.map((m: { mode: string }) => m.mode)).toEqual(['NIGHT_LOCK', 'MORNING_LOCK', 'EVENING_FREE', 'WORK']);
    const iphone = r.corps.appareils.find((a: { nom: string }) => a.nom === 'iphone');
    expect(iphone.mode).toBe('WORK');
    expect(iphone.parcours[1]).toMatchObject({ mode: 'MORNING_LOCK', applicable: false, actif: false });
    expect(iphone.sortie).toEqual({ texte: 'à 19:30', certaine: true, au_plus_tard: MARDI.ouverture });
  });

  it('taches_bloquantes : les 3 prioritaires les plus importantes (P1 puis échéance), et le total', async () => {
    await poserTaches([
      tache({ id: 'p2-vieille', priorite: 'p2', echeance: '2026-10-20' }),
      tache({ id: 'p1-jour', priorite: 'p1', echeance: '2026-11-03', contenu: 'Envoyer le devis' }),
      tache({ id: 'p1-retard', priorite: 'p1', echeance: '2026-10-28' }),
      tache({ id: 'p2-jour', priorite: 'p2', echeance: '2026-11-03' }),
      tache({ id: 'p3', priorite: 'p3', echeance: '2026-10-01' }),
      tache({ id: 'demain', priorite: 'p1', echeance: '2026-11-04' }),
    ]);
    const r = await api.get('/v1/statut', web);
    expect(r.corps.taches_bloquantes).toEqual({
      prioritaires: {
        total: 4,
        taches: [
          { id: 'p1-retard', titre: 'Tâche p1-retard', priorite: 'p1', echeance: '2026-10-28', en_retard: true },
          { id: 'p1-jour', titre: 'Envoyer le devis', priorite: 'p1', echeance: '2026-11-03', en_retard: false },
          { id: 'p2-vieille', titre: 'Tâche p2-vieille', priorite: 'p2', echeance: '2026-10-20', en_retard: true },
        ],
      },
      retard: { total: 0, taches: [] },
    });
    // Le même compte que la condition : « 4 tâches restantes dont 2 en retard ».
    const pc = r.corps.appareils.find((a: { nom: string }) => a.nom === 'pc_linux');
    const soiree = pc.parcours.find((m: { mode: string }) => m.mode === 'EVENING_FREE');
    expect(soiree.conditions.find((c: { type: string }) => c.type === 'prioritaires').detail).toBe('4 tâches restantes dont 2 en retard');
  });

  it('taches_bloquantes : les retards de la photo encore ouverts', () => {
    const faits = {
      recupereLe: '2026-11-08T00:00:00Z',
      reports: [],
      taches: [
        tache({ id: 'a', priorite: 'p4', echeance: '2026-11-01' }),
        tache({ id: 'b', priorite: 'p2', echeance: '2026-11-08' }),
        tache({ id: 'c', priorite: 'p1', echeance: '2026-11-02', terminee: true }),
      ],
      photosRetards: { '2026-11-08': ['a', 'b', 'c'] },
    };
    expect(vueTachesBloquantes(configExemple(), faits, '2026-11-08').retard).toEqual({
      total: 2,
      taches: [
        { id: 'b', titre: 'Tâche b', priorite: 'p2', echeance: '2026-11-08', en_retard: false },
        { id: 'a', titre: 'Tâche a', priorite: 'p4', echeance: '2026-11-01', en_retard: true },
      ],
    });
  });

  it('sortie : nuit, certaine au lever', async () => {
    horloge.regler('2026-11-03T21:00:00Z');
    const pc = (await api.get('/v1/statut', web)).corps.appareils[0];
    expect(pc.mode).toBe('NIGHT_LOCK');
    expect(pc.sortie).toEqual({ texte: 'au lever, 05:30', certaine: true, au_plus_tard: '2026-11-04T04:30:00Z' });
  });

  it('appareil principal : premier appareil si aucun PC n\'a de compte de travail', () => {
    const config = configExemple();
    config.appareils.pc_linux!.comptesDeTravail = [];
    expect(appareilPrincipal(config)).toBe('pc_linux');
    config.appareils.pc_windows!.comptesDeTravail = ['alice'];
    expect(appareilPrincipal(config)).toBe('pc_windows');
  });
});

// Soirée au prorata (02/12, CDC §17) : config d'exemple avec EVENING_FREE réécrit (heure normale
// coucher − 3 h = 18:30, soit 17:30Z ; rien fait coucher − 30 min = 21:00, soit 20:00Z).
const EVENING_FREE_TOUT_OU_RIEN = `    quand:
      tous:
        - { heure: { apres: "$ouverture", decale_par: prix_du_report } }
        - prioritaires_faites
        - recap_fait
    effets: {}
    parametres: { ouverture: "$coucher - 2h" }`;
const EVENING_FREE_PRORATA = `    quand:
      heure:
        apres: "$ouverture"
        decale_par: prix_du_report
        prorata: { rien_fait: "$coucher - 30min", plancher_bonus: "16:00" }
    effets: {}
    parametres: { ouverture: "$coucher - 3h" }`;

describe('GET /v1/statut : soirée au prorata des P1/P2 (02/12)', () => {
  const horloge = Horloge.a(MARDI.matin);
  const api = client(horloge);
  let web: string;

  beforeEach(async () => {
    const r = moteurValider(remplacer(exempleYaml, EVENING_FREE_TOUT_OU_RIEN, EVENING_FREE_PRORATA));
    await installerConfig(r);
    web = await creerJeton('interface', 'web');
  });

  it('1 P1 sur 2 faite : ouverture à mi-chemin, soirée ouverte malgré la P1 restante', async () => {
    await poserTaches([
      tache({ id: 'a', terminee: true, termineeLe: '2026-11-03T09:00:00Z' }),
      tache({ id: 'b' }),
    ]);
    horloge.regler('2026-11-03T18:44:00Z');
    const avant = await api.get('/v1/statut', web);
    expect(avant.corps.journee.ouverture).toBe('2026-11-03T18:45:00Z');
    expect(avant.corps.phase).toBe('journee');
    horloge.regler('2026-11-03T18:46:00Z');
    const apres = await api.get('/v1/statut', web);
    expect(apres.corps.phase).toBe('soiree');
    const pc = apres.corps.appareils.find((a: { nom: string }) => a.nom === 'pc_linux');
    expect(pc.mode).toBe('EVENING_FREE');
    expect(pc.parcours.find((m: { mode: string }) => m.mode === 'EVENING_FREE').conditions[0]).toMatchObject({
      type: 'heure',
      detail: '1/2 tâches P1/P2 faites',
      vraie: true,
    });
  });

  it('récurrente P2 cochée aujourd\'hui (échéance suivante) et 2 P1 ouvertes : 1/3', async () => {
    await poserTaches([
      tache({ id: 'prospect', priorite: 'p2', echeance: '2026-11-10', cocheeLe: ['2026-11-03T09:00:00Z'] }),
      tache({ id: 'a' }),
      tache({ id: 'b' }),
    ]);
    const r = await api.get('/v1/statut', web);
    expect(r.corps.journee.ouverture).toBe('2026-11-03T19:10:00Z');
    expect(r.corps.soiree).toEqual({
      ouverture: '2026-11-03T19:10:00Z',
      prorata: [{
        taches: 'prioritaires', faites: 1, total: 3, ouverture: '2026-11-03T19:10:00Z',
        si_tout_fait: '2026-11-03T17:30:00Z', si_rien_fait: '2026-11-03T20:00:00Z', bonus_des: '2026-11-03T15:00:00Z', report_min: 0,
      }],
    });
  });

  it('aucune faite : la soirée n\'ouvre qu\'à coucher − 30 min', async () => {
    await poserTaches([tache({ id: 'a' }), tache({ id: 'b' })]);
    expect((await api.get('/v1/statut', web)).corps.journee.ouverture).toBe('2026-11-03T20:00:00Z');
  });
});
