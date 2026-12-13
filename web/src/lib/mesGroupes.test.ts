import { describe, expect, it } from 'vitest';

import type { GroupeApps } from '@/api/contrat';
import { appsDisponibles, basculerMonGroupe, etatMonGroupe, groupeDuChoix, preselection } from './mesGroupes';

const BLOQUEES = [
  { id: 'claude_ai', nom: 'Claude' },
  { id: 'chatgpt', nom: 'ChatGPT' },
  { id: 'youtube', nom: 'YouTube' },
];
const IA: GroupeApps = { id: 'g_ia', nom: 'IA', apps: ['claude_ai', 'chatgpt'], preselection: true };
const VIDEO: GroupeApps = { id: 'g_video', nom: 'Vidéo', apps: ['youtube', 'twitch'], preselection: false };
const MATIN: GroupeApps = { id: 'g_matin', nom: 'Matin', apps: ['gmail'], preselection: true };

describe('mes groupes d’apps', () => {
  it('un groupe ne coche que ses apps bloquées en ce moment', () => {
    expect(appsDisponibles(VIDEO, BLOQUEES)).toEqual(['youtube']);
    expect(etatMonGroupe(MATIN, BLOQUEES, [])).toBe('indisponible');
  });

  it('état et bascule : vide → tout coché → retiré ; partiel → complété', () => {
    expect(etatMonGroupe(IA, BLOQUEES, [])).toBe('vide');
    expect(basculerMonGroupe(IA, BLOQUEES, ['youtube'])).toEqual(['youtube', 'claude_ai', 'chatgpt']);
    expect(etatMonGroupe(IA, BLOQUEES, ['claude_ai'])).toBe('partiel');
    expect(basculerMonGroupe(IA, BLOQUEES, ['claude_ai'])).toEqual(['claude_ai', 'chatgpt']);
    expect(etatMonGroupe(IA, BLOQUEES, ['chatgpt', 'claude_ai', 'youtube'])).toBe('coche');
    expect(basculerMonGroupe(IA, BLOQUEES, ['chatgpt', 'claude_ai', 'youtube'])).toEqual(['youtube']);
  });

  it('présélection : les groupes marqués, sans doublon, sans app non bloquée', () => {
    expect(preselection([IA, VIDEO, MATIN], BLOQUEES)).toEqual(['claude_ai', 'chatgpt']);
    expect(preselection([VIDEO], BLOQUEES)).toEqual([]);
  });

  it('le choix en cours est-il déjà un groupe ?', () => {
    expect(groupeDuChoix([IA, VIDEO], ['chatgpt', 'claude_ai'])?.nom).toBe('IA');
    expect(groupeDuChoix([IA, VIDEO], ['chatgpt'])).toBeUndefined();
  });
});
