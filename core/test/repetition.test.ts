import { describe, expect, it } from 'vitest';
import { prixException } from '../src/exceptions';
import { engagementsDuJour, engagementsPrevus } from '../src/journee';
import { etiquettesVerifiees, verifierEngagements } from '../src/verification';
import type { DemandeException, Mesure } from '../src/types';
import { configExemple, contexte, exception } from './aides';

// Exemple (Europe/Paris) : sport lun/mer/ven à 06:00 (vérifié par une séance), travail du lundi au
// vendredi à 06:30. Semaine du lundi 2 nov. 2026 ; « maintenant » : dimanche 1er nov., midi.
const DIMANCHE = '2026-11-01T11:00:00Z';
const RAISON = { raison: 'Le club de lecture change de jour à partir de la semaine prochaine.' };
const ids = (ctx: ReturnType<typeof contexte>, date: string) => engagementsDuJour(ctx, date).map((e) => e.id);
const coche = (debut: string, etiquettes: string[]): Mesure => ({ type: 'coche', debut, fin: null, etiquettes });

// Lecture : sans heure, chaque mardi et jeudi à partir du mardi 3 nov., prouvée par une tâche cochée.
const lecture: DemandeException = {
  type: 'ajoute',
  date: '2026-11-03',
  libelle: 'Lecture',
  repete: { jours: ['mar', 'jeu'] },
  verification: { mesure: 'coche', etiquette: 'lecture' },
};
const creee = exception(lecture, '2026-11-01T10:00:00Z');

describe('engagement répété (12/12)', () => {
  it('dû chaque semaine les jours de sa règle, à partir de son premier jour', () => {
    const ctx = contexte(DIMANCHE, { exceptions: [creee] });
    expect(ids(ctx, '2026-11-03')).toEqual(['travail', 'Lecture']);
    expect(ids(ctx, '2026-11-04')).toEqual(['sport', 'travail']);
    expect(ids(ctx, '2026-11-05')).toEqual(['travail', 'Lecture']);
    expect(ids(ctx, '2026-11-12')).toEqual(['travail', 'Lecture']);
    // Avant son premier jour : rien, même un mardi.
    expect(ids(ctx, '2026-10-27')).toEqual(['travail']);
    // Il porte sa règle et sa preuve, et garde son nom tel qu'il a été saisi.
    expect(engagementsPrevus(ctx, '2026-11-05').find((e) => e.id === 'Lecture')).toEqual({
      id: 'Lecture',
      nom: 'Lecture',
      reveil: null,
      heure: null,
      obligatoire: true,
      origine: 'exception',
      repete: { depuis: '2026-11-03', jours: ['mar', 'jeu'] },
      verification: { mesure: 'coche', etiquette: 'lecture' },
    });
  });

  it('« jusqu’au » : dernier jour dû, inclus', () => {
    const finie = exception({ ...lecture, repete: { jours: ['mar', 'jeu'], jusqu: '2026-11-05' } }, '2026-11-01T10:00:00Z');
    const ctx = contexte(DIMANCHE, { exceptions: [finie] });
    expect(ids(ctx, '2026-11-05')).toContain('Lecture');
    expect(ids(ctx, '2026-11-10')).not.toContain('Lecture');
  });

  it('avec une heure : il fixe le réveil de chacun de ses jours', () => {
    const natation = exception({ type: 'ajoute', date: '2026-11-03', libelle: 'Natation', heure: '05:30', preparationMin: 30, repete: { jours: ['mar'] } }, '2026-11-01T10:00:00Z');
    const ctx = contexte(DIMANCHE, { exceptions: [natation] });
    expect(engagementsDuJour(ctx, '2026-11-10').find((e) => e.id === 'Natation')).toMatchObject({ heureMin: 330, reveilMin: 300 });
    // Le prix juge son premier jour : lever avancé le mardi 3.
    expect(prixException(contexte(DIMANCHE), natation.demande)).toMatchObject({ admissible: true, friction: 'aucune', resserre: true, leverApres: '2026-11-03T04:00:00Z' });
  });

  it('un engagement par nom et par jour : la répétition ne double pas la routine', () => {
    const sport = exception({ type: 'ajoute', date: '2026-11-03', libelle: 'sport', heure: '07:00', repete: { jours: ['mar', 'mer'] } }, '2026-11-01T10:00:00Z');
    const ctx = contexte(DIMANCHE, { exceptions: [sport] });
    expect(ids(ctx, '2026-11-03')).toEqual(['travail', 'sport']);
    // Le mercredi a déjà le sport de la routine : il reste seul, à son heure.
    expect(engagementsDuJour(ctx, '2026-11-04').filter((e) => e.id === 'sport')).toEqual([expect.objectContaining({ origine: 'routine', heureMin: 360 })]);
  });

  it('retirer ou décaler une occurrence ne touche pas les autres', () => {
    const exceptions = [
      creee,
      exception({ type: 'retire', date: '2026-11-05', engagement: 'Lecture' }, '2026-11-02T10:00:00Z'),
      exception({ type: 'decale', date: '2026-11-10', engagement: 'Lecture', heure: '18:00', preparationMin: 0 }, '2026-11-02T10:01:00Z'),
    ];
    const ctx = contexte('2026-11-02T11:00:00Z', { exceptions });
    expect(ids(ctx, '2026-11-05')).toEqual(['travail']);
    expect(engagementsDuJour(ctx, '2026-11-10').find((e) => e.id === 'Lecture')?.heureMin).toBe(1080);
    expect(engagementsDuJour(ctx, '2026-11-12').find((e) => e.id === 'Lecture')?.heureMin).toBeUndefined();
  });

  it('arrêter : plus dû à partir de la date, les jours d’avant gardent leur histoire', () => {
    const arret = exception({ type: 'arrete', date: '2026-11-10', engagement: 'Lecture' }, '2026-11-06T10:00:00Z');
    const ctx = contexte('2026-11-06T11:00:00Z', { exceptions: [creee, arret] });
    expect(ids(ctx, '2026-11-05')).toContain('Lecture');
    expect(ids(ctx, '2026-11-10')).not.toContain('Lecture');
    expect(ids(ctx, '2026-11-19')).not.toContain('Lecture');
    // Recréé plus tard : la nouvelle répétition vaut, l'arrêt ne la ferme pas.
    const reprise = exception({ ...lecture, date: '2026-11-17', repete: { jours: ['mar'] } }, '2026-11-07T10:00:00Z');
    const repris = contexte('2026-11-07T11:00:00Z', { exceptions: [creee, arret, reprise] });
    expect(ids(repris, '2026-11-12')).not.toContain('Lecture');
    expect(ids(repris, '2026-11-17')).toContain('Lecture');
    expect(ids(repris, '2026-11-19')).not.toContain('Lecture');
  });

  it('arrêter ne ferme ni la routine ni un ajout d’un seul jour du même nom', () => {
    const unJour = exception({ type: 'ajoute', date: '2026-11-03', libelle: 'sport', heure: '07:00' }, '2026-11-01T10:00:00Z');
    const arret = exception({ type: 'arrete', date: '2026-11-02', engagement: 'sport' }, '2026-11-01T10:01:00Z');
    const ctx = contexte(DIMANCHE, { exceptions: [unJour, arret] });
    expect(ids(ctx, '2026-11-03')).toContain('sport');
    expect(ids(ctx, '2026-11-04')).toContain('sport');
  });
});

describe('engagement répété : sa preuve (12/12)', () => {
  const juger = (maintenant: string, exceptions = [creee], mesures: Mesure[] = []) =>
    verifierEngagements(contexte(maintenant, { exceptions }), mesures, '2026-11-03', '2026-11-05').filter((e) => e.engagement === 'Lecture');

  it('fait le jour où une tâche portant son étiquette est cochée, sauté sinon, à faire le jour même', () => {
    expect(juger('2026-11-05T15:00:00Z', [creee], [coche('2026-11-03T16:00:00Z', ['lecture'])])).toEqual([
      { date: '2026-11-03', engagement: 'Lecture', nom: 'Lecture', statut: 'fait' },
      { date: '2026-11-05', engagement: 'Lecture', nom: 'Lecture', statut: 'a_faire' },
    ]);
    expect(juger('2026-11-07T10:00:00Z').map((e) => e.statut)).toEqual(['saute_non_declare', 'saute_non_declare']);
    // Une autre étiquette ne compte pas.
    expect(juger('2026-11-07T10:00:00Z', [creee], [coche('2026-11-03T16:00:00Z', ['maths'])]).map((e) => e.statut)).toEqual(['saute_non_declare', 'saute_non_declare']);
  });

  it('une occurrence retirée compte « sauté déclaré » ; après l’arrêt, plus rien n’est dû', () => {
    const retrait = exception({ type: 'retire', date: '2026-11-05', engagement: 'Lecture' }, '2026-11-02T10:00:00Z');
    expect(juger('2026-11-07T10:00:00Z', [creee, retrait]).map((e) => e.statut)).toEqual(['saute_non_declare', 'saute_declare']);
    const arret = exception({ type: 'arrete', date: '2026-11-05', engagement: 'Lecture' }, '2026-11-02T10:00:00Z');
    expect(juger('2026-11-07T10:00:00Z', [creee, arret]).map((e) => [e.date, e.statut])).toEqual([['2026-11-03', 'saute_non_declare']]);
    // Retirée puis la répétition arrêtée avant ce jour : le retrait ne compte plus, rien n'était dû.
    expect(juger('2026-11-07T10:00:00Z', [creee, retrait, arret]).map((e) => e.date)).toEqual(['2026-11-03']);
  });

  it('facultatif : jamais « sauté »', () => {
    const libre = exception({ ...lecture, obligatoire: false }, '2026-11-01T10:00:00Z');
    expect(juger('2026-11-07T10:00:00Z', [libre]).map((e) => e.statut)).toEqual(['facultatif_non_fait', 'facultatif_non_fait']);
  });

  it('les étiquettes à garder comprennent celles des engagements créés hors de la configuration', () => {
    expect(etiquettesVerifiees(configExemple)).toEqual([]);
    expect(etiquettesVerifiees(configExemple, [creee, exception({ type: 'retire', date: '2026-11-05', engagement: 'Lecture' }, '2026-11-02T10:00:00Z')])).toEqual(['lecture']);
  });
});

describe('engagement répété : prix (12/12)', () => {
  it('créer : le premier jour doit faire partie de la règle, qui a au moins un jour et ne finit pas avant de commencer', () => {
    const prix = (demande: DemandeException) => prixException(contexte(DIMANCHE), demande);
    expect(prix(lecture)).toMatchObject({ admissible: true, friction: 'aucune' });
    expect(prix({ ...lecture, date: '2026-11-04' }).motifRefus).toBe('le 4 nov. ne fait pas partie des jours de la répétition');
    expect(prix({ ...lecture, repete: { jours: [] } }).motifRefus).toBe('répétition sans jour de la semaine');
    expect(prix({ ...lecture, repete: { jours: ['mar'], jusqu: '2026-11-02' } }).motifRefus).toBe('la répétition finit avant de commencer');
    // Déjà prévu ce jour-là (travail est dans la routine du mardi).
    expect(prix({ ...lecture, libelle: 'travail' }).motifRefus).toBe('« Travail » est déjà prévu le 3 nov.');
  });

  it('arrêter un engagement obligatoire demande une raison, comme le retirer ; facultatif, c’est libre', () => {
    const arret: DemandeException = { type: 'arrete', date: '2026-11-10', engagement: 'Lecture' };
    const ctx = contexte('2026-11-06T11:00:00Z', { exceptions: [creee] });
    expect(prixException(ctx, arret)).toMatchObject({ admissible: false, friction: 'raison', frictionManquante: true });
    expect(prixException(ctx, arret, RAISON)).toMatchObject({ admissible: true, friction: 'raison' });
    const libre = contexte('2026-11-06T11:00:00Z', { exceptions: [exception({ ...lecture, obligatoire: false }, '2026-11-01T10:00:00Z')] });
    expect(prixException(libre, arret)).toMatchObject({ admissible: true, friction: 'aucune' });
  });

  it('arrêter à partir d’un jour sans occurrence : jugé sur la suivante ; rien à arrêter : refusé', () => {
    const ctx = contexte('2026-11-06T11:00:00Z', { exceptions: [creee] });
    // Le mercredi 11 n'est pas un jour de lecture : la première occurrence touchée est le jeudi 12.
    expect(prixException(ctx, { type: 'arrete', date: '2026-11-11', engagement: 'Lecture' }, RAISON).admissible).toBe(true);
    // La routine ne s'arrête pas depuis ici, un engagement inconnu non plus.
    expect(prixException(ctx, { type: 'arrete', date: '2026-11-11', engagement: 'sport' }, RAISON)).toMatchObject({
      admissible: false,
      friction: 'aucune',
      motifRefus: '« Sport » ne se répète pas à partir du 11 nov.',
    });
    expect(prixException(ctx, { type: 'arrete', date: '2026-11-11', engagement: 'Piano' }, RAISON).admissible).toBe(false);
  });
});
