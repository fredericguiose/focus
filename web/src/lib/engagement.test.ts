import { describe, expect, it } from 'vitest';

import { reveilDe } from './engagement';

describe('ajouter un engagement', () => {
  it('calcule le réveil = heure − préparation, y compris avant minuit', () => {
    expect(reveilDe('08:00', 45)).toEqual({ reveil: '07:15', veille: false });
    expect(reveilDe('00:30', 60)).toEqual({ reveil: '23:30', veille: true });
    expect(reveilDe('8:0', 30)).toBeNull();
  });
});
