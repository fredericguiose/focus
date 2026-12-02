import { describe, expect, it } from 'vitest';

import { longueurRaison, validerFriction } from './decisionNuit';

const raison50 = 'x'.repeat(50);

describe('validerFriction', () => {
  it('exige au moins 50 caractères, sans phrase (02/12)', () => {
    expect(validerFriction(raison50)).toEqual({ longueur: 50, valide: true });
    expect(validerFriction('x'.repeat(49)).valide).toBe(false);
  });

  it('ne compte pas les espaces de bord', () => {
    expect(longueurRaison(`   ${'x'.repeat(49)}   `)).toBe(49);
  });

  it('compte un émoji comme un seul caractère (compte le plus strict)', () => {
    expect(longueurRaison('😴'.repeat(50))).toBe(50);
    expect(longueurRaison('😴'.repeat(25))).toBe(25);
  });
});
