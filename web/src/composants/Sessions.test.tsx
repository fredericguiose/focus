import { fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { GroupeApps } from '@/api/contrat';
import { creerApiSimulee } from '@/api/simule';
import { parTache, resumeDesApps } from '@/composants/sessions/Historique';
import { EcranSessions } from '@/ecrans/Sessions';
import { avancer, rendreAvecFocus, vider } from '@/test/rendu';

// Mardi 15:00 à Paris : mode WORK, une session de démonstration attend une réponse (attente 5 s,
// posée il y a 1 s).
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-03T14:00:00Z'));
});

const bouton = (nom: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name: nom });

describe('question de session', () => {
  it('s’ouvre d’elle-même ; « Je continue » attend attente_s ; « J’arrête » est immédiat', async () => {
    await rendreAvecFocus(<EcranSessions />, creerApiSimulee({ fuseau: 'Europe/Paris' }));
    expect(screen.getByRole('dialog', { name: 'Toujours sur « Exercices de probabilités » ?' })).toBeTruthy();

    expect(bouton(/Je continue/).disabled).toBe(true);
    expect(bouton(/Je continue/).textContent).toBe('Je continue (4 s)');
    expect(bouton("J'arrête").disabled).toBe(false);
    expect(screen.getByRole('progressbar', { name: 'Attente avant de continuer' })).toBeTruthy();

    await avancer(3_000);
    expect(bouton(/Je continue/).textContent).toBe('Je continue (1 s)');
    expect(bouton(/Je continue/).disabled).toBe(true);

    await avancer(1_000);
    expect(bouton(/Je continue/).disabled).toBe(false);

    fireEvent.click(bouton(/Je continue/));
    await vider();
    expect(screen.queryByRole('button', { name: /Je continue/ })).toBeNull();
    expect(screen.getByText(/Prochaine question dans/)).toBeTruthy();
    // La question suivante est déjà dans le statut (posee_a futur) : pas de dialogue avant posee_a.
    expect(screen.queryByRole('dialog')).toBeNull();

    // Intervalle simulé de 30 s. Seconde par seconde : un rafraîchissement du statut lancé au milieu
    // d'une longue avance ne se résoudrait qu'à la fin, avec une heure serveur périmée.
    for (let i = 0; i < 31; i++) await avancer(1_000);
    expect(screen.getByRole('dialog', { name: 'Toujours sur « Exercices de probabilités » ?' })).toBeTruthy();
  });

  it('« J’arrête » ferme la session sans attendre', async () => {
    await rendreAvecFocus(<EcranSessions />, creerApiSimulee({ fuseau: 'Europe/Paris' }));
    fireEvent.click(bouton("J'arrête"));
    await vider();
    expect(screen.getByText('Aucune session ouverte.')).toBeTruthy();
  });

  it('se referme sans répondre et se rouvre par « Répondre »', async () => {
    await rendreAvecFocus(<EcranSessions />, creerApiSimulee({ fuseau: 'Europe/Paris' }));
    fireEvent.click(bouton('Fermer'));
    await vider();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(bouton('Répondre'));
    await vider();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

describe('ouverture de session', () => {
  // Sans groupe à soi (`groupes: []`), la fenêtre liste les groupes de la configuration, comme avant le 12/12.
  async function preparer(groupes: GroupeApps[] = []) {
    const api = creerApiSimulee({ fuseau: 'Europe/Paris', groupes });
    const ouvrir = vi.spyOn(api, 'ouvrirSession');
    const enregistrerGroupes = vi.spyOn(api, 'enregistrerGroupesApps');
    await rendreAvecFocus(<EcranSessions />, api);
    // La question de la session de démonstration s'ouvre d'elle-même : on la laisse de côté.
    fireEvent.click(bouton('Fermer'));
    await vider();
    fireEvent.click(screen.getAllByRole('button', { name: 'Ouvrir une session' })[0]!);
    await vider();
    return { ouvrir, enregistrerGroupes };
  }

  const choisir = () => {
    fireEvent.click(screen.getByRole('radio', { name: /Exercices de probabilités/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tout le groupe Divertissement' }));
  };

  it('grise les tâches non éligibles avec leur heure d’éligibilité', async () => {
    await preparer();
    const recente = screen.getByRole<HTMLButtonElement>('radio', { name: /Relire le chapitre 4/ });
    expect(recente.disabled).toBe(true);
    expect(screen.getByText('dès 15:10')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('radio', { name: /Exercices de probabilités/ }).disabled).toBe(false);
  });

  it('une raison à la place de l’attente (12/12) : l’envoi part dès qu’elle est assez longue', async () => {
    const { ouvrir } = await preparer();
    expect(bouton('Ouvrir la session').disabled).toBe(true);

    choisir();
    // Tâche et apps choisies : il manque encore la raison.
    expect(bouton('Ouvrir la session').disabled).toBe(true);
    expect(screen.getByText('0 / 20 caractères')).toBeTruthy();
    const raison = screen.getByLabelText('Pourquoi en avez-vous besoin ?');
    fireEvent.change(raison, { target: { value: '  trop court  ' } });
    expect(screen.getByText('10 / 20 caractères')).toBeTruthy();
    expect(bouton('Ouvrir la session').disabled).toBe(true);
    fireEvent.change(raison, { target: { value: ' Regarder la correction des exercices. ' } });
    expect(bouton('Ouvrir la session').disabled).toBe(false);

    fireEvent.click(bouton('Ouvrir la session'));
    await avancer(50);
    expect(ouvrir).toHaveBeenCalledTimes(1);
    expect(ouvrir).toHaveBeenCalledWith({ appareil: 'pc_linux', tache_id: 't1', apps: ['youtube', 'x'], raison: 'Regarder la correction des exercices.' });
    await avancer(50);
    expect(screen.getByText('Session ouverte')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('montre tous les appareils ; celui où une session est impossible est désactivé, avec son motif', async () => {
    await preparer();
    const radio = (nom: RegExp) => screen.getByRole<HTMLButtonElement>('radio', { name: nom });
    expect(radio(/^PC Linux/).disabled).toBe(false);
    expect(radio(/^iPhone/).disabled).toBe(false);
    expect(radio(/^PC Windows/).disabled).toBe(true);
    expect(screen.getByText('Aucun compte de travail sur ce PC')).toBeTruthy();
  });

  it('apps par groupe : « tout le groupe », ou une app à la fois en dépliant le groupe ; les apps hors groupe seules', async () => {
    await preparer();
    const tout = screen.getByRole('checkbox', { name: 'Tout le groupe IA conversationnelle' });
    expect(tout.getAttribute('data-state')).toBe('unchecked');
    expect(screen.queryByRole('checkbox', { name: 'Gemini' })).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: /Choisir/ })[1]!);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Gemini' }));
    expect(tout.getAttribute('data-state')).toBe('indeterminate');
    expect(screen.getByText(/1 sur 3/)).toBeTruthy();
    fireEvent.click(tout);
    expect(tout.getAttribute('data-state')).toBe('checked');
    // Gmail n'est pas bloqué en Travail : il n'est pas proposé.
    expect(screen.queryByRole('checkbox', { name: 'Gmail' })).toBeNull();
  });

  it('mes groupes (12/12) : un toucher coche ses apps, la présélection est cochée d’office, la liste complète se déplie', async () => {
    const { ouvrir } = await preparer([
      { id: 'g_video', nom: 'Vidéo', apps: ['youtube'], preselection: true },
      { id: 'g_ia', nom: 'Mes IA', apps: ['claude_ai', 'chatgpt'], preselection: false },
      { id: 'g_matin', nom: 'Courrier', apps: ['gmail'], preselection: false },
    ]);
    const puce = (nom: string) => within(screen.getByRole('group', { name: 'Mes groupes' })).getByRole<HTMLButtonElement>('button', { name: nom });
    // « Vidéo » est une présélection : déjà cochée à l'ouverture.
    expect(puce('Vidéo').getAttribute('aria-pressed')).toBe('true');
    expect(puce('Mes IA').getAttribute('aria-pressed')).toBe('false');
    // Gmail n'est pas bloqué en Travail : ce groupe n'a rien à débloquer maintenant.
    expect(puce('Courrier').disabled).toBe(true);
    // Les groupes de la configuration ne s'imposent plus : ils sont derrière « Toutes les apps ».
    expect(screen.queryByRole('checkbox', { name: 'Tout le groupe Divertissement' })).toBeNull();
    fireEvent.click(puce('Mes IA'));
    expect(puce('Mes IA').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(bouton('Toutes les apps'));
    expect(screen.getByRole('checkbox', { name: 'Tout le groupe Divertissement' })).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: /Exercices de probabilités/ }));
    fireEvent.change(screen.getByLabelText('Pourquoi en avez-vous besoin ?'), { target: { value: 'Regarder la correction des exercices.' } });
    fireEvent.click(bouton('Ouvrir la session'));
    await avancer(50);
    expect(ouvrir).toHaveBeenCalledWith({ appareil: 'pc_linux', tache_id: 't1', apps: ['youtube', 'claude_ai', 'chatgpt'], raison: 'Regarder la correction des exercices.' });
  });

  it('garder le choix en cours comme groupe, sans quitter la fenêtre', async () => {
    const { enregistrerGroupes } = await preparer();
    // Rien de coché : rien à garder.
    expect(screen.queryByRole('button', { name: 'Garder ce choix comme groupe' })).toBeNull();
    // Divertissement est le premier groupe de la configuration : on le déplie pour ne cocher que YouTube.
    fireEvent.click(screen.getAllByRole('button', { name: /Choisir/ })[0]!);
    fireEvent.click(screen.getByRole('checkbox', { name: 'YouTube' }));
    fireEvent.click(bouton('Garder ce choix comme groupe'));
    expect(bouton('Enregistrer').disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Nom du groupe'), { target: { value: 'Vidéo' } });
    fireEvent.click(bouton('Enregistrer'));
    await avancer(50);
    expect(enregistrerGroupes).toHaveBeenCalledWith([{ nom: 'Vidéo', apps: ['youtube'], preselection: false }]);
    // Le groupe existe, coché (c'est le choix en cours), et il n'y a plus rien à garder.
    expect(within(screen.getByRole('group', { name: 'Mes groupes' })).getByRole('button', { name: 'Vidéo' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('button', { name: 'Garder ce choix comme groupe' })).toBeNull();
  });
});

describe('sessions la nuit', () => {
  it('explique pourquoi et jusqu’à quand, au lieu d’un bouton grisé muet', async () => {
    vi.setSystemTime(new Date('2026-11-03T21:00:00Z'));
    await rendreAvecFocus(<EcranSessions />, creerApiSimulee({ fuseau: 'Europe/Paris' }));
    // Lever du mercredi 05:30 à Paris : fin du mode NIGHT_LOCK donnée par l'API (`jusqua`).
    expect(screen.getByText("Sessions interdites pendant la nuit, jusqu'à mer. 05:30")).toBeTruthy();
    // Le motif de la nuit est dans le titre : seul le PC Windows a un motif à part.
    expect(screen.getByText('PC Windows : aucun compte de travail sur ce PC')).toBeTruthy();
    expect(screen.queryByText(/PC Linux :/)).toBeNull();
    expect(screen.getAllByRole<HTMLButtonElement>('button', { name: /Ouvrir une session/ }).every((b) => b.disabled)).toBe(true);
  });
});

describe('soirée libre', () => {
  it('aucun appareil possible : bouton grisé et motif de chaque appareil', async () => {
    vi.setSystemTime(new Date('2026-11-03T20:15:00Z'));
    await rendreAvecFocus(<EcranSessions />, creerApiSimulee({ fuseau: 'Europe/Paris' }));
    expect(screen.getByText('Aucune session possible en ce moment')).toBeTruthy();
    expect(screen.getByText("PC Linux : rien n'est bloqué en ce moment")).toBeTruthy();
    expect(screen.getByText('PC Windows : aucun compte de travail sur ce PC')).toBeTruthy();
    expect(screen.getAllByRole<HTMLButtonElement>('button', { name: /Ouvrir une session/, hidden: true }).every((b) => b.disabled)).toBe(true);
  });
});

describe('historique des sessions (12/12)', () => {
  it('par jour et par tâche, le temps d’abord ; le détail d’une tâche au clic ; 30 jours sur demande', async () => {
    vi.setSystemTime(new Date('2026-11-03T14:00:00Z'));
    const api = creerApiSimulee({ fuseau: 'Europe/Paris', phase: 'soiree' });
    const lire = vi.spyOn(api, 'historiqueSessions');
    await rendreAvecFocus(<EcranSessions />, api);
    await vider(); // l'historique se lit après le premier affichage
    // La question de la session en cours s'ouvre d'elle-même et masque la page aux lecteurs d'écran : `hidden`.
    const hier = screen.getByRole('region', { name: 'Hier', hidden: true });
    expect(within(hier).getByText('1 h 01')).toBeTruthy();
    // Une session par tâche : la raison se lit sans clic ; l'heure de fin et les apps sont dans le détail.
    const tache = within(hier).getByRole('button', { name: /Exercices de probabilités/, hidden: true });
    expect(tache.textContent).toContain('42 min');
    expect(tache.textContent).toContain('16:10 → 16:52');
    expect(tache.textContent).toContain('« Vérifier ma démarche sur les exercices 3 et 5. »');
    expect(within(hier).queryByText(/sans réponse à la question/)).toBeNull();
    fireEvent.click(within(hier).getByRole('button', { name: /exposé d'histoire/, hidden: true }));
    expect(within(hier).getByText(/sans réponse à la question/)).toBeTruthy();
    expect(within(hier).getByText('YouTube')).toBeTruthy();
    expect(lire).toHaveBeenLastCalledWith(7);
    // La session en cours figure dans la journée d'aujourd'hui.
    expect(screen.getByRole('region', { name: "Aujourd'hui", hidden: true }).textContent).toContain('en cours');
    // Une journée se replie sur son total.
    fireEvent.click(within(hier).getByRole('button', { name: /Hier/, hidden: true }));
    expect(within(hier).queryByRole('button', { name: /Exercices de probabilités/, hidden: true })).toBeNull();
    expect(within(hier).getByText('1 h 01')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: '30 jours', hidden: true }));
    await vider();
    expect(lire).toHaveBeenLastCalledWith(30);
  });

  it('les sessions d’une même tâche s’additionnent ; les tâches vont de la plus longue à la plus courte', () => {
    const s = (id: string, tache: string | null, debut: string, duree: number) =>
      ({ id, type: tache ? 'travail' : 'recherche_rapide', tache: tache ? { id: tache, nom: tache } : null, appareil: 'pc', apps: [], ouverte_le: `2026-11-02T${debut}:00Z`, fermee_le: `2026-11-02T${debut}:30Z`, motif_fin: 'fermee' as const, raison: null, duree_min: duree });
    const groupes = parTache([s('c', 'cley', '13:06', 26), s('m', 'maths', '10:08', 104), s('a', 'cley', '12:17', 26), s('r1', null, '09:00', 5), s('r2', null, '15:00', 3)]);
    expect(groupes.map((g) => [g.nom, g.total_min, g.sessions.map((x) => x.id)])).toEqual([
      ['maths', 104, ['m']],
      ['cley', 52, ['a', 'c']],
      ['Recherche rapide', 8, ['r1', 'r2']],
    ]);
  });

  it('une session qui a ouvert des groupes entiers : trois apps nommées, le reste compté', () => {
    const apps = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `a${i}`, nom: `App ${i + 1}` }));
    expect(resumeDesApps(apps(2))).toBe('App 1, App 2');
    expect(resumeDesApps(apps(4))).toBe('App 1, App 2, App 3, App 4');
    expect(resumeDesApps(apps(22))).toBe('App 1, App 2, App 3 et 19 autres');
  });

  it('13/12 — Claude Code a sa carte à part : l’usage de la semaine, sans plafond ; les flèches remontent', async () => {
    vi.setSystemTime(new Date('2026-11-04T14:00:00Z')); // mercredi
    const api = creerApiSimulee({ fuseau: 'Europe/Paris', phase: 'soiree' });
    const lire = vi.spyOn(api, 'usageClaudeCode');
    await rendreAvecFocus(<EcranSessions />, api);
    await vider();
    expect(screen.queryByText(/Plafond propre/)).toBeNull();
    // Lundi 95 min, mardi 140, mercredi 60 : 4 h 55.
    expect(screen.getByTestId('usage-total').textContent).toBe('4 h 55');
    expect(screen.getByRole('region', { name: 'Par dossier', hidden: true }).textContent).toContain('conversations/focus');
    fireEvent.click(screen.getByRole('button', { name: 'Semaine précédente (Claude Code)', hidden: true }));
    await vider();
    expect(lire).toHaveBeenLastCalledWith('2026-10-26');
    expect(screen.getByText(/Semaine du 26 oct\./)).toBeTruthy();
  });
});

describe('recherche rapide (12/12)', () => {
  async function preparer(rechercheRapide = true) {
    const api = creerApiSimulee({ fuseau: 'Europe/Paris', groupes: [], rechercheRapide });
    const ouvrir = vi.spyOn(api, 'ouvrirSession');
    const fermer = vi.spyOn(api, 'fermerSession');
    await rendreAvecFocus(<EcranSessions />, api);
    fireEvent.click(bouton('Fermer')); // la question de la session de démonstration
    await vider();
    return { ouvrir, fermer };
  }

  it('sans la clé de configuration : pas de bouton', async () => {
    await preparer(false);
    expect(screen.queryByRole('button', { name: /^Recherche rapide[^→]*$/ })).toBeNull();
  });

  it('sans tâche, sur un PC : des apps, une raison, et un compte à rebours jusqu’à « J’ai fini »', async () => {
    const { ouvrir, fermer } = await preparer();
    expect(bouton(/^Recherche rapide[^→]*$/).textContent).toContain('20 min');
    fireEvent.click(bouton(/^Recherche rapide[^→]*$/));
    await vider();
    const fenetre = screen.getByRole('dialog');
    expect(within(fenetre).getByText(/il reste 20 min sur 20 min/)).toBeTruthy();
    // La même fenêtre qu'une session, sans la tâche et sans le téléphone.
    expect(within(fenetre).queryByText('Tâche du jour')).toBeNull();
    expect(within(fenetre).queryByRole('radio', { name: /^iPhone/ })).toBeNull();
    const demarrer = () => within(fenetre).getByRole<HTMLButtonElement>('button', { name: 'Démarrer la recherche' });
    expect(demarrer().disabled).toBe(true);
    fireEvent.click(within(fenetre).getAllByRole('button', { name: /Choisir/ })[0]!);
    fireEvent.click(within(fenetre).getByRole('checkbox', { name: 'YouTube' }));
    fireEvent.change(within(fenetre).getByLabelText('Pourquoi en avez-vous besoin ?'), { target: { value: 'Retrouver la vidéo citée en cours.' } });
    expect(demarrer().disabled).toBe(false);
    fireEvent.click(demarrer());
    await avancer(50);
    expect(ouvrir).toHaveBeenCalledWith({ type: 'recherche_rapide', appareil: 'pc_linux', apps: ['youtube'], raison: 'Retrouver la vidéo citée en cours.' });
    await avancer(50);
    expect(screen.queryByRole('dialog')).toBeNull();
    // La carte : son nom, le temps qui reste, et le bouton qui arrête le compteur.
    expect(screen.getByText('Recherche rapide', { selector: '[data-slot="card-title"]' })).toBeTruthy();
    expect(screen.getByTestId('reste-recherche').textContent).toMatch(/^(19 min \d\d s|20 min 00 s)/);
    // Une seule à la fois : le bouton d'ouverture se grise.
    expect(bouton(/^Recherche rapide[^→]*$/).disabled).toBe(true);
    await avancer(5 * 60_000);
    expect(screen.getByTestId('reste-recherche').textContent).toMatch(/^1[45] min/);
    fireEvent.click(bouton("J'ai fini"));
    await avancer(100);
    expect(fermer).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('reste-recherche')).toBeNull();
    // Le reste du quota est gardé pour plus tard.
    expect(bouton(/^Recherche rapide[^→]*$/).textContent).toMatch(/1[45] min/);
    expect(bouton(/^Recherche rapide[^→]*$/).disabled).toBe(false);
  });
});
