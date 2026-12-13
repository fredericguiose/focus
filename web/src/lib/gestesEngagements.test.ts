import { describe, expect, it } from 'vitest';

import type { EngagementAuCalendrier, EngagementAuCatalogue, JourDEngagements } from '@/api/contrat';
import {
  actionDuGeste,
  ajoutables,
  choixDeLaPortee,
  confirmationDuGeste,
  gesteAuLacher,
  heureFacultative,
  heureInitiale,
  joursDuGeste,
  manqueALaCreation,
  modifiable,
  premierJourDu,
  resumeDeLaCreation,
  resumeDesJours,
  resumeDuSuivi,
  type Saisie,
  saisieInitiale,
  titreDuGeste,
} from './gestesEngagements';

const CATALOGUE: EngagementAuCatalogue[] = [
  { id: 'salle', nom: 'Salle', verifiable: true, heure: '17:00', preparation_min: 30, jours: ['lun', 'mer', 'ven'], suivi: { mesure: 'seance', etiquette: null }, icone: null },
  { id: 'maths', nom: 'Maths', verifiable: true, heure: null, preparation_min: null, jours: ['lun', 'mar', 'mer', 'jeu', 'ven'], suivi: { mesure: 'coche', etiquette: 'maths' }, icone: null },
];
const engagement = (p: Partial<EngagementAuCalendrier> & { id: string }): EngagementAuCalendrier => ({
  nom: p.id,
  heure: null,
  obligatoire: true,
  origine: 'routine',
  verifiable: true,
  etat: 'a_faire',
  deplace_de: null,
  repete: null,
  suivi: null,
  icone: null,
  ...p,
});
const jour = (date: string, engagements: EngagementAuCalendrier[], modifiable = true): JourDEngagements => ({ date, modifiable, engagements });
const salle = engagement({ id: 'salle', heure: '2026-12-17T20:00:00Z' });
/** La saisie de la fenêtre : l'heure, et pour une création le nom, la préparation, le caractère facultatif. */
const saisie = (heure: string, creation: Partial<Saisie> = {}): Saisie => ({
  heure,
  date: '2026-12-19',
  libelle: '',
  preparationMin: 30,
  facultatif: false,
  jours: [],
  jusqu: '',
  suivi: 'aucun',
  etiquette: '',
  icone: null,
  portee: 'jour',
  ...creation,
});

describe('gestes de la page Engagements', () => {
  it('déplacer : une seule demande à l’API, avec le jour quitté, le jour d’arrivée et l’heure', () => {
    const geste = { type: 'deplacer' as const, de: '2026-12-17', vers: '2026-12-19', engagement: salle };
    expect(heureInitiale(geste, CATALOGUE, 'America/Cayenne')).toBe('17:00');
    expect(actionDuGeste(geste, saisie('10:00'), CATALOGUE)).toEqual({ type: 'deplacement', corps: { date: '2026-12-17', vers: '2026-12-19', engagement: 'salle', heure: '10:00' } });
    // Sans heure : il arrive sans heure (l'API garde alors la préparation et le caractère facultatif).
    expect(actionDuGeste(geste, saisie(''), CATALOGUE)).toEqual({ type: 'deplacement', corps: { date: '2026-12-17', vers: '2026-12-19', engagement: 'salle' } });
    expect(joursDuGeste(geste)).toBe('Jeudi 17 décembre → samedi 19 décembre');
  });

  it('ajouter : avec l’heure et la préparation de la configuration, ou sans heure', () => {
    expect(actionDuGeste({ type: 'ajouter', date: '2026-12-19', modele: CATALOGUE[0]! }, saisie('17:00'), CATALOGUE)).toEqual({
      type: 'exception',
      demande: { type: 'ajoute', date: '2026-12-19', libelle: 'salle', heure: '17:00', preparationMin: 30 },
    });
    expect(actionDuGeste({ type: 'ajouter', date: '2026-12-19', modele: CATALOGUE[1]! }, saisie(''), CATALOGUE)).toEqual({
      type: 'exception',
      demande: { type: 'ajoute', date: '2026-12-19', libelle: 'maths' },
    });
  });

  it('changer l’heure exige une heure ; une heure mal écrite bloque tout geste', () => {
    const geste = { type: 'changer_heure' as const, date: '2026-12-17', engagement: salle };
    expect(actionDuGeste(geste, saisie(''), CATALOGUE)).toBeNull();
    expect(actionDuGeste(geste, saisie('25:00'), CATALOGUE)).toBeNull();
    expect(actionDuGeste(geste, saisie('18:30'), CATALOGUE)).toEqual({ type: 'exception', demande: { type: 'decale', date: '2026-12-17', engagement: 'salle', heure: '18:30' } });
    expect(actionDuGeste({ type: 'retirer', date: '2026-12-17', engagement: salle }, saisie(''), CATALOGUE)).toEqual({
      type: 'exception',
      demande: { type: 'retire', date: '2026-12-17', engagement: 'salle' },
    });
  });

  it('créer : seul le nom est obligatoire ; avec une heure, la préparation choisie ; facultatif si demandé', () => {
    const geste = { type: 'creer' as const, date: '2026-12-19' };
    expect(saisieInitiale(geste, CATALOGUE, 'America/Cayenne')).toEqual({
      heure: '',
      date: '2026-12-19',
      libelle: '',
      preparationMin: 30,
      facultatif: false,
      jours: [],
      jusqu: '',
      suivi: 'aucun',
      etiquette: '',
      icone: null,
      portee: 'jour',
    });
    expect(heureFacultative(geste)).toBe(true);
    // Incomplet : pas de nom. La fenêtre dit ce qui manque.
    expect(actionDuGeste(geste, saisie('15:00'), CATALOGUE)).toBeNull();
    expect(actionDuGeste(geste, saisie('15:00', { libelle: '   ' }), CATALOGUE)).toBeNull();
    expect(manqueALaCreation(saisie('15:00'))).toBe('Donnez-lui un nom.');
    expect(manqueALaCreation(saisie('15:00', { libelle: 'Dentiste' }))).toBeNull();
    // Sans heure : dû dans la journée, sans préparation.
    expect(actionDuGeste(geste, saisie('', { libelle: 'Appeler mamie' }), CATALOGUE)).toEqual({
      type: 'exception',
      demande: { type: 'ajoute', date: '2026-12-19', libelle: 'Appeler mamie' },
    });
    // Sans préparation : le réveil est à l'heure même.
    expect(actionDuGeste(geste, saisie('15:00', { libelle: 'Dentiste', preparationMin: 0 }), CATALOGUE)).toMatchObject({ demande: { heure: '15:00', preparationMin: 0 } });
    expect(actionDuGeste(geste, saisie('15:00', { libelle: ' Dentiste ', preparationMin: 45 }), CATALOGUE)).toEqual({
      type: 'exception',
      demande: { type: 'ajoute', date: '2026-12-19', libelle: 'Dentiste', heure: '15:00', preparationMin: 45 },
    });
    expect(actionDuGeste(geste, saisie('15:00', { libelle: 'Dentiste', facultatif: true }), CATALOGUE)).toMatchObject({ demande: { obligatoire: false } });
    expect(confirmationDuGeste(geste, saisie('15:00', { libelle: ' Dentiste ' }))).toBe('Dentiste ajouté');
  });

  it('créer sous le nom d’un engagement de la configuration : c’est cet engagement-là, avec sa preuve à lui', () => {
    const geste = { type: 'creer' as const, date: '2026-12-19' };
    expect(actionDuGeste(geste, saisie('18:00', { libelle: 'Salle' }), CATALOGUE)).toMatchObject({ demande: { type: 'ajoute', libelle: 'salle', heure: '18:00' } });
    expect(actionDuGeste(geste, saisie('18:00', { libelle: 'MATHS' }), CATALOGUE)).toMatchObject({ demande: { libelle: 'maths' } });
    // Le suivi choisi dans la fenêtre ne remplace pas celui de la configuration.
    const action = actionDuGeste(geste, saisie('', { libelle: 'maths', suivi: 'coche', etiquette: 'autre' }), CATALOGUE);
    expect(action).toEqual({ type: 'exception', demande: { type: 'ajoute', date: '2026-12-19', libelle: 'maths' } });
  });

  it('créer un engagement qui se répète : ses jours dans l’ordre de la semaine, sa fin si elle est donnée', () => {
    const geste = { type: 'creer' as const, date: '2026-12-15' };
    const mardiEtJeudi = saisie('', { date: '2026-12-15', libelle: 'Lecture', jours: ['jeu', 'mar'] });
    expect(actionDuGeste(geste, mardiEtJeudi, CATALOGUE)).toEqual({
      type: 'exception',
      demande: { type: 'ajoute', date: '2026-12-15', libelle: 'Lecture', repete: { jours: ['mar', 'jeu'] } },
    });
    expect(actionDuGeste(geste, { ...mardiEtJeudi, jusqu: '2027-01-03' }, CATALOGUE)).toMatchObject({ demande: { repete: { jours: ['mar', 'jeu'], jusqu: '2027-01-03' } } });
    expect(manqueALaCreation({ ...mardiEtJeudi, jusqu: '2026-12-01' })).toBe('La répétition finit avant de commencer.');
    expect(resumeDeLaCreation(mardiEtJeudi)).toBe('Chaque mardi et jeudi, à partir du mardi 15 décembre');
    // Le jour choisi n'est pas un jour de la règle (samedi 12) : elle commence au premier qui en fait partie.
    expect(premierJourDu('2026-12-12', ['mar', 'jeu'])).toBe('2026-12-15');
    expect(resumeDeLaCreation({ ...mardiEtJeudi, date: '2026-12-12' })).toBe('Chaque mardi et jeudi, à partir du mardi 15 décembre');
    expect(resumeDeLaCreation(saisie('', { date: '2026-12-15', libelle: 'Dentiste' }))).toBe('Mardi 15 décembre');
  });

  it('créer un engagement suivi : par une tâche Todoist cochée (étiquette exigée) ou par une séance Hevy', () => {
    const geste = { type: 'creer' as const, date: '2026-12-19' };
    expect(manqueALaCreation(saisie('', { libelle: 'Lecture', suivi: 'coche' }))).toBe('Indiquez l’étiquette Todoist de la tâche à cocher.');
    expect(actionDuGeste(geste, saisie('', { libelle: 'Lecture', suivi: 'coche', etiquette: ' lecture ' }), CATALOGUE)).toMatchObject({
      demande: { verification: { mesure: 'coche', etiquette: 'lecture' } },
    });
    expect(actionDuGeste(geste, saisie('18:00', { libelle: 'Escalade', suivi: 'seance' }), CATALOGUE)).toMatchObject({ demande: { verification: { mesure: 'seance' } } });
  });

  it('changer l’heure d’un engagement répété : ce jour-là seulement, ou ce jour et tous les suivants', () => {
    const lecture = engagement({ id: 'Lecture', nom: 'Lecture', origine: 'exception', heure: '2026-12-17T21:00:00Z', repete: { depuis: '2026-12-01', jours: ['mar', 'jeu'], jusqu: null } });
    const geste = { type: 'changer_heure' as const, date: '2026-12-17', engagement: lecture };
    expect(choixDeLaPortee(geste)).toBe(true);
    expect(actionDuGeste(geste, saisie('19:00'), CATALOGUE)).toEqual({ type: 'exception', demande: { type: 'decale', date: '2026-12-17', engagement: 'Lecture', heure: '19:00' } });
    expect(actionDuGeste(geste, saisie('19:00', { portee: 'suite' }), CATALOGUE)).toEqual({ type: 'suite', corps: { date: '2026-12-17', engagement: 'Lecture', heure: '19:00' } });
    // Pour la suite, l'heure peut être retirée : il devient dû dans la journée.
    expect(actionDuGeste(geste, saisie('', { portee: 'suite' }), CATALOGUE)).toEqual({ type: 'suite', corps: { date: '2026-12-17', engagement: 'Lecture' } });
    // Un engagement de la configuration ne change que jour par jour.
    expect(choixDeLaPortee({ type: 'changer_heure', date: '2026-12-17', engagement: salle })).toBe(false);
    expect(actionDuGeste({ type: 'changer_heure', date: '2026-12-17', engagement: salle }, saisie('18:30', { portee: 'suite' }), CATALOGUE)).toMatchObject({ type: 'exception', demande: { type: 'decale' } });
  });

  it('arrêter une répétition : à partir du jour choisi', () => {
    const lecture = engagement({ id: 'Lecture', nom: 'Lecture', origine: 'exception', repete: { depuis: '2026-12-01', jours: ['mar', 'jeu'], jusqu: null } });
    const geste = { type: 'arreter' as const, date: '2026-12-17', engagement: lecture };
    expect(actionDuGeste(geste, saisie(''), CATALOGUE)).toEqual({ type: 'exception', demande: { type: 'arrete', date: '2026-12-17', engagement: 'Lecture' } });
    expect(titreDuGeste(geste)).toBe('Arrêter Lecture');
    expect(joursDuGeste(geste)).toBe('À partir du jeudi 17 décembre. Les jours d’avant gardent leur histoire.');
  });

  it('dit en une ligne quand un engagement revient et ce qui le prouve', () => {
    expect(resumeDesJours(['ven', 'lun', 'mer'])).toBe('Chaque lundi, mercredi et vendredi');
    expect(resumeDesJours(['sam'])).toBe('Chaque samedi');
    expect(resumeDesJours(['lun', 'mar', 'mer', 'jeu', 'ven'])).toBe('Du lundi au vendredi');
    expect(resumeDesJours(['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'])).toBe('Tous les jours');
    expect(resumeDuSuivi({ mesure: 'coche', etiquette: 'maths' })).toBe('Fait quand une tâche Todoist « maths » est cochée');
    expect(resumeDuSuivi({ mesure: 'seance', etiquette: null })).toBe('Fait quand une séance Hevy est enregistrée');
  });

  it('l’heure peut rester vide pour un engagement de la configuration, ajouté ou déplacé', () => {
    expect(heureFacultative({ type: 'ajouter', date: '2026-12-19', modele: CATALOGUE[1]! })).toBe(true);
    expect(heureFacultative({ type: 'deplacer', de: '2026-12-17', vers: '2026-12-19', engagement: salle })).toBe(true);
    expect(heureFacultative({ type: 'changer_heure', date: '2026-12-17', engagement: salle })).toBe(false);
  });

  it('un lâcher ne déplace que vers un autre jour, à venir, qui n’a pas déjà l’engagement', () => {
    const source = { date: '2026-12-17', engagement: salle };
    expect(gesteAuLacher(source, jour('2026-12-19', []))).toEqual({ type: 'deplacer', de: '2026-12-17', vers: '2026-12-19', engagement: salle });
    expect(gesteAuLacher(source, jour('2026-12-17', [salle]))).toBeNull();
    expect(gesteAuLacher(source, jour('2026-12-10', [], false))).toBeNull();
    expect(gesteAuLacher(source, jour('2026-12-18', [engagement({ id: 'salle' })]))).toBeNull();
    // Un jour où la salle a été retirée peut la recevoir de nouveau.
    expect(gesteAuLacher(source, jour('2026-12-18', [engagement({ id: 'salle', etat: 'saute_declare' })]))).not.toBeNull();
  });

  it('seul un engagement encore à faire, un jour qui n’est pas passé, se modifie ; on n’ajoute que ce qui manque', () => {
    const demain = jour('2026-12-18', [salle, engagement({ id: 'maths', etat: 'fait' })]);
    expect(modifiable(salle, demain)).toBe(true);
    expect(modifiable(demain.engagements[1]!, demain)).toBe(false);
    expect(modifiable(salle, jour('2026-12-10', [salle], false))).toBe(false);
    expect(ajoutables(demain, CATALOGUE)).toEqual([]);
    expect(ajoutables(jour('2026-12-19', [salle]), CATALOGUE).map((c) => c.id)).toEqual(['maths']);
    expect(ajoutables(jour('2026-12-10', [], false), CATALOGUE)).toEqual([]);
  });
});
