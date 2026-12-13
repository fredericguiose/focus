import { describe, expect, it } from 'vitest';
import { lireConfig, validerConfig } from '../src/config';
import { avancement } from '../src/conditions';
import { etat } from '../src/etat';
import { expliquer } from '../src/explication';
import { detailOuverture, journee } from '../src/journee';
import type { Tache } from '../src/types';
import { contexte, EXEMPLE, faits, remplacer, report, tache } from './aides';

// Soirée libre au prorata (02/12, CDC §17). L'exemple, avec le mode EVENING_FREE réécrit :
// heure normale = coucher − 3 h ; rien fait = coucher − 30 min ; bonus dès la dernière cochée,
// pas avant 16:00. Dimanche : même régime sur la photo des retards (2e condition, la plus tardive gagne).
//
// Mardi 03/11/2026 (Europe/Paris, UTC+1) : lever 06:30 (05:30Z), coucher 21:30 (20:30Z) ;
// heure normale 18:30 (17:30Z), rien fait 21:00 (20:00Z) : 150 min d'écart.
// Dimanche 08/11 : ouverture 14:00 (13:00Z), coucher 21:30 (20:30Z), rien fait 21:00 (20:00Z).
const ANCIEN = `    quand:
      tous:
        - { heure: { apres: "$ouverture", decale_par: prix_du_report } }
        - prioritaires_faites
        - recap_fait
    effets: {}
    parametres: { ouverture: "$coucher - 2h" }`;
const NOUVEAU = `    quand:
      heure:
        apres: "$ouverture"
        decale_par: prix_du_report
        prorata: { taches: prioritaires, rien_fait: "$coucher - 30min", plancher_bonus: "16:00" }
    effets: {}
    parametres: { ouverture: "$coucher - 3h" }`;
const DIMANCHE = `conditions_en_plus: { EVENING_FREE: [aucun_retard] }`;
const DIMANCHE_PRORATA = `conditions_en_plus: { EVENING_FREE: [{ heure: { apres: "$ouverture", prorata: { taches: retards, rien_fait: "$coucher - 30min" } } }] }`;
export const YAML_PRORATA = remplacer(remplacer(EXEMPLE, ANCIEN, NOUVEAU), DIMANCHE, DIMANCHE_PRORATA);
const config = lireConfig(YAML_PRORATA);

const MARDI = '2026-11-03';
const p1 = (p: Partial<Tache> = {}) => tache({ priorite: 'p1', echeance: MARDI, ...p });
const faite = (le: string, p: Partial<Tache> = {}) => p1({ terminee: true, termineeLe: le, ...p });

function ouverture(taches: Tache[], partiel: Parameters<typeof faits>[0] = {}, date = MARDI): string {
  return journee(contexte(`${date}T12:00:00Z`, { config, faits: faits({ taches, ...partiel }) }), date).ouverture;
}

describe('soirée libre au prorata des P1/P2 du jour (02/12)', () => {
  it('aucune P1/P2 : heure normale (coucher − 3 h), sans bonus', () => {
    expect(ouverture([])).toBe('2026-11-03T17:30:00Z');
    // Une P3 ne compte pas.
    expect(ouverture([tache({ priorite: 'p3', echeance: MARDI })])).toBe('2026-11-03T17:30:00Z');
  });

  it('0 % : coucher − 30 min ; linéaire ensuite', () => {
    expect(ouverture([p1(), p1(), p1()])).toBe('2026-11-03T20:00:00Z');
    expect(ouverture([faite('2026-11-03T10:00:00Z'), p1(), p1()])).toBe('2026-11-03T19:10:00Z');
    expect(ouverture([faite('2026-11-03T10:00:00Z'), faite('2026-11-03T11:00:00Z'), p1()])).toBe('2026-11-03T18:20:00Z');
  });

  it('100 % avant l\'heure normale : dès la dernière cochée, plancher 16:00', () => {
    const tot = [faite('2026-11-03T09:00:00Z'), faite('2026-11-03T13:00:00Z')];
    expect(ouverture(tot)).toBe('2026-11-03T15:00:00Z'); // 16:00 locale
    const tard = [faite('2026-11-03T09:00:00Z'), faite('2026-11-03T15:42:10Z')];
    expect(ouverture(tard)).toBe('2026-11-03T15:43:00Z'); // minute suivante
    const apres = [faite('2026-11-03T18:00:00Z')];
    expect(ouverture(apres)).toBe('2026-11-03T17:30:00Z'); // après l'heure normale : heure normale
  });

  it('une P1/P2 en retard compte ; cochée depuis le lever, elle compte comme faite', () => {
    const retard = p1({ echeance: '2026-11-02' });
    expect(ouverture([retard, faite('2026-11-03T10:00:00Z')])).toBe('2026-11-03T18:45:00Z');
    const retardFaite = faite('2026-11-03T10:00:00Z', { echeance: '2026-11-02' });
    expect(ouverture([retardFaite, p1()])).toBe('2026-11-03T18:45:00Z');
    // Cochée la veille (avant le lever) : c'était la tâche d'hier, elle ne compte plus.
    const hier = faite('2026-11-02T20:00:00Z', { echeance: '2026-11-02' });
    expect(ouverture([hier, p1()])).toBe('2026-11-03T20:00:00Z');
  });

  it('une tâche du jour cochée la veille au soir compte comme faite ; cochée depuis le lever, faite quelle que soit l\'échéance', () => {
    expect(ouverture([faite('2026-11-02T21:00:00Z')])).toBe('2026-11-03T15:00:00Z'); // 100 % : bonus, plancher 16:00
    expect(ouverture([faite('2026-11-03T09:00:00Z', { echeance: '2026-11-04' }), p1()])).toBe('2026-11-03T18:45:00Z');
    // Faite en avance mais cochée avant le lever (la veille) : hors compte.
    expect(ouverture([faite('2026-11-02T21:00:00Z', { echeance: '2026-11-04' }), p1()])).toBe('2026-11-03T20:00:00Z');
  });

  it('récurrente cochée aujourd\'hui (cas réel du 02/12) : faite, même avec l\'échéance suivante', () => {
    // « 1 nouveau prospect contacté », P2, every friday, cochée le vendredi 06/11 à 15:00 : Todoist
    // la laisse ouverte au vendredi suivant. Deux P1 encore ouvertes : 1/3, pas 0/2.
    const VEN = '2026-11-06';
    const prospect = tache({ contenu: '1 nouveau prospect contacté', priorite: 'p2', echeance: '2026-11-13', cocheeLe: ['2026-11-06T14:00:00Z'] });
    const ouvertes = [p1({ echeance: VEN }), p1({ echeance: VEN })];
    const c = contexte(`${VEN}T15:00:00Z`, { config, faits: faits({ taches: [prospect, ...ouvertes] }) });
    expect(avancement(config, c.faits, VEN, Date.parse(journee(c, VEN).lever), 'prioritaires')).toEqual({ total: 3, faites: 1, derniere: Date.parse('2026-11-06T14:00:00Z') });
    // Vendredi : normale 18:00 (17:00Z), rien fait 22:30 (21:30Z) ; 1/3 → 20:00Z.
    expect(journee(c, VEN).ouverture).toBe('2026-11-06T20:00:00Z');
    // Cochée la semaine d'avant : ne compte pas aujourd'hui.
    const ancienne = { ...prospect, cocheeLe: ['2026-10-30T14:00:00Z'] };
    expect(avancement(config, faits({ taches: [ancienne, ...ouvertes] }), VEN, Date.parse(journee(c, VEN).lever), 'prioritaires').total).toBe(2);
  });

  it('étiquettes exclues et tâches d\'un autre : hors du compte', () => {
    expect(ouverture([p1({ etiquettes: ['recap'] }), p1({ assigneeAMoi: false })])).toBe('2026-11-03T17:30:00Z');
  });

  it('le prix du report s\'ajoute à l\'ouverture au prorata', () => {
    const r = report({ le: '2026-11-03T10:00:00Z', de: MARDI, vers: '2026-11-04' });
    expect(ouverture([faite('2026-11-03T10:00:00Z'), p1(), p1()], { reports: [r] })).toBe('2026-11-03T19:30:00Z');
  });

  it('dimanche : les retards de la photo au même régime, la plus tardive des deux ouvertures', () => {
    const a = tache({ id: 'ra', priorite: 'p4', echeance: '2026-11-07' });
    const b = tache({ id: 'rb', priorite: 'p4', echeance: '2026-11-07', terminee: true, termineeLe: '2026-11-08T10:00:00Z' });
    const photosRetards = { '2026-11-08': ['ra', 'rb'] };
    // Retards : 1/2 → 13:00Z + 210 min = 16:30Z ; aucune P1/P2 : 13:00Z.
    expect(ouverture([a, b], { photosRetards }, '2026-11-08')).toBe('2026-11-08T16:30:00Z');
    expect(ouverture([b], { photosRetards: { '2026-11-08': ['rb'] } }, '2026-11-08')).toBe('2026-11-08T13:00:00Z');
    // Plus de blocage total : sans rien faire, la soirée ouvre à coucher − 30 min.
    expect(ouverture([a], { photosRetards: { '2026-11-08': ['ra'] } }, '2026-11-08')).toBe('2026-11-08T20:00:00Z');
  });

  it('le mode suit l\'ouverture ; les tâches restantes ne bloquent plus la soirée', () => {
    const taches = [faite('2026-11-03T10:00:00Z'), p1(), p1()]; // ouverture 19:10Z
    const a = (t: string) => etat(contexte(t, { config, faits: faits({ taches }) }), 'pc_linux').mode;
    expect(a('2026-11-03T19:09:00Z')).toBe('WORK');
    expect(a('2026-11-03T19:10:00Z')).toBe('EVENING_FREE');
  });

  it('détail pour l\'affichage : actuelle, si tout fait, si rien fait, bonus', () => {
    const c = contexte('2026-11-03T12:00:00Z', { config, faits: faits({ taches: [faite('2026-11-03T10:00:00Z'), p1(), p1()] }) });
    expect(detailOuverture(c, journee(c, MARDI))).toEqual([
      { taches: 'prioritaires', faites: 1, total: 3, ouverture: '2026-11-03T19:10:00Z', siToutFait: '2026-11-03T17:30:00Z', siRienFait: '2026-11-03T20:00:00Z', bonusDes: '2026-11-03T15:00:00Z', reportMin: 0 },
    ]);
    // Dimanche : deux conditions ; sans prorata dans la config : rien.
    const dim = contexte('2026-11-08T12:00:00Z', { config });
    expect(detailOuverture(dim, journee(dim, '2026-11-08')).map((d) => d.taches)).toEqual(['prioritaires', 'retards']);
    const ancien = contexte('2026-11-03T12:00:00Z');
    expect(detailOuverture(ancien, journee(ancien, MARDI))).toEqual([]);
  });

  it('explication : nombre de tâches faites dans le détail', () => {
    const taches = [faite('2026-11-03T10:00:00Z'), p1(), p1()];
    const parcours = expliquer(contexte('2026-11-03T12:00:00Z', { config, faits: faits({ taches }) }), 'pc_linux');
    expect(parcours.find((m) => m.mode === 'EVENING_FREE')!.conditions).toEqual([
      { type: 'heure', libelle: 'Ouverture à 20:10', vraie: false, detail: '1/3 tâches P1/P2 faites', a: '2026-11-03T19:10:00Z', niee: false },
    ]);
  });
});

describe('validation du prorata', () => {
  const erreurs = (yaml: string) => {
    const r = validerConfig(yaml);
    if (r.ok) throw new Error('la config aurait dû être refusée');
    return r.erreurs;
  };

  it('accepte et normalise ; taches par défaut : prioritaires', () => {
    const c = lireConfig(remplacer(YAML_PRORATA, 'taches: prioritaires, ', ''));
    expect(c.modes.EVENING_FREE!.quand).toEqual({
      heure: { apres: '$ouverture', decalePar: 'prix_du_report', prorata: { taches: 'prioritaires', rienFait: '$coucher - 30min', plancherBonus: '16:00' } },
    });
  });

  it('refuse un prorata sans borne apres, un type de tâches inconnu, une expression invalide', () => {
    expect(erreurs(remplacer(YAML_PRORATA, '        apres: "$ouverture"\n        decale_par: prix_du_report\n', '        avant: "$coucher"\n'))).toEqual([
      'modes.EVENING_FREE.quand.heure.prorata : prorata module la borne apres (heure normale), qui est absente',
    ]);
    expect(erreurs(remplacer(YAML_PRORATA, 'taches: prioritaires', 'taches: toutes'))).toHaveLength(1);
    expect(erreurs(remplacer(YAML_PRORATA, 'rien_fait: "$coucher - 30min", plancher', 'rien_fait: "coucher", plancher'))).toHaveLength(1);
  });

  it('un paramètre cité par le prorata doit avoir une valeur', () => {
    expect(erreurs(remplacer(YAML_PRORATA, 'plancher_bonus: "16:00"', 'plancher_bonus: "$plancher"')).join('\n')).toContain('$plancher');
  });
});
