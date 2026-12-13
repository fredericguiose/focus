// 13/12 : la condition `engagement_fait` lit les preuves du jour (séances, coches) chargées avec le contexte.
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { lireConfig } from '../../core/src/config';
import { Horloge, MARDI, client, creerJeton, exempleYaml, installerConfig } from './aides';

// Mardi 3 nov. 2026, 11:00 à Paris. « Travail » n'a pas de preuve dans l'exemple : on lui en donne une
// (une tâche cochée « boulot »), et un mode RECOMPENSE s'ouvre quand il est fait.
const yaml = exempleYaml
  .replace('\n  WORK:\n', '\n  RECOMPENSE:\n    quand: { engagement_fait: sport }\n    effets: {}\n  WORK:\n')
  .replaceAll('modes: [NIGHT_LOCK, MORNING_LOCK, EVENING_FREE, WORK]', 'modes: [NIGHT_LOCK, MORNING_LOCK, EVENING_FREE, RECOMPENSE, WORK]');

describe('engagement_fait', () => {
  const horloge = Horloge.a(MARDI.matin);
  const api = client(horloge);
  let pc: string;
  const mode = async () => (await api.get('/v1/planning', pc)).corps.segments[0].mode;

  beforeEach(async () => {
    horloge.regler(MARDI.matin);
    await installerConfig(lireConfig(yaml));
    pc = await creerJeton('appareil', 'pc_linux');
  });

  it('le mode s’ouvre dès que la séance du jour est enregistrée, pas pour celle de la veille', async () => {
    const avant = await mode();
    expect(avant).not.toBe('RECOMPENSE');
    const seance = (cle: string, debut: string) =>
      env.DB.batch([
        env.DB.prepare(`INSERT INTO mesures (utilisateur, type, source, cle, debut, fin, valeur, details, recu_le) VALUES ('alice', 'seance', 'hevy', ?, ?, NULL, NULL, NULL, ?)`).bind(cle, debut, debut),
        env.DB.prepare(`DELETE FROM cache_calculs WHERE utilisateur = 'alice'`),
      ]);
    await seance('hier', '2026-11-02T06:00:00Z');
    expect(await mode()).toBe(avant);
    await seance('ce-matin', '2026-11-03T05:10:00Z');
    expect(await mode()).toBe('RECOMPENSE');
  });
});
