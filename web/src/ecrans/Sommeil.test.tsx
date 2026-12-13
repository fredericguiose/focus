// Le soir et la nuit : page Sommeil (changer l'heure du coucher, renoncer au coucher) et carte du
// soir du tableau de bord (« Je vais dormir »). L'état vient de l'API simulée, comme en démonstration.
import { fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ApiFocus } from '@/api/contrat';
import { creerApiSimulee } from '@/api/simule';
import { CarteCeSoir } from '@/composants/statut/CarteCeSoir';
import { CarteMode } from '@/composants/statut/CarteMode';
import { EcranSommeil } from '@/ecrans/Sommeil';
import { EcranStatut } from '@/ecrans/Statut';
import { DELAI_APERCU_MS } from '@/hooks/useApercuPrix';
import { useHeureServeur, useStatut } from '@/hooks/useFocus';
import { oublierSemaines } from '@/hooks/useSemainePassee';
import { avancer, rendreAvecFocus, vider } from '@/test/rendu';

// Mardi 3 novembre à Paris : ouverture 19:50 (18:50Z), coucher 21:30 (20:30Z), lever mercredi 05:30.
// Demain : sport (réveil 05:30) et travail (réveil 06:30), obligatoires.
const JOURNEE = '2026-11-03T14:00:00Z';
const SOIREE = '2026-11-03T19:00:00Z';
const APRES_VERROU = '2026-11-03T20:40:00Z'; // 21:40, verrou posé depuis 10 min
const RAISON_100 = 'r'.repeat(100);
const RAISON_200 = 'r'.repeat(200);

function CeSoir() {
  return <CarteCeSoir statut={useStatut()} maintenant={useHeureServeur()} />;
}
function Mode() {
  return <CarteMode statut={useStatut()} maintenant={useHeureServeur()} />;
}

async function rendre(instant: string, ecran: React.ReactNode = <EcranSommeil />, nuit = true) {
  vi.setSystemTime(new Date(instant));
  const api = creerApiSimulee({ fuseau: 'Europe/Paris', nuit });
  const prix = vi.spyOn(api, 'prixException');
  const enregistrer = vi.spyOn(api, 'enregistrerException');
  await rendreAvecFocus(ecran, api);
  return { api, prix, enregistrer };
}

const bouton = (nom: string | RegExp) => screen.queryByRole<HTMLButtonElement>('button', { name: nom });
const saisir = (libelle: string | RegExp, valeur: string) => fireEvent.change(screen.getByLabelText(libelle), { target: { value: valeur } });
const champRaison = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: /^Raison/ });
const phraseAttendue = () => screen.getByTestId('phrase-attendue').textContent ?? '';

async function ouvrir(nom: string | RegExp) {
  fireEvent.click(bouton(nom)!);
  await vider();
  return screen.getByRole('dialog');
}

/** Recule le coucher par l'API, comme le ferait la fenêtre : raison et phrase du prix. */
async function reculer(api: ApiFocus, heure: string) {
  const demande = { type: 'coucher' as const, nuit: '2026-11-03', heure };
  const prix = await api.prixException({ demande });
  await api.enregistrerException({ demande, friction: { raison: RAISON_100, phrase: prix.phraseAttendue } });
}

beforeEach(() => {
  oublierSemaines();
  vi.useFakeTimers();
});

describe('page Sommeil — ce que la phase permet', () => {
  it('journée : dormir et changer l’heure sont libres ; le mode −6 h attend la soirée', async () => {
    await rendre(JOURNEE);
    expect(bouton(/Je vais dormir/)).not.toBeNull();
    expect(bouton(/Changer l'heure du coucher/)?.disabled).toBe(false);
    expect(screen.queryByText(/décision de nuit/)).toBeNull();
    // Le jour, il n'apparaît pas : il ne peut servir qu'une fois la soirée ouverte.
    expect(bouton(/Mode −6 h/)).toBeNull();
    expect(screen.queryByText(/à partir de l'ouverture de la soirée/)).toBeNull();
  });

  it('soirée : une raison de 50 caractères, sans phrase, autant de fois que voulu (02/12)', async () => {
    const { enregistrer } = await rendre(SOIREE);
    expect(bouton(/Changer l'heure du coucher/)?.textContent).toContain('décision de nuit');
    const fenetre = await ouvrir(/Changer l'heure du coucher/);
    const valider = () => within(fenetre).getByRole<HTMLButtonElement>('button', { name: "Changer l'heure" });
    saisir('Nouvelle heure de coucher', '22:00');
    await avancer(DELAI_APERCU_MS);
    expect(within(fenetre).queryByLabelText(/^Recopiez/)).toBeNull();
    expect(valider().disabled).toBe(true);
    fireEvent.change(champRaison(), { target: { value: 'r'.repeat(50) } });
    expect(valider().disabled).toBe(false);
    fireEvent.click(valider());
    await avancer(100);
    expect(enregistrer).toHaveBeenCalledWith({ demande: { type: 'coucher', nuit: '2026-11-03', heure: '22:00' }, friction: { raison: 'r'.repeat(50) } });
    expect(screen.queryByRole('dialog')).toBeNull();
    // La carte des reports la compte, avec sa raison.
    expect(screen.getByText(/21:30 → 22:00|22:00 → 22:00/)).toBeTruthy();
    expect(bouton(/Changer l'heure du coucher/)?.disabled).toBe(false);
  });

  it('sans les règles de nuit (02/12) : verrou posé, le coucher ne recule plus, pas de mode', async () => {
    await rendre(APRES_VERROU, <EcranSommeil />, false);
    expect(bouton(/Je vais dormir/)).toBeNull();
    expect(bouton(/Changer l'heure du coucher/)?.disabled).toBe(true);
    expect(screen.getByText(/le verrou est posé, le coucher ne recule plus/)).toBeTruthy();
    expect(bouton(/Mode −6 h/)).toBeNull();
  });
});

describe('page Sommeil — après le verrou (12/12)', () => {
  it('reculer le coucher : au plus 30 min, raison de 100 caractères et phrase recopiée', async () => {
    const { enregistrer } = await rendre(APRES_VERROU);
    expect(screen.getByText(/Verrou posé depuis 21:30 : le coucher recule de 30 min au plus à la fois/)).toBeTruthy();
    const fenetre = await ouvrir(/Reculer le coucher/);
    // L'heure la plus tardive est déjà choisie : maintenant (21:40) + 30 min.
    expect((within(fenetre).getByLabelText('Nouvelle heure de coucher') as HTMLInputElement).value).toBe('22:10');
    expect(within(fenetre).getByText(/Au plus tard 22:10 : un report à la fois/)).toBeTruthy();
    await avancer(DELAI_APERCU_MS);
    expect(phraseAttendue()).toBe('Je repousse mon coucher à 22:10 et je dormirai 7h20 au lieu de 8h00.');
    const valider = () => within(fenetre).getByRole<HTMLButtonElement>('button', { name: 'Reculer le coucher' });
    expect(valider().disabled).toBe(true);
    // 50 caractères ne suffisent plus ; la raison seule non plus.
    fireEvent.change(champRaison(), { target: { value: 'r'.repeat(50) } });
    expect(within(fenetre).getByText('50 / 100 caractères')).toBeTruthy();
    fireEvent.change(champRaison(), { target: { value: RAISON_100 } });
    expect(valider().disabled).toBe(true);
    // La phrase : un début juste n'est pas une faute, une faute se voit, la casse et les accents ne comptent pas.
    const champ = within(fenetre).getByLabelText('Recopiez cette phrase') as HTMLInputElement;
    fireEvent.change(champ, { target: { value: 'je repousse mon' } });
    expect(champ.getAttribute('aria-invalid')).toBe('false');
    fireEvent.change(champ, { target: { value: 'je repousse ma' } });
    expect(champ.getAttribute('aria-invalid')).toBe('true');
    fireEvent.change(champ, { target: { value: 'je repousse mon coucher a 22:10 et je dormirai 7h20 au lieu de 8h00' } });
    expect(valider().disabled).toBe(false);
    fireEvent.click(valider());
    await avancer(100);
    expect(enregistrer).toHaveBeenCalledWith({
      demande: { type: 'coucher', nuit: '2026-11-03', heure: '22:10' },
      friction: { raison: RAISON_100, phrase: 'je repousse mon coucher a 22:10 et je dormirai 7h20 au lieu de 8h00' },
    });
    // La soirée est rouverte jusqu'à 22:10, sous les mêmes règles : le verrou de cette nuit a déjà été posé.
    expect(bouton(/Je vais dormir/)).not.toBeNull();
    expect(bouton(/Reculer le coucher/)?.textContent).toContain('après le verrou');
    expect(screen.getByText(/Soirée rouverte après le verrou : le coucher recule de 30 min au plus à la fois/)).toBeTruthy();
  });

  it('le collage est refusé dans le champ de la phrase', async () => {
    await rendre(APRES_VERROU);
    const fenetre = await ouvrir(/Reculer le coucher/);
    await avancer(DELAI_APERCU_MS);
    fireEvent.change(champRaison(), { target: { value: RAISON_100 } });
    const champ = within(fenetre).getByLabelText('Recopiez cette phrase');
    expect(fireEvent.paste(champ, { clipboardData: { getData: () => phraseAttendue() } })).toBe(false);
  });

  it('sous 6 h : refus, retrait du sport proposé, et le mode −6 h en dernier recours', async () => {
    const { api, enregistrer } = await rendre(APRES_VERROU, null);
    // Quatre reports : 22:10, 22:40, 23:10, 23:30 (6 h pile avant le lever de 05:30).
    for (const [heure, le] of [['22:10', '2026-11-03T20:40:00Z'], ['22:40', '2026-11-03T21:11:00Z'], ['23:10', '2026-11-03T21:41:00Z'], ['23:30', '2026-11-03T22:11:00Z']] as const) {
      vi.setSystemTime(new Date(le));
      await reculer(api, heure);
    }
    vi.setSystemTime(new Date('2026-11-03T22:35:00Z')); // 23:35, verrou retombé à 23:30
    await rendreAvecFocus(<EcranSommeil />, api);
    const fenetre = await ouvrir(/Reculer le coucher/);
    await avancer(DELAI_APERCU_MS);
    expect(within(fenetre).getByText(/Sommeil prévu 5h25, sous le plancher de nuit de 6h00/i)).toBeTruthy();
    expect(within(fenetre).queryByLabelText(/^Raison/)).toBeNull();
    const retraits = within(fenetre).getByRole('region', { name: 'Dormir plus en retirant un engagement' });
    expect(retraits.textContent).toContain('Retirer Sport demain');
    expect(retraits.textContent).toContain('1 h de sommeil en plus');
    expect(retraits.textContent).toContain('lever à 06:30');
    expect(within(fenetre).getByRole('button', { name: 'Mode −6 h…' })).toBeTruthy();
    // Retirer le sport : obligatoire, donc une raison ; puis le même report passe.
    fireEvent.click(within(retraits).getByRole('button', { name: 'Retirer Sport' }));
    fireEvent.change(champRaison(), { target: { value: 'r'.repeat(50) } });
    fireEvent.click(within(retraits).getByRole('button', { name: 'Retirer Sport' }));
    await avancer(100);
    expect(enregistrer).toHaveBeenLastCalledWith({ demande: { type: 'retire', date: '2026-11-04', engagement: 'sport' }, friction: { raison: 'r'.repeat(50) } });
    await avancer(DELAI_APERCU_MS);
    expect(within(fenetre).queryByText(/sous le plancher/)).toBeNull();
    expect(phraseAttendue()).toBe('Je repousse mon coucher à 00:05 et je dormirai 6h25 au lieu de 8h00.');
  });
});

describe('mode −6 h (12/12)', () => {
  it('renoncer au coucher : ce que ça change, raison de 200 caractères et phrase ; puis le compteur', async () => {
    const { enregistrer } = await rendre(APRES_VERROU);
    const fenetre = await ouvrir(/Mode −6 h…/);
    expect(within(fenetre).getByRole('heading', { name: 'Mode −6 h' })).toBeTruthy();
    expect(within(fenetre).getByText(/rien ne se verrouille avant le lever, à 05:30/)).toBeTruthy();
    expect(within(fenetre).getByText(/L’écran du PC passe en noir et blanc/)).toBeTruthy();
    expect(within(fenetre).getByText(/Spotify : fermé sur le PC/)).toBeTruthy();
    await avancer(DELAI_APERCU_MS);
    // Avant de renoncer : ce qu'on peut retirer demain.
    expect(within(fenetre).getByRole('region', { name: 'Dormir plus en retirant un engagement' }).textContent).toContain('Retirer Sport demain');
    const valider = () => within(fenetre).getByRole<HTMLButtonElement>('button', { name: 'Renoncer au coucher' });
    expect(phraseAttendue()).toBe('Je renonce à mon coucher de cette nuit. Je me lève à 05:30 et chaque minute passée debout est du sommeil perdu.');
    const phrase = phraseAttendue();
    fireEvent.change(champRaison(), { target: { value: RAISON_100 } });
    saisir('Recopiez cette phrase', phrase);
    expect(valider().disabled).toBe(true); // 100 caractères : il en faut 200
    fireEvent.change(champRaison(), { target: { value: RAISON_200 } });
    expect(valider().disabled).toBe(false);
    fireEvent.click(valider());
    await avancer(100);
    expect(enregistrer).toHaveBeenCalledWith({ demande: { type: 'sous_plancher', nuit: '2026-11-03' }, friction: { raison: RAISON_200, phrase } });
    // Plus de coucher : le compteur tourne depuis le coucher prévu (21:30), « Je vais dormir » y met fin.
    expect(screen.getByTestId('sommeil-perdu').textContent).toBe('Ça fait 10 min de sommeil que tu as perdu.');
    expect(screen.getByText('Aucun')).toBeTruthy();
    expect(bouton(/Je vais dormir/)).not.toBeNull();
    expect(bouton(/Reculer le coucher|Changer l'heure/)).toBeNull();
    expect(bouton(/Mode −6 h…/)).toBeNull();
    expect(screen.getByText(/coucher levé à 21:40 \(Mode −6 h\)/)).toBeTruthy();
  });

  it('tableau de bord : la phrase sous le nom du mode se met à jour ; « Je vais dormir » ferme le mode', async () => {
    vi.setSystemTime(new Date(APRES_VERROU));
    const api = creerApiSimulee({ fuseau: 'Europe/Paris', nuit: true });
    const demande = { type: 'sous_plancher' as const, nuit: '2026-11-03' };
    const prix = await api.prixException({ demande });
    await api.enregistrerException({ demande, friction: { raison: RAISON_200, phrase: prix.phraseAttendue } });
    vi.setSystemTime(new Date('2026-11-03T22:18:00Z')); // 23:18 : 1 h 48 après le coucher prévu
    await rendreAvecFocus(
      <>
        <Mode />
        <CeSoir />
      </>,
      api,
    );
    expect(screen.getByText('Mode −6 h')).toBeTruthy();
    expect(screen.getByTestId('sommeil-perdu').textContent).toBe('Ça fait 1 h 48 de sommeil que tu as perdu.');
    await avancer(60_000);
    expect(screen.getByTestId('sommeil-perdu').textContent).toBe('Ça fait 1 h 49 de sommeil que tu as perdu.');
    // La carte du soir : plus de coucher, et le seul geste du tableau de bord.
    expect(screen.getByText('Aucun')).toBeTruthy();
    const enregistrer = vi.spyOn(api, 'enregistrerException');
    fireEvent.click(bouton(/Je vais dormir/)!);
    await vider();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Commencer la nuit' }));
    await avancer(100);
    expect(enregistrer).toHaveBeenCalledWith({ demande: expect.objectContaining({ type: 'avancer_coucher', nuit: '2026-11-03' }) });
    expect(screen.queryByTestId('sommeil-perdu')).toBeNull();
    expect(screen.getByText('Nuit')).toBeTruthy();
  });
});

describe('tableau de bord épuré (spec §1)', () => {
  it('le coucher mène à la page Sommeil ; plus de « Décaler le coucher » ; une carte par domaine', async () => {
    await rendre(SOIREE, <EcranStatut />);
    // En soirée, avec une dette, le tableau de bord propose une fois de rattraper le sommeil : « Plus tard ».
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Plus tard' }));
    await vider();
    expect(screen.getByRole('link', { name: 'Ce soir : ouvrir la page Sommeil' }).getAttribute('href')).toBe('#sommeil');
    expect(bouton(/Décaler le coucher|Changer l'heure/)).toBeNull();
    expect(bouton(/Je vais dormir/)).not.toBeNull();
    const liens = ['Engagements', 'Sommeil', 'Sessions'].map((d) => screen.getByRole('link', { name: `${d} : ouvrir la page` }).getAttribute('href'));
    expect(liens).toEqual(['#engagements', '#sommeil', '#sessions']);
    // Le détail des modes reste à portée, replié.
    expect(screen.queryByText(/Il faut :/)).toBeNull();
    expect(bouton('Parcours de la journée')?.getAttribute('aria-expanded')).toBe('false');
  });

  it('« Je vais dormir » : la fenêtre s’ouvre sur maintenant, « Commencer la nuit » → avancer_coucher', async () => {
    const { enregistrer } = await rendre(SOIREE, <CeSoir />);
    fireEvent.click(bouton(/Je vais dormir/)!);
    await vider();
    const fenetre = screen.getByRole('dialog');
    expect(within(fenetre).getByRole('heading', { name: 'Je vais dormir' })).toBeTruthy();
    // 20:00 à Paris : de maintenant (gauche) au coucher 21:30 (droite).
    const curseur = within(fenetre).getByRole('slider');
    expect(curseur.getAttribute('aria-valuenow')).toBe(curseur.getAttribute('aria-valuemax'));
    expect(within(fenetre).getByText('20:00')).toBeTruthy();
    expect(within(fenetre).getByText('prévu 21:30')).toBeTruthy();
    expect(within(fenetre).getByText('Lever demain inchangé :').textContent).toContain('05:30');
    fireEvent.click(within(fenetre).getByRole('button', { name: 'Commencer la nuit' }));
    await avancer(50);
    expect(enregistrer).toHaveBeenCalledWith({ demande: { type: 'avancer_coucher', nuit: '2026-11-03', a: '2026-11-03T19:00:00Z' } });
    expect(bouton(/Je vais dormir/)).toBeNull();
  });

  it('« Je vais dormir » : heure plus tôt que le coucher → exception `coucher` ; au coucher prévu, rien à envoyer', async () => {
    const { enregistrer } = await rendre(SOIREE, <CeSoir />);
    fireEvent.click(bouton(/Je vais dormir/)!);
    await vider();
    let fenetre = screen.getByRole('dialog');
    fireEvent.keyDown(within(fenetre).getByRole('slider'), { key: 'Home' });
    await vider();
    expect(within(fenetre).getByRole<HTMLButtonElement>('button', { name: 'Je me couche à 21:30' }).disabled).toBe(true);
    fireEvent.click(within(fenetre).getByRole('button', { name: 'Annuler' }));
    await vider();
    expect(enregistrer).not.toHaveBeenCalled();
    fireEvent.click(bouton(/Je vais dormir/)!);
    await vider();
    fenetre = screen.getByRole('dialog');
    // Depuis maintenant (20:00) : 20:15, 20:30, 20:45.
    for (let i = 0; i < 3; i++) fireEvent.keyDown(within(fenetre).getByRole('slider'), { key: 'ArrowRight' });
    await vider();
    fireEvent.click(within(fenetre).getByRole('button', { name: 'Je me couche à 20:45' }));
    await avancer(50);
    expect(enregistrer).toHaveBeenCalledWith({ demande: { type: 'coucher', nuit: '2026-11-03', heure: '20:45' } });
    expect(screen.getByText('20:45')).toBeTruthy(); // carte : coucher à 20:45
  });
});

describe('13/12 — dette du dimanche et engagements du lever', () => {
  it('le dimanche, le tableau de bord compte la semaine qui vient de se clore, comme la page Sommeil', async () => {
    await rendre('2026-11-08T10:00:00Z', <EcranStatut />);
    const resume = screen.getByTestId('resume-dette').textContent ?? '';
    expect(resume).toBe('4 h 47 non rattrapées la semaine passée');
  });

  it('page Sommeil : « Changer le lever » ouvre la liste de ce qui fixe le lever, puis la fenêtre du geste', async () => {
    await rendre(SOIREE);
    await vider();
    // La carte ne porte pas la liste : un bouton, et le nom de l'engagement sous l'heure du lever.
    expect(screen.queryByRole('list', { name: 'Ce qui fixe le lever' })).toBeNull();
    expect(screen.getByText(/· Sport$/)).toBeTruthy();
    const liste = within(await ouvrir('Changer le lever')).getByRole('list', { name: 'Ce qui fixe le lever' });
    expect(liste.textContent).toContain('Sportfixe le lever06:00 · réveil 05:30');
    fireEvent.click(within(liste).getAllByRole('button', { name: 'Décaler' })[0]!);
    await vider();
    expect(within(screen.getByRole('dialog')).getByLabelText('Heure')).toBeTruthy();
  });
});

describe('13/12 — remonter de semaine en semaine', () => {
  it('Sommeil et Régularité : la flèche lit la semaine close d’avant, « Aujourd’hui » revient', async () => {
    const { api } = await rendre(SOIREE);
    const lire = vi.spyOn(api, 'semaineSommeil');
    fireEvent.click(bouton('Semaine précédente (sommeil)')!);
    await vider();
    expect(lire).toHaveBeenLastCalledWith('2026-10-26');
    expect(screen.getAllByText('Semaine du 26 oct. · close').length).toBeGreaterThan(0);
    expect(bouton('Semaine suivante (sommeil)')!.disabled).toBe(false);
    // La régularité a ses propres flèches, et la même semaine n'est pas relue.
    fireEvent.click(bouton('Semaine précédente (régularité)')!);
    await vider();
    expect(lire).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/· semaine du 26 oct\./)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: "Aujourd'hui" })[0]!);
    await vider();
    expect(screen.queryByText('Semaine du 26 oct. · close')).toBeNull();
  });
});

