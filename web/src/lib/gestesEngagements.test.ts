import { describe, expect, it } from 'vitest';

import type { EngagementAuCalendrier, EngagementAuCatalogue, JourDEngagements } from '@/api/contrat';
import { actionDuGeste, ajoutables, confirmationDuGeste, gesteAuLacher, heureFacultative, heureInitiale, joursDuGeste, modifiable, type Saisie, saisieInitiale } from './gestesEngagements';

const CATALOGUE: EngagementAuCatalogue[] = [
  { id: 'salle', nom: 'Salle', verifiable: true, heure: '17:00', preparation_min: 30 },
  { id: 'maths', nom: 'Maths', verifiable: true, heure: null, preparation_min: null },
];
const engagement = (p: Partial<EngagementAuCalendrier> & { id: string }): EngagementAuCalendrier => ({
  nom: p.id,
  heure: null,
  obligatoire: true,
  origine: 'routine',
  verifiable: true,
  etat: 'a_faire',
  deplace_de: null,
  ...p,
});
const jour = (date: string, engagements: EngagementAuCalendrier[], modifiable = true): JourDEngagements => ({ date, modifiable, engagements });
const salle = engagement({ id: 'salle', heure: '2026-12-17T20:00:00Z' });
/** La saisie de la fenêtre : l'heure, et pour une création le nom, la préparation, le caractère facultatif. */
const saisie = (heure: string, creation: Partial<Saisie> = {}): Saisie => ({ heure, libelle: '', preparationMin: 30, facultatif: false, ...creation });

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

  it('créer : un nom et une heure, la préparation choisie, facultatif si demandé', () => {
    const geste = { type: 'creer' as const, date: '2026-12-19' };
    expect(saisieInitiale(geste, CATALOGUE, 'America/Cayenne')).toEqual({ heure: '', libelle: '', preparationMin: 30, facultatif: false });
    expect(heureFacultative(geste)).toBe(false);
    // Incomplet : pas de nom, ou pas d'heure.
    expect(actionDuGeste(geste, saisie('15:00'), CATALOGUE)).toBeNull();
    expect(actionDuGeste(geste, saisie('15:00', { libelle: '   ' }), CATALOGUE)).toBeNull();
    expect(actionDuGeste(geste, saisie('', { libelle: 'Dentiste' }), CATALOGUE)).toBeNull();
    expect(actionDuGeste(geste, saisie('15:00', { libelle: ' Dentiste ', preparationMin: 45 }), CATALOGUE)).toEqual({
      type: 'exception',
      demande: { type: 'ajoute', date: '2026-12-19', libelle: 'Dentiste', heure: '15:00', preparationMin: 45 },
    });
    expect(actionDuGeste(geste, saisie('15:00', { libelle: 'Dentiste', facultatif: true }), CATALOGUE)).toMatchObject({ demande: { obligatoire: false } });
    expect(confirmationDuGeste(geste, saisie('15:00', { libelle: ' Dentiste ' }))).toBe('Dentiste ajouté');
  });

  it('créer sous le nom d’un engagement de la configuration : c’est cet engagement-là', () => {
    const geste = { type: 'creer' as const, date: '2026-12-19' };
    expect(actionDuGeste(geste, saisie('18:00', { libelle: 'Salle' }), CATALOGUE)).toMatchObject({ demande: { type: 'ajoute', libelle: 'salle', heure: '18:00' } });
    expect(actionDuGeste(geste, saisie('18:00', { libelle: 'MATHS' }), CATALOGUE)).toMatchObject({ demande: { libelle: 'maths' } });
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
