// Pilotage de Focus par Claude Code (CDC §17, 02/12) : le jeton d'appareil « claude_code » peut
// prévisualiser et enregistrer une exception ; les autres jetons d'appareil restent refusés.
import { beforeEach, describe, expect, it } from 'vitest';
import { Horloge, MARDI, client, creerJeton, installerConfig, poserTaches, tache } from './aides';

const RETRAIT = { type: 'retire', date: '2026-11-04', engagement: 'sport', raison: 'Éval de maths et fiche d’orientation le même jour : séance du jeudi annulée, équilibre haut/bas gardé.' };

describe('exceptions par le jeton claude_code', () => {
  const horloge = Horloge.a(MARDI.matin);
  const api = client(horloge);
  let claude: string;
  let pc: string;

  beforeEach(async () => {
    horloge.regler(MARDI.matin);
    await installerConfig();
    claude = await creerJeton('appareil', 'claude_code', 'pc_linux');
    pc = await creerJeton('appareil', 'pc_linux', 'pc_linux');
  });

  it('claude_code : aperçu du prix puis enregistrement', async () => {
    const prix = await api.post('/v1/exceptions/prix', claude, RETRAIT);
    expect(prix.statut).toBe(200);
    const r = await api.post('/v1/exceptions', claude, RETRAIT);
    expect(r.statut).toBe(201);
  });

  it('claude_code ouvre, complète et ferme une session pour le PC, pas pour l’iPhone', async () => {
    await poserTaches([tache({ id: '1', contenu: 'DM de maths' })]);
    const r = await api.post('/v1/sessions', claude, { appareil: 'pc_linux', tache_id: '1', apps: ['chatgpt'] });
    expect(r.statut).toBe(201);
    const id = r.corps.session.id;
    expect((await api.post(`/v1/sessions/${id}/apps`, claude, { app: 'gemini' })).statut).toBe(200);
    expect((await api.post(`/v1/sessions/${id}/fermer`, claude, {})).statut).toBe(200);
    expect((await api.post('/v1/sessions', claude, { appareil: 'iphone', tache_id: '1', apps: ['chatgpt'] })).statut).toBe(403);
  });

  it('autre jeton d’appareil : 403', async () => {
    expect((await api.post('/v1/exceptions', pc, RETRAIT)).statut).toBe(403);
    expect((await api.post('/v1/exceptions/prix', pc, RETRAIT)).statut).toBe(403);
  });
});
