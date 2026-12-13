import { describe, expect, it } from 'vitest';

import type { ArretsSemaine } from '@/api/contrat';
import { texteDesArrets } from './arrets';

const FUSEAU = 'America/Cayenne';
const APPAREILS = [{ appareil: 'pc_linux', type: 'pc_linux' as const }];
/** Dimanche 13 décembre 2026, 10:30 à Cayenne. */
const MAINTENANT = Date.parse('2026-12-13T13:30:00Z');

function semaine(arrets: ArretsSemaine['arrets']): ArretsSemaine {
  return { depuis: '2026-12-07T03:00:00Z', nombre: arrets.length, duree_min: arrets.reduce((t, a) => t + a.duree_min, 0), arrets };
}

describe('alerte des arrêts de Focus', () => {
  it('rien à dire sans arrêt, ni avec une API qui ne les donne pas', () => {
    expect(texteDesArrets(undefined, APPAREILS, FUSEAU, MAINTENANT)).toBeNull();
    expect(texteDesArrets(semaine([]), APPAREILS, FUSEAU, MAINTENANT)).toBeNull();
  });

  it('une nuit coupée : le jour du début, puis celui de la fin s’il diffère', () => {
    const t = texteDesArrets(
      semaine([{ appareil: 'pc_linux', debut: '2026-12-13T02:15:00Z', fin: '2026-12-13T13:08:00Z', duree_min: 653, cause: 'service' }]),
      APPAREILS,
      FUSEAU,
      MAINTENANT,
    );
    expect(t).toEqual({
      titre: 'Focus coupé 1 fois cette semaine : 10 h 53 sans blocage',
      lignes: [{ cle: 'pc_linux|2026-12-13T02:15:00Z', appareil: 'PC Linux', periode: 'sam. 23:15 → dim. 10:08', duree: '10 h 53', cause: 'arrêté alors que l’appareil tournait' }],
    });
  });

  it('plusieurs arrêts : total, cause inconnue, appareil hors de la liste nommé tel quel', () => {
    const t = texteDesArrets(
      semaine([
        { appareil: 'pc_linux', debut: '2026-12-09T18:00:00Z', fin: '2026-12-09T18:40:00Z', duree_min: 40, cause: 'inconnue' },
        { appareil: 'portable', debut: '2026-12-13T12:00:00Z', fin: '2026-12-13T12:30:00Z', duree_min: 30, cause: 'service' },
      ]),
      APPAREILS,
      FUSEAU,
      MAINTENANT,
    );
    expect(t?.titre).toBe('Focus coupé 2 fois cette semaine : 1 h 10 sans blocage');
    expect(t?.lignes.map((l) => `${l.appareil} · ${l.periode} · ${l.duree} · ${l.cause}`)).toEqual([
      'PC Linux · mer. 15:00 → 15:40 · 40 min · arrêt sans trace (tué, planté ou coupure de courant)',
      'portable · 09:00 → 09:30 · 30 min · arrêté alors que l’appareil tournait',
    ]);
  });
});
