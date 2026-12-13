import { describe, expect, it } from 'vitest';

import { heuresProposees, nomDuMode, phraseSommeilPerdu, sommeilPerduMin } from './nuit';

const JOURNEE = { coucherPrevu: '2026-12-13T00:30:00Z', leverSuivant: '2026-12-13T09:00:00Z' }; // 21:30 → 06:00 à Cayenne

describe('nuit — ce que l’interface en dit', () => {
  it('le mode porte le nom du plancher de la configuration', () => {
    expect(nomDuMode(360)).toBe('Mode −6 h');
    expect(nomDuMode(390)).toBe('Mode −6 h 30');
    expect(nomDuMode(undefined)).toBe('Nuit sans coucher');
  });

  it('sommeil perdu : depuis le coucher prévu, jamais avant, jamais au-delà du lever', () => {
    expect(sommeilPerduMin(JOURNEE, Date.parse('2026-12-13T00:00:00Z'))).toBe(0);
    expect(sommeilPerduMin(JOURNEE, Date.parse('2026-12-13T00:31:10Z'))).toBe(1);
    expect(sommeilPerduMin(JOURNEE, Date.parse('2026-12-13T02:18:00Z'))).toBe(108);
    expect(sommeilPerduMin(JOURNEE, Date.parse('2026-12-13T12:00:00Z'))).toBe(510);
  });

  it('la phrase, dans ses mots', () => {
    expect(phraseSommeilPerdu(1)).toBe('Ça fait 1 min de sommeil que tu as perdu.');
    expect(phraseSommeilPerdu(60)).toBe('Ça fait 1 h de sommeil que tu as perdu.');
    expect(phraseSommeilPerdu(108)).toBe('Ça fait 1 h 48 de sommeil que tu as perdu.');
  });

  it('heures proposées après le verrou : à partir de maintenant, sans dépasser la limite', () => {
    const maintenant = Date.parse('2026-12-13T02:12:40Z'); // 23:12:40 à Cayenne
    const limite = maintenant + 30 * 60_000;
    expect(heuresProposees(maintenant, [10, 20, 30], 'America/Cayenne', limite)).toEqual([
      { minutes: 10, heure: '23:22' },
      { minutes: 20, heure: '23:32' },
      { minutes: 30, heure: '23:42' },
    ]);
    // Une limite plus courte que le pas demandé l'écarte.
    expect(heuresProposees(maintenant, [10, 45], 'America/Cayenne', limite)).toEqual([{ minutes: 10, heure: '23:22' }]);
    // Avant le verrou : à partir du coucher, sans limite.
    expect(heuresProposees(Date.parse('2026-12-13T00:30:00Z'), [15, 30, 60], 'America/Cayenne').map((h) => h.heure)).toEqual(['21:45', '22:00', '22:30']);
  });
});
