import { describe, expect, it } from 'vitest';
import { lireConfig } from '../src/config';
import { verifierEngagements } from '../src/verification';
import type { Exception, Mesure } from '../src/types';
import { contexte, EXEMPLE, remplacer } from './aides';

// Exemple (Europe/Paris) : sport vérifié par une séance, lun/mer/ven ; travail non vérifié.
// Semaine du lundi 2 nov. 2026 ; mercredi 4 nov. 15:00 locale.
const MERCREDI = '2026-11-04T14:00:00Z';
const seance = (debut: string): Mesure => ({ type: 'seance', debut, fin: null });
const retrait = (date: string): Exception => ({
  id: `e_${date}`,
  demande: { type: 'retire', date, engagement: 'sport' },
  creeeLe: '2026-11-01T10:00:00Z',
  pendantNuit: false,
});

describe('engagement déplacé ou rajouté (12/12)', () => {
  const exception = (demande: Exception['demande'], creeeLe: string): Exception => ({ id: `e_${creeeLe}`, demande, creeeLe, pendantNuit: false });
  // Sport du mercredi 4 déplacé au jeudi 5 : retrait marqué « vers », ajout marqué « de ».
  const deplacement = [
    exception({ type: 'retire', date: '2026-11-04', engagement: 'sport', vers: '2026-11-05' }, '2026-11-03T10:00:00Z'),
    exception({ type: 'ajoute', date: '2026-11-05', libelle: 'sport', heure: '06:00', preparationMin: 30, de: '2026-11-04' }, '2026-11-03T10:00:01Z'),
  ];

  it('déplacé : plus dû le jour d’origine (ni sauté, ni retiré), dû le jour d’arrivée', () => {
    const ctx = contexte('2026-11-07T10:00:00Z', { exceptions: deplacement });
    expect(verifierEngagements(ctx, [], '2026-11-04', '2026-11-05')).toEqual([{ date: '2026-11-05', engagement: 'sport', nom: 'Sport', statut: 'saute_non_declare' }]);
    expect(verifierEngagements(ctx, [seance('2026-11-05T05:10:00Z')], '2026-11-04', '2026-11-05').map((e) => e.statut)).toEqual(['fait']);
    // Fait le jour d'origine malgré le déplacement : la mesure compte ce jour-là.
    expect(verifierEngagements(ctx, [seance('2026-11-04T05:10:00Z')], '2026-11-04', '2026-11-04').map((e) => e.statut)).toEqual(['fait']);
  });

  it('retiré puis rajouté le même jour : de nouveau dû, pas « sauté déclaré »', () => {
    const exceptions = [retrait('2026-11-04'), exception({ type: 'ajoute', date: '2026-11-04', libelle: 'sport', heure: '06:00' }, '2026-11-02T10:00:00Z')];
    expect(verifierEngagements(contexte('2026-11-07T10:00:00Z', { exceptions }), [], '2026-11-04', '2026-11-04').map((e) => e.statut)).toEqual(['saute_non_declare']);
    expect(verifierEngagements(contexte(MERCREDI, { exceptions }), [], '2026-11-04', '2026-11-04').map((e) => e.statut)).toEqual(['a_faire']);
  });

  it('un engagement facultatif déplacé reste facultatif le jour d’arrivée', () => {
    const exceptions = [exception({ type: 'ajoute', date: '2026-11-05', libelle: 'sport', obligatoire: false, de: '2026-11-04' }, '2026-11-03T10:00:00Z')];
    expect(verifierEngagements(contexte('2026-11-07T10:00:00Z', { exceptions }), [], '2026-11-05', '2026-11-05').map((e) => e.statut)).toEqual(['facultatif_non_fait']);
  });
});

describe('verifierEngagements', () => {
  it('ne juge que les engagements vérifiables prévus, jour par jour', () => {
    const r = verifierEngagements(contexte(MERCREDI), [seance('2026-11-02T05:10:00Z')], '2026-11-02', '2026-11-08');
    expect(r).toEqual([
      { date: '2026-11-02', engagement: 'sport', nom: 'Sport', statut: 'fait' },
      { date: '2026-11-04', engagement: 'sport', nom: 'Sport', statut: 'a_faire' },
      { date: '2026-11-06', engagement: 'sport', nom: 'Sport', statut: 'a_faire' },
    ]);
  });

  it('jour passé sans mesure : sauté non déclaré ; retiré par une exception : sauté déclaré', () => {
    const ctx = contexte('2026-11-07T10:00:00Z', { exceptions: [retrait('2026-11-04')] });
    expect(verifierEngagements(ctx, [], '2026-11-02', '2026-11-06').map((e) => e.statut)).toEqual([
      'saute_non_declare',
      'saute_declare',
      'saute_non_declare',
    ]);
  });

  it('une mesure le jour même l\'emporte, même retiré ; le jour local compte, pas le jour UTC', () => {
    const ctx = contexte('2026-11-07T10:00:00Z', { exceptions: [retrait('2026-11-04')] });
    // 23:30 UTC le 3 nov. = 00:30 le 4 nov. à Paris.
    const r = verifierEngagements(ctx, [seance('2026-11-03T23:30:00Z'), { type: 'sommeil', debut: '2026-11-06T05:00:00Z', fin: null }], '2026-11-04', '2026-11-06');
    expect(r.map((e) => e.statut)).toEqual(['fait', 'saute_non_declare']);
  });

  it('un engagement sans heure (congés) reste vérifiable', () => {
    const r = verifierEngagements(contexte('2026-12-21T20:00:00Z'), [seance('2026-12-21T16:00:00Z')], '2026-12-21', '2026-12-23');
    expect(r.map((e) => [e.date, e.statut])).toEqual([
      ['2026-12-21', 'fait'],
      ['2026-12-23', 'a_faire'],
    ]);
  });

  it('facultatif (congés) : passé ou retiré sans être fait, « facultatif_non_fait », jamais sauté', () => {
    const ctx = contexte('2026-12-26T10:00:00Z', { exceptions: [retrait('2026-12-23')] });
    expect(verifierEngagements(ctx, [seance('2026-12-25T09:00:00Z')], '2026-12-21', '2026-12-26').map((e) => [e.date, e.statut])).toEqual([
      ['2026-12-21', 'facultatif_non_fait'],
      ['2026-12-23', 'facultatif_non_fait'],
      ['2026-12-25', 'fait'],
    ]);
  });

  it('sans champ verification, rien n\'est vérifié', () => {
    const config = lireConfig(remplacer(EXEMPLE, ', verification: { mesure: seance }', ''));
    expect(verifierEngagements({ ...contexte(MERCREDI), config }, [], '2026-11-02', '2026-11-08')).toEqual([]);
  });

  // 12/12 : engagement sans heure, fait par une tâche Todoist cochée qui porte une étiquette.
  describe('engagement vérifié par une coche', () => {
    const yaml = remplacer(
      remplacer(EXEMPLE, 'mar: { engagements: [travail] }', 'mar: { engagements: [travail, revision] }'),
      '\nengagements:\n',
      '\nengagements:\n  revision: { verification: { mesure: coche, etiquette: maths } }\n',
    );
    const config = lireConfig(yaml);
    const coche = (debut: string, etiquettes: string[]): Mesure => ({ type: 'coche', debut, fin: null, etiquettes });
    // Mardi 3 nov. 2026.
    const juger = (maintenant: string, mesures: Mesure[]) =>
      verifierEngagements(contexte(maintenant, { config }), mesures, '2026-11-03', '2026-11-03').map((e) => [e.engagement, e.statut]);

    it('fait si une tâche portant l\'étiquette est cochée ce jour local', () => {
      expect(juger('2026-11-03T20:00:00Z', [coche('2026-11-03T16:00:00Z', ['maths'])])).toEqual([['revision', 'fait']]);
    });

    it('une autre étiquette, une séance ou une coche de la veille ne comptent pas', () => {
      const mesures = [coche('2026-11-03T16:00:00Z', ['planning']), seance('2026-11-03T05:00:00Z'), coche('2026-11-02T16:00:00Z', ['maths'])];
      expect(juger('2026-11-03T20:00:00Z', mesures)).toEqual([['revision', 'a_faire']]);
      expect(juger('2026-11-04T08:00:00Z', mesures)).toEqual([['revision', 'saute_non_declare']]);
    });

    it('13/12 — heure limite : une coche à midi ou après ne compte plus pour le jour', () => {
      const limite = lireConfig(remplacer(yaml, '{ mesure: coche, etiquette: maths }', '{ mesure: coche, etiquette: maths, avant: "12:00" }'));
      const jugerAvec = (maintenant: string, mesures: Mesure[]) =>
        verifierEngagements(contexte(maintenant, { config: limite }), mesures, '2026-11-03', '2026-11-03').map((e) => e.statut);
      // Paris, UTC+1 : 10:59Z = 11:59 locale, 11:00Z = 12:00 locale.
      expect(jugerAvec('2026-11-03T20:00:00Z', [coche('2026-11-03T10:59:00Z', ['maths'])])).toEqual(['fait']);
      expect(jugerAvec('2026-11-03T10:00:00Z', [])).toEqual(['a_faire']);
      // Midi passé sans coche : manqué tout de suite, et une coche tardive n'y change rien.
      expect(jugerAvec('2026-11-03T11:00:00Z', [])).toEqual(['saute_non_declare']);
      expect(jugerAvec('2026-11-03T20:00:00Z', [coche('2026-11-03T11:00:00Z', ['maths'])])).toEqual(['saute_non_declare']);
      expect(jugerAvec('2026-11-04T08:00:00Z', [coche('2026-11-03T16:00:00Z', ['maths'])])).toEqual(['saute_non_declare']);
      expect(() => lireConfig(remplacer(yaml, 'etiquette: maths }', 'etiquette: maths, avant: "midi" }'))).toThrow(/heure limite attendue/);
    });

    it('13/12 — chaque étiquette a son début de suivi : une autre étiquette suivie plus tôt ne la fait pas juger', () => {
      // Mercredi 4 : le mardi 3 est passé sans coche « maths ».
      const jugerAvec = (depuisParEtiquette: Record<string, string>) =>
        verifierEngagements(contexte('2026-11-04T08:00:00Z', { config }), [], '2026-11-03', '2026-11-03', {
          coche: { depuis: '2026-11-01T08:00:00Z', synchronisee: '2026-11-04T07:00:00Z', depuisParEtiquette },
        }).map((e) => e.statut);
      // « planning » est suivie depuis le 1er, « maths » seulement depuis le 4 : le 3 n'est pas jugé.
      expect(jugerAvec({ planning: '2026-11-01T08:00:00Z', maths: '2026-11-04T07:30:00Z' })).toEqual([]);
      expect(jugerAvec({ planning: '2026-11-01T08:00:00Z' })).toEqual([]);
      expect(jugerAvec({ maths: '2026-11-02T08:00:00Z' })).toEqual(['saute_non_declare']);
    });

    it('la config refuse une coche sans étiquette, et une étiquette sans coche', () => {
      expect(() => lireConfig(remplacer(yaml, '{ mesure: coche, etiquette: maths }', '{ mesure: coche }'))).toThrow(/etiquette va avec mesure: coche/);
      expect(() => lireConfig(remplacer(yaml, '{ mesure: coche, etiquette: maths }', '{ mesure: seance, etiquette: maths }'))).toThrow(/etiquette va avec mesure: coche/);
    });
  });
});

describe('ce que les sources ont pu mesurer (12/12)', () => {
  // Sport : lun/mer/ven. Lundi 2, mercredi 4 et vendredi 6 nov. passés sans séance ; on est samedi 7.
  const SAMEDI = '2026-11-07T10:00:00Z';
  const juger = (suivi: Parameters<typeof verifierEngagements>[4], mesures: Mesure[] = []) =>
    verifierEngagements(contexte(SAMEDI), mesures, '2026-11-02', '2026-11-06', suivi).map((e) => [e.date, e.statut]);

  it('sans information sur les sources, tout jour passé sans mesure est sauté (comme avant)', () => {
    expect(juger(undefined).map(([, s]) => s)).toEqual(['saute_non_declare', 'saute_non_declare', 'saute_non_declare']);
  });

  it('avant la première mesure connue de la source, rien n’est jugé', () => {
    // Première séance jamais reçue : jeudi 5 au matin. Lundi 2 et mercredi 4 sont d'avant : pas jugés.
    const suivi = { seance: { depuis: '2026-11-05T05:10:00Z', synchronisee: '2026-11-07T09:00:00Z' } };
    expect(juger(suivi)).toEqual([['2026-11-06', 'saute_non_declare']]);
    // Une source qui n'a jamais rien donné ne juge rien.
    expect(juger({ seance: { depuis: null, synchronisee: '2026-11-07T09:00:00Z' } })).toEqual([]);
  });

  it('la source n’a pas synchronisé depuis la fin du jour : « connecteur inactif », pas « sauté »', () => {
    // Dernière synchronisation réussie : jeudi 5 à 08:00. Lundi et mercredi sont couverts, vendredi non.
    const suivi = { seance: { depuis: '2026-10-01T05:00:00Z', synchronisee: '2026-11-05T07:00:00Z' } };
    expect(juger(suivi)).toEqual([
      ['2026-11-02', 'saute_non_declare'],
      ['2026-11-04', 'saute_non_declare'],
      ['2026-11-06', 'connecteur_inactif'],
    ]);
    // Jamais synchronisée : aucun jour passé n'est « sauté ».
    expect(juger({ seance: { depuis: '2026-10-01T05:00:00Z', synchronisee: null } }).map(([, s]) => s)).toEqual(['connecteur_inactif', 'connecteur_inactif', 'connecteur_inactif']);
  });

  it('une mesure reçue fait foi, un retrait déclaré aussi, quelle que soit la source', () => {
    const suivi = { seance: { depuis: '2026-11-02T05:10:00Z', synchronisee: '2026-11-03T07:00:00Z' } };
    const retire = contexte(SAMEDI, { exceptions: [retrait('2026-11-06')] });
    const r = verifierEngagements(retire, [seance('2026-11-02T05:10:00Z')], '2026-11-02', '2026-11-06', suivi).map((e) => e.statut);
    expect(r).toEqual(['fait', 'connecteur_inactif', 'saute_declare']);
  });

  it('aujourd’hui et les jours à venir restent « à faire »', () => {
    const suivi = { seance: { depuis: null, synchronisee: null } };
    const r = verifierEngagements(contexte(MERCREDI), [], '2026-11-04', '2026-11-06', suivi).map((e) => e.statut);
    expect(r).toEqual(['a_faire', 'a_faire']);
  });
});
