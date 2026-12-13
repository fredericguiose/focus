import { describe, expect, it } from 'vitest';

import type { EngagementAuCalendrier, ReponseEngagements } from '@/api/contrat';
import { bilanDuMois, decalerMois, jourInitial, titreMois, trierParHeure } from './moisEngagements';

const e = (id: string, etat: EngagementAuCalendrier['etat'], heure: string | null = null): EngagementAuCalendrier => ({
  id,
  nom: id,
  heure,
  obligatoire: true,
  origine: 'routine',
  verifiable: id !== 'cours',
  etat,
  deplace_de: null,
  repete: null,
  suivi: null,
  icone: null,
});

describe('mois de la page Engagements', () => {
  it('navigue d’un mois à l’autre, années comprises, et titre le mois', () => {
    expect(decalerMois('2026-12', 1)).toBe('2027-01');
    expect(decalerMois('2027-01', -1)).toBe('2026-12');
    expect(decalerMois('2026-12', -12)).toBe('2025-12');
    expect(titreMois('2026-12')).toBe('Décembre 2026');
    expect(titreMois('2027-02')).toBe('Février 2027');
  });

  it('trie par heure, les engagements sans heure ensuite dans l’ordre reçu', () => {
    const tries = trierParHeure([e('planning', 'a_faire'), e('salle', 'a_faire', '2026-12-17T20:00:00Z'), e('maths', 'a_faire'), e('cours', 'prevu', '2026-12-17T10:00:00Z')]);
    expect(tries.map((x) => x.id)).toEqual(['cours', 'salle', 'planning', 'maths']);
  });

  it('bilan : tenus sur dus, jours du mois seulement, jusqu’à aujourd’hui, sans ce qui reste à faire', () => {
    const reponse: ReponseEngagements = {
      mois: '2026-12',
      aujourdhui: '2026-12-03',
      catalogue: [
        { id: 'salle', nom: 'Salle', verifiable: true, heure: '17:00', preparation_min: 30, jours: [], suivi: null, icone: null },
        { id: 'cours', nom: 'Cours', verifiable: false, heure: null, preparation_min: null, jours: [], suivi: null, icone: null },
        { id: 'maths', nom: 'Maths', verifiable: true, heure: null, preparation_min: null, jours: [], suivi: null, icone: null },
      ],
      jours: [
        { date: '2026-11-30', modifiable: false, engagements: [e('salle', 'saute_non_declare'), e('maths', 'fait')] },
        { date: '2026-12-01', modifiable: false, engagements: [e('salle', 'fait'), e('cours', 'passe'), e('maths', 'saute_non_declare')] },
        { date: '2026-12-02', modifiable: false, engagements: [e('salle', 'saute_declare'), e('maths', 'fait')] },
        { date: '2026-12-03', modifiable: true, engagements: [e('salle', 'a_faire'), e('maths', 'fait')] },
        { date: '2026-12-04', modifiable: true, engagements: [e('salle', 'a_faire'), e('maths', 'a_faire')] },
      ],
    };
    expect(bilanDuMois(reponse)).toEqual([
      { id: 'salle', nom: 'Salle', tenus: 1, attendus: 2 },
      { id: 'maths', nom: 'Maths', tenus: 2, attendus: 3 },
    ]);
    expect(jourInitial(reponse)).toBe('2026-12-03');
    expect(jourInitial({ ...reponse, mois: '2027-01' })).toBe('2027-01-01');
  });
});
