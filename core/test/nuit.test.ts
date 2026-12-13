// La nuit du 12/12 (CDC §18) : reculer le coucher après le verrou, proposer de retirer un
// engagement du lendemain, renoncer au coucher (mode « sous le plancher », dit « −6 h »).
// Tout dépend de `sommeil.nuit` : absent, les règles du 02/12 tiennent (exceptions.test.ts).
import { describe, expect, it } from 'vitest';
import { lireConfig, validerConfig } from '../src/config';
import { etat } from '../src/etat';
import { debutDePhrase, memePhrase, prixException, reportsDuCoucher, verrouDejaPose } from '../src/exceptions';
import { sortie } from '../src/explication';
import { journee, journeeCourante } from '../src/journee';
import { planifier } from '../src/planning';
import type { Exception } from '../src/types';
import { contexte as contexteExemple, EXEMPLE, exception, faits, remplacer, tache } from './aides';

const MODES = 'modes: [NIGHT_LOCK, MORNING_LOCK, EVENING_FREE, WORK]';
/** La configuration d'exemple, avec la nuit du 12/12 : pas de 30 min, mode sans coucher, sport retirable. */
function yamlDeNuit(nuit = `  nuit:
    apres_verrou: { pas_max: "30min", raison_min: 100 }
    sous_plancher: { raison_min: 200 }
    retirables: [sport]
`): string {
  let yaml = remplacer(EXEMPLE, '  ecart_lever_max: "2h"\n', `  ecart_lever_max: "2h"\n${nuit}`);
  yaml = remplacer(yaml, '  safari:    { nom: Safari,   iphone: com.apple.mobilesafari }\n', `  safari:    { nom: Safari,   iphone: com.apple.mobilesafari }
  musique:   { nom: Spotify,  domaines: [open.spotify.com], programmes: [com.spotify.Client, spotify] }
`);
  yaml = remplacer(yaml, 'modes:\n  NIGHT_LOCK:', `modes:
  SHORT_NIGHT:
    quand: sous_plancher
    effets: { bloque: [musique], ferme_programmes: [musique], noir_et_blanc: true }
  NIGHT_LOCK:`);
  return yaml.split(MODES).join('modes: [SHORT_NIGHT, NIGHT_LOCK, MORNING_LOCK, EVENING_FREE, WORK]');
}
const CONFIG = lireConfig(yamlDeNuit());
const contexte = (maintenant: string, partiel: Parameters<typeof contexteExemple>[1] = {}) => contexteExemple(maintenant, { config: CONFIG, ...partiel });

// Nuit du mardi 03/11 : coucher 21:30 (20:30Z), lever mercredi 05:30 (sport à 06:00) ; sans le sport, 06:30.
const NUIT = '2026-11-03';
const APRES_VERROU = '2026-11-03T20:40:00Z'; // 21:40 locale, verrou posé depuis 10 min
const RAISON = 'x'.repeat(100);
const LONGUE = 'y'.repeat(200);
const UNE_FAITE = faits({ taches: [tache({ priorite: 'p1', echeance: NUIT, terminee: true, termineeLe: '2026-11-03T10:00:00Z' })] });
const coucher = (heure: string) => ({ type: 'coucher' as const, nuit: NUIT, heure });
const SOUS = { type: 'sous_plancher' as const, nuit: NUIT };
const enMode = (le = APRES_VERROU): Exception => ({ ...exception(SOUS, le, true), nuitDecision: NUIT, raison: LONGUE });

describe('nuit — reculer le coucher après le verrou', () => {
  it('sans sommeil.nuit : la nuit commencée ne se rouvre pas (règle du 02/12)', () => {
    const p = prixException(contexteExemple(APRES_VERROU, { faits: UNE_FAITE }), coucher('22:00'), { raison: RAISON });
    expect(p).toMatchObject({ admissible: false, friction: 'aucune', motifRefus: 'la nuit a commencé à 21:30 : le verrou est posé, le coucher ne recule plus' });
  });

  it('prix affiché avant de payer : heure limite, longueur de raison, phrase à recopier', () => {
    const p = prixException(contexte(APRES_VERROU, { faits: UNE_FAITE }), coucher('22:00'));
    expect(p).toMatchObject({
      admissible: false,
      friction: 'verrou',
      frictionManquante: true,
      motifRefus: "raison d'au moins 100 caractères exigée (0 fournis)",
      raisonMin: 100,
      coucherAuPlusTard: '2026-11-03T21:10:00Z',
      phraseAttendue: 'Je repousse mon coucher à 22:00 et je dormirai 7h30 au lieu de 8h00.',
      coucherAvant: '2026-11-03T20:30:00Z',
      coucherApres: '2026-11-03T21:00:00Z',
    });
  });

  it('la raison puis la phrase : il faut les deux ; la phrase se compare sans casse, accents ni ponctuation', () => {
    const c = contexte(APRES_VERROU, { faits: UNE_FAITE });
    // Une raison de 50 caractères ne suffit plus.
    expect(prixException(c, coucher('22:00'), { raison: 'x'.repeat(60) }).motifRefus).toBe("raison d'au moins 100 caractères exigée (60 fournis)");
    const sansPhrase = prixException(c, coucher('22:00'), { raison: RAISON });
    expect(sansPhrase).toMatchObject({ admissible: false, friction: 'verrou', frictionManquante: true, motifRefus: 'la phrase recopiée ne correspond pas à la phrase demandée' });
    expect(prixException(c, coucher('22:00'), { raison: RAISON, phrase: 'Je repousse mon coucher à 22:00 et je dormirai 7h00 au lieu de 8h00.' }).admissible).toBe(false);
    const ok = prixException(c, coucher('22:00'), { raison: RAISON, phrase: '  je repousse mon coucher a 22:00 et je dormirai 7H30 au lieu de 8h00' });
    expect(ok).toMatchObject({ admissible: true, friction: 'verrou', nuitDecision: NUIT });
    expect(memePhrase('Je me lève à 05:30.', 'je me leve a 0530')).toBe(true);
    expect(memePhrase('Je me lève à 05:30.', 'je me leve a 0630')).toBe(false);
    // En cours de frappe : un début juste n'est pas une faute.
    expect(debutDePhrase('je me lev', 'Je me lève à 05:30.')).toBe(true);
    expect(debutDePhrase('', 'Je me lève à 05:30.')).toBe(true);
    expect(debutDePhrase('je me couche', 'Je me lève à 05:30.')).toBe(false);
  });

  it('par petits pas : au plus 30 min à partir de maintenant, jamais une heure déjà passée', () => {
    const c = contexte(APRES_VERROU, { faits: UNE_FAITE });
    const trop = prixException(c, coucher('22:15'), { raison: RAISON });
    expect(trop).toMatchObject({ admissible: false, friction: 'aucune', coucherAuPlusTard: '2026-11-03T21:10:00Z' });
    expect(trop.motifRefus).toBe('après le verrou, le coucher recule de 0h30 au plus à la fois : 22:10 au plus tard');
    expect(prixException(c, coucher('22:10')).frictionManquante).toBe(true);
    expect(prixException(c, coucher('21:35')).motifRefus).toBe('21:35 est déjà passé');
  });

  it('autant de fois que nécessaire : chaque report repart de maintenant, chacun est une décision de nuit', () => {
    const premier: Exception = { ...exception(coucher('22:00'), APRES_VERROU, true), nuitDecision: NUIT, raison: RAISON };
    // 22:05 : la nuit a recommencé à 22:00. Le pas se compte depuis 22:05.
    const c = contexte('2026-11-03T21:05:00Z', { exceptions: [premier], faits: UNE_FAITE });
    const p = prixException(c, coucher('22:30'), { raison: RAISON, phrase: 'Je repousse mon coucher à 22:30 et je dormirai 7h00 au lieu de 8h00.' });
    expect(p).toMatchObject({ admissible: true, friction: 'verrou', nuitDecision: NUIT, coucherAvant: '2026-11-03T21:00:00Z', coucherApres: '2026-11-03T21:30:00Z' });
    // Entre les deux (21:50, avant le nouveau coucher), la soirée est rouverte, mais le verrou de
    // cette nuit a déjà été posé : mêmes règles qu'après lui (sinon le premier petit pas ouvrirait
    // la porte aux reports ordinaires). Le pas se compte toujours depuis maintenant.
    const rouverte = contexte('2026-11-03T20:50:00Z', { exceptions: [premier], faits: UNE_FAITE });
    expect(verrouDejaPose(rouverte, NUIT)).toBe(true);
    expect(prixException(rouverte, coucher('23:00'), { raison: 'x'.repeat(50) }).motifRefus).toBe('après le verrou, le coucher recule de 0h30 au plus à la fois : 22:20 au plus tard');
    const entre = prixException(rouverte, coucher('22:20'), { raison: 'x'.repeat(50) });
    expect(entre).toMatchObject({ admissible: false, friction: 'verrou', frictionManquante: true, motifRefus: "raison d'au moins 100 caractères exigée (50 fournis)" });
    expect(prixException(rouverte, coucher('22:20'), { raison: RAISON, phrase: entre.phraseAttendue })).toMatchObject({ admissible: true, friction: 'verrou' });
    // Un coucher repoussé AVANT le verrou (soirée ordinaire) ne compte pas : le verrou n'a pas été posé.
    const avantVerrou: Exception = { ...exception(coucher('22:00'), '2026-11-03T19:00:00Z', true), nuitDecision: NUIT };
    const soiree = contexte('2026-11-03T19:30:00Z', { exceptions: [avantVerrou], faits: UNE_FAITE });
    expect(verrouDejaPose(soiree, NUIT)).toBe(false);
    expect(prixException(soiree, coucher('23:00'), { raison: 'x'.repeat(50) })).toMatchObject({ admissible: true, friction: 'raison' });
    // Sans la clé de configuration, rien n'est même regardé.
    expect(prixException(contexteExemple('2026-11-03T19:30:00Z', { exceptions: [avantVerrou], faits: UNE_FAITE }), coucher('23:00'), { raison: 'x'.repeat(50) }).friction).toBe('raison');
  });

  it('se coucher plus tôt reste libre après le verrou', () => {
    const repousse: Exception = { ...exception(coucher('22:00'), APRES_VERROU, true), nuitDecision: NUIT };
    const p = prixException(contexte('2026-11-03T20:45:00Z', { exceptions: [repousse] }), { type: 'avancer_coucher', nuit: NUIT, a: '2026-11-03T20:45:00Z' });
    expect(p).toMatchObject({ admissible: true, friction: 'aucune' });
  });
});

describe('nuit — sous le plancher : retirer d\'abord, renoncer au coucher ensuite', () => {
  // 23:25 locale : après deux reports, coucher à 23:30. Lever 05:30 : 6 h pile.
  const reports: Exception[] = ['22:00', '22:30', '23:00', '23:30'].map((h, i) => ({
    ...exception(coucher(h), `2026-11-03T${20 + Math.floor((40 + i * 30) / 60)}:${String((40 + i * 30) % 60).padStart(2, '0')}:00Z`, true),
    nuitDecision: NUIT,
  }));
  const TARD = '2026-11-03T22:35:00Z'; // 23:35 locale, verrou retombé à 23:30

  it('le report qui passerait sous 6 h est refusé, avec ce qu\'on peut retirer demain et le mode possible', () => {
    const p = prixException(contexte(TARD, { exceptions: reports, faits: UNE_FAITE }), coucher('00:00'), { raison: RAISON });
    expect(p).toMatchObject({ admissible: false, friction: 'raison', motifRefus: 'sommeil prévu 5h30, sous le plancher de nuit de 6h00', sousPlancherPossible: true });
    expect(p.retirables).toEqual([
      { date: '2026-11-04', engagement: 'sport', nom: 'Sport', leverApres: '2026-11-04T05:30:00Z', gainMin: 60, raisonExigee: true },
    ]);
  });

  it('une fois le sport retiré, le même report passe (le verrou, lui, ne se rouvre pas tout seul)', () => {
    const retrait = prixException(contexte(TARD, { exceptions: reports, faits: UNE_FAITE }), { type: 'retire', date: '2026-11-04', engagement: 'sport' }, { raison: RAISON });
    expect(retrait).toMatchObject({ admissible: true, friction: 'raison', leverApres: '2026-11-04T05:30:00Z' });
    // Le coucher de cette nuit vient d'un report (heure fixe) : le retrait ne le déplace pas, le
    // verrou reste posé. Seul le lever recule.
    expect(retrait).toMatchObject({ coucherAvant: '2026-11-03T22:30:00Z', coucherApres: '2026-11-03T22:30:00Z' });
    expect(retrait.coucherFige).toBeUndefined();
    const apres: Exception[] = [...reports, exception({ type: 'retire', date: '2026-11-04', engagement: 'sport' }, TARD)];
    const c = contexte('2026-11-03T22:36:00Z', { exceptions: apres, faits: UNE_FAITE });
    const p = prixException(c, coucher('00:00'));
    expect(p).toMatchObject({ friction: 'verrou', frictionManquante: true, phraseAttendue: 'Je repousse mon coucher à 00:00 et je dormirai 6h30 au lieu de 8h00.' });
    expect(p.retirables).toBeUndefined();
  });

  it('les engagements obligatoires hors de la liste ne sont jamais proposés ; un facultatif l\'est', () => {
    // Mercredi : sport (dans la liste) et travail (obligatoire, hors liste). Le travail n'apparaît pas.
    const p = prixException(contexte(TARD, { exceptions: reports, faits: UNE_FAITE }), SOUS);
    expect(p.retirables?.map((r) => r.engagement)).toEqual(['sport']);
    // Sans liste : rien à proposer (le sport est obligatoire).
    const sansListe = lireConfig(yamlDeNuit('  nuit:\n    apres_verrou: { pas_max: "30min", raison_min: 100 }\n    sous_plancher: { raison_min: 200 }\n'));
    const q = prixException(contexteExemple(TARD, { config: sansListe, exceptions: reports, faits: UNE_FAITE }), SOUS);
    expect(q.retirables).toBeUndefined();
  });

  it('renoncer au coucher : la friction la plus forte, à partir de l\'ouverture de la soirée, pour la nuit en cours', () => {
    const c = contexte(TARD, { exceptions: reports, faits: UNE_FAITE });
    const phrase = 'Je renonce à mon coucher de cette nuit. Je me lève à 05:30 et chaque minute passée debout est du sommeil perdu.';
    const prix = prixException(c, SOUS);
    expect(prix).toMatchObject({ admissible: false, friction: 'sous_plancher', frictionManquante: true, raisonMin: 200, phraseAttendue: phrase });
    expect(prix.motifRefus).toBe("raison d'au moins 200 caractères exigée (0 fournis)");
    expect(prixException(c, SOUS, { raison: RAISON, phrase }).admissible).toBe(false); // 100 caractères : pas assez
    expect(prixException(c, SOUS, { raison: LONGUE }).motifRefus).toBe('la phrase recopiée ne correspond pas à la phrase demandée');
    const ok = prixException(c, SOUS, { raison: LONGUE, phrase });
    expect(ok).toMatchObject({ admissible: true, friction: 'sous_plancher', nuitDecision: NUIT, coucherApres: '2026-11-04T04:30:00Z', detteApresMin: 480 });
    // Trop tôt (avant l'ouverture de la soirée, 19:30 locale), ou pour une autre nuit.
    expect(prixException(contexte('2026-11-03T12:00:00Z'), SOUS, { raison: LONGUE, phrase }).motifRefus).toBe("on ne renonce au coucher qu'une fois la soirée ouverte, à 19:30");
    expect(prixException(c, { type: 'sous_plancher', nuit: '2026-11-04' }, { raison: LONGUE, phrase }).motifRefus).toBe("on ne renonce qu'au coucher de la nuit en cours");
    // Sans la clé de configuration : refusé.
    expect(prixException(contexteExemple(TARD), SOUS, { raison: LONGUE, phrase }).motifRefus).toBe("renoncer au coucher n'est pas prévu par la configuration (sommeil.nuit.sous_plancher)");
  });
});

describe('nuit — pendant le mode sans coucher', () => {
  const c = (maintenant: string, autres: Exception[] = []) => contexte(maintenant, { exceptions: [enMode(), ...autres], faits: UNE_FAITE });

  it('plus de coucher : la nuit ne commence pas avant le lever, la dette vaut une nuit entière', () => {
    const j = journeeCourante(c('2026-11-03T23:30:00Z')); // 00:30 locale
    expect(j).toMatchObject({ date: NUIT, coucherApplique: '2026-11-04T04:30:00Z', leverSuivant: '2026-11-04T04:30:00Z', detteNuitMin: 480, sousPlancherDepuis: APRES_VERROU });
    // Déjà en mode : pas une seconde fois.
    expect(prixException(c('2026-11-03T23:30:00Z'), SOUS).motifRefus).toBe('le coucher de cette nuit est déjà levé');
  });

  it('le mode de la configuration s\'applique : écran en noir et blanc, programmes fermés, pas de verrou', () => {
    const e = etat(c('2026-11-03T23:30:00Z'), 'pc_linux');
    expect(e.mode).toBe('SHORT_NIGHT');
    expect(e.actions).toEqual({
      bloquer_domaines: ['open.spotify.com'],
      verrouiller_session: false,
      fermer_comptes_hors_travail: false,
      noir_et_blanc: true,
      fermer_programmes: ['com.spotify.Client', 'spotify'],
    });
    expect(etat(c('2026-11-03T23:30:00Z'), 'iphone').actions).toEqual({ bloquer_apps: [] });
    // Sans le mode : la nuit normale, et aucune des deux clés nouvelles.
    const normal = etat(contexte('2026-11-03T23:30:00Z'), 'pc_linux');
    expect(normal.mode).toBe('NIGHT_LOCK');
    expect(normal.actions).not.toHaveProperty('noir_et_blanc');
    expect(normal.actions).not.toHaveProperty('fermer_programmes');
  });

  it('le planning tient le mode jusqu\'au lever, puis la journée reprend', () => {
    const segments = planifier(c('2026-11-03T23:30:00Z'), 'pc_linux', 8);
    expect(segments[0]).toMatchObject({ debut: '2026-11-03T23:30:00Z', fin: '2026-11-04T04:30:00Z', mode: 'SHORT_NIGHT' });
    expect(segments[1]?.mode).not.toBe('SHORT_NIGHT');
  });

  it('on en sort par « Je vais dormir » : libre, la nuit commence, la dette se recalcule', () => {
    const dormir = { type: 'avancer_coucher' as const, nuit: NUIT, a: '2026-11-04T00:30:00Z' }; // 01:30 locale
    const p = prixException(c('2026-11-04T00:30:00Z'), dormir);
    expect(p).toMatchObject({ admissible: true, friction: 'aucune', resserre: true, detteAvantMin: 480, detteApresMin: 240 });
    const ensuite = c('2026-11-04T00:31:00Z', [exception(dormir, '2026-11-04T00:30:00Z')]);
    expect(journeeCourante(ensuite)).toMatchObject({ coucherApplique: '2026-11-04T00:30:00Z', detteNuitMin: 240 });
    expect(journeeCourante(ensuite).sousPlancherDepuis).toBeUndefined();
    expect(etat(ensuite, 'pc_linux').mode).toBe('NIGHT_LOCK');
  });

  it('ce qui l\'explique : sortie par « Je vais dormir », au plus tard au lever', () => {
    expect(sortie(c('2026-11-03T23:30:00Z'), 'pc_linux')).toEqual({ texte: 'dès que « Je vais dormir » est validé', certaine: false, auPlusTard: '2026-11-04T04:30:00Z' });
    // Hors du mode, il n'est jamais proposé comme une issue.
    expect(sortie(contexte('2026-11-03T12:00:00Z'), 'pc_linux').texte).not.toContain('coucher de cette nuit');
  });

  it('retirer un engagement du lendemain reste possible : le plancher ne joue plus', () => {
    const p = prixException(c('2026-11-03T23:30:00Z'), { type: 'retire', date: '2026-11-04', engagement: 'sport' }, { raison: RAISON });
    expect(p).toMatchObject({ admissible: true, leverApres: '2026-11-04T05:30:00Z' });
  });

  it('compté avec les reports de la semaine', () => {
    const reports = reportsDuCoucher(c('2026-11-04T08:00:00Z'), '2026-11-01', '2026-11-07');
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ nuit: NUIT, avant: '2026-11-03T20:30:00Z', apres: '2026-11-04T04:30:00Z', sansCoucher: true, raison: LONGUE });
  });

  it('le lendemain matin, la journée est normale', () => {
    const lendemain = journeeCourante(c('2026-11-04T08:00:00Z'));
    expect(lendemain.date).toBe('2026-11-04');
    expect(lendemain.sousPlancherDepuis).toBeUndefined();
    expect(etat(c('2026-11-04T08:00:00Z'), 'pc_linux').mode).not.toBe('SHORT_NIGHT');
    expect(journee(c('2026-11-04T08:00:00Z'), NUIT).sousPlancherDepuis).toBe(APRES_VERROU);
  });
});

describe('recherche rapide — configuration (12/12)', () => {
  const avec = (quota: string) => remplacer(EXEMPLE, '  delai_nouvelle_tache: "15min"\n', `  delai_nouvelle_tache: "15min"\n  recherche_rapide: { quota: "${quota}" }\n`);

  it('le quota est lu ; sans la clé, pas de recherche rapide', () => {
    expect(lireConfig(avec('20min')).sessions.rechercheRapide).toEqual({ quotaMin: 20 });
    expect(lireConfig(EXEMPLE).sessions.rechercheRapide).toBeUndefined();
  });

  it('quota nul ou démesuré : refusé', () => {
    for (const quota of ['0min', '4h']) {
      const r = validerConfig(avec(quota));
      expect(r.ok ? [] : r.erreurs).toEqual(['sessions.recherche_rapide.quota : le quota doit être positif, de 3 h au plus']);
    }
  });
});

describe('nuit — configuration', () => {
  const erreurs = (yaml: string) => {
    const r = validerConfig(yaml);
    return r.ok ? [] : r.erreurs;
  };

  it('la configuration de nuit est lue ; sans elle, rien ne change', () => {
    expect(CONFIG.sommeil.nuit).toEqual({
      apresVerrou: { pasMaxMin: 30, raisonMin: 100, phrase: true },
      sousPlancher: { raisonMin: 200, phrase: true },
      retirables: ['sport'],
    });
    expect(lireConfig(EXEMPLE).sommeil.nuit).toBeUndefined();
    expect(CONFIG.apps.musique).toEqual({ nom: 'Spotify', domaines: ['open.spotify.com'], programmes: ['com.spotify.Client', 'spotify'] });
    expect(CONFIG.modes.SHORT_NIGHT?.effets).toEqual({ bloque: ['musique'], fermeProgrammes: ['musique'], noirEtBlanc: true });
  });

  it('erreurs : engagement inconnu, routine sans mode qui lit sous_plancher, programme absent', () => {
    // Ancres avec leur indentation : la configuration d'exemple cite les mêmes clés en commentaire.
    expect(erreurs(remplacer(yamlDeNuit(), '    retirables: [sport]\n', '    retirables: [natation]\n'))).toEqual([
      'sommeil.nuit.retirables[0] : engagement inconnu « natation »',
    ]);
    const sansMode = yamlDeNuit().split('modes: [SHORT_NIGHT, NIGHT_LOCK').join('modes: [NIGHT_LOCK');
    expect(erreurs(sansMode)).toEqual([
      'routines.semaine.modes : sommeil.nuit.sous_plancher est posé : la routine doit lister, avant le verrou de nuit, un mode dont « quand » cite sous_plancher',
      'routines.conges.modes : sommeil.nuit.sous_plancher est posé : la routine doit lister, avant le verrou de nuit, un mode dont « quand » cite sous_plancher',
    ]);
    expect(erreurs(remplacer(yamlDeNuit(), '    effets: { bloque: [musique], ferme_programmes: [musique]', '    effets: { bloque: [musique], ferme_programmes: [youtube]'))).toEqual([
      "modes.SHORT_NIGHT.effets.ferme_programmes[0] : « youtube » n'a aucun programme à fermer (apps.<app>.programmes)",
    ]);
    expect(erreurs(remplacer(yamlDeNuit(), 'programmes: [com.spotify.Client, spotify]', 'programmes: ["/usr/bin/spotify"]'))[0]).toContain('programme invalide');
  });
});
