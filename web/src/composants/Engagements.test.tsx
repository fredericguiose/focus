import { DndContext } from '@dnd-kit/core';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ReponseEngagements } from '@/api/contrat';
import { creerApiSimulee } from '@/api/simule';
import { MoisCompact } from '@/composants/engagements/MoisCompact';
import { EcranEngagements } from '@/ecrans/Engagements';
import { avancer, rendreAvecFocus, vider } from '@/test/rendu';

// Mardi 8 décembre 2026, 15:00 à Paris. Démonstration : Sport les lundis, mercredis, vendredis
// (06:00, obligatoire) et samedis (sans heure, facultatif) ; Travail du lundi au vendredi.
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-08T14:00:00Z'));
});

const api = () => creerApiSimulee({ fuseau: 'Europe/Paris' });
const jour = (nom: string) => within(screen.getByRole('group', { name: nom }));
const RAISON = 'La salle est fermée mercredi pour travaux, la séance ne peut pas avoir lieu.';

describe('page Engagements : calendrier du mois', () => {
  it('montre le mois en cours, les états de chaque jour et le bilan', async () => {
    await rendreAvecFocus(<EcranEngagements />, api());
    expect(screen.getByRole('heading', { name: 'Décembre 2026' })).toBeTruthy();
    // Semaines entières : le lundi 30 novembre ouvre la grille, le dimanche 3 janvier la ferme.
    expect(screen.getAllByRole('group')).toHaveLength(35);
    expect(jour('lundi 7 décembre').getByRole('button', { name: 'Sport à 06:00, fait' })).toBeTruthy();
    expect(jour('vendredi 4 décembre').getByRole('button', { name: 'Sport à 06:00, sauté' })).toBeTruthy();
    expect(jour('mercredi 9 décembre').getByRole('button', { name: 'Sport à 06:00, à venir' })).toBeTruthy();
    expect(jour('mardi 8 décembre').getByRole('button', { name: 'Travail à 06:30, prévu' })).toBeTruthy();
    // Sport : faits les 2 et 7, sauté le 4 ; le samedi facultatif ne compte pas.
    const bilan = within(screen.getByLabelText('Engagements tenus ce mois'));
    expect(bilan.getByText('Sport')).toBeTruthy();
    expect(bilan.getByText('2/3')).toBeTruthy();
  });

  it('les flèches changent de mois ; « Aujourd’hui » ramène au mois en cours', async () => {
    await rendreAvecFocus(<EcranEngagements />, api());
    expect(screen.queryByRole('button', { name: 'Aujourd’hui' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Mois suivant' }));
    await vider();
    expect(screen.getByRole('heading', { name: 'Janvier 2027' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'vendredi 1 janvier' })).toBeTruthy();
    // Mois à venir : rien n'est encore jugé, donc pas de bilan.
    expect(screen.queryByLabelText('Engagements tenus ce mois')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Mois précédent' }));
    fireEvent.click(screen.getByRole('button', { name: 'Mois précédent' }));
    await vider();
    expect(screen.getByRole('heading', { name: 'Novembre 2026' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Aujourd’hui' }));
    await vider();
    expect(screen.getByRole('heading', { name: 'Décembre 2026' })).toBeTruthy();
  });

  it('un clic sur un engagement à venir ouvre sa fiche ; « Retirer » demande la raison puis le barre', async () => {
    await rendreAvecFocus(<EcranEngagements />, api());
    fireEvent.click(jour('mercredi 9 décembre').getByRole('button', { name: 'Sport à 06:00, à venir' }));
    const fiche = within(screen.getByRole('dialog'));
    expect(fiche.getByText('Mercredi 9 décembre · 06:00', { exact: false })).toBeTruthy();
    fireEvent.click(fiche.getByRole('button', { name: 'Retirer' }));
    await avancer(400);
    const fenetre = within(screen.getByRole('dialog', { name: 'Retirer Sport' }));
    expect(fenetre.getByText('Mercredi 9 décembre')).toBeTruthy();
    expect(fenetre.getByRole<HTMLButtonElement>('button', { name: 'Valider' }).disabled).toBe(true);
    fireEvent.change(fenetre.getByLabelText(/Raison/), { target: { value: RAISON } });
    fireEvent.click(fenetre.getByRole('button', { name: 'Valider' }));
    await vider();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(jour('mercredi 9 décembre').getByRole('button', { name: 'Sport, retiré à l’avance' })).toBeTruthy();
  });

  it('un engagement passé se consulte mais ne se modifie pas', async () => {
    await rendreAvecFocus(<EcranEngagements />, api());
    fireEvent.click(jour('vendredi 4 décembre').getByRole('button', { name: 'Sport à 06:00, sauté' }));
    const fiche = within(screen.getByRole('dialog'));
    expect(fiche.getByText('Sauté')).toBeTruthy();
    expect(fiche.queryByRole('button', { name: 'Retirer' })).toBeNull();
    // Jour passé : pas de bouton d'ajout non plus.
    expect(jour('vendredi 4 décembre').queryByRole('button', { name: /Ajouter un engagement/ })).toBeNull();
  });

  it('le « + » d’un jour propose ce qu’il n’a pas encore, puis l’ajoute', async () => {
    await rendreAvecFocus(<EcranEngagements />, api());
    fireEvent.pointerDown(jour('dimanche 13 décembre').getByRole('button', { name: 'Ajouter un engagement dimanche 13 décembre' }), { button: 0, ctrlKey: false, pointerType: 'mouse' });
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Sport06:00', 'Travail06:30', 'Révisions']);
    fireEvent.click(screen.getByRole('menuitem', { name: /Révisions/ }));
    await avancer(400);
    const fenetre = within(screen.getByRole('dialog', { name: 'Ajouter Révisions' }));
    fireEvent.click(fenetre.getByRole('button', { name: 'Valider' }));
    await vider();
    expect(jour('dimanche 13 décembre').getByRole('button', { name: 'Révisions, prévu' })).toBeTruthy();
    // Le mercredi a déjà les trois : plus rien à ajouter, donc plus de « + ».
    expect(jour('mercredi 9 décembre').queryByRole('button', { name: /Ajouter un engagement/ })).toBeNull();
  });
});

describe('page Engagements : mois compact (téléphone)', () => {
  it('montre aujourd’hui en liste ; choisir un jour change la liste', async () => {
    const reponse = await api().engagements();
    render(
      <DndContext>
        <MoisCompact reponse={reponse} fuseau="Europe/Paris" glisse={null} surGeste={() => {}} />
      </DndContext>,
    );
    const liste = within(screen.getByRole('region', { name: 'mardi 8 décembre' }));
    expect(liste.getByText('Travail')).toBeTruthy();
    expect(liste.getByText('Prévu · 06:30')).toBeTruthy();
    expect(liste.getByRole('button', { name: 'Déplacer Travail' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'vendredi 4 décembre' }));
    const passe = within(screen.getByRole('region', { name: 'vendredi 4 décembre' }));
    expect(passe.getByText('Sauté · 06:00')).toBeTruthy();
    // Jour passé : ni poignée, ni ajout.
    expect(passe.queryByRole('button', { name: /Déplacer/ })).toBeNull();
    expect(passe.queryByRole('button', { name: /Ajouter/ })).toBeNull();
  });
});

describe('déplacer un engagement (API simulée)', () => {
  const RAISON_DEPLACEMENT = 'La salle est fermée mercredi pour travaux, je reporte la séance à dimanche.';
  const jourDe = (r: ReponseEngagements, date: string) => r.jours.find((j) => j.date === date)!.engagements;

  it('une seule opération : absent du jour quitté (ni retiré, ni sauté), présent au jour d’arrivée', async () => {
    const simulee = api();
    const corps = { date: '2026-12-09', vers: '2026-12-13', engagement: 'sport', heure: '09:00' };
    const prix = await simulee.prixDeplacement(corps);
    expect(prix.retrait.friction).toBe('raison');
    expect(prix.ajout.admissible).toBe(true);
    await expect(simulee.deplacer(corps)).rejects.toThrow();
    expect(jourDe(await simulee.engagements(), '2026-12-09').map((e) => e.id)).toContain('sport');

    await simulee.deplacer({ ...corps, friction: { raison: RAISON_DEPLACEMENT } });
    const mois = await simulee.engagements();
    expect(jourDe(mois, '2026-12-09').map((e) => e.id)).toEqual(['travail', 'revisions']);
    expect(jourDe(mois, '2026-12-13')).toMatchObject([{ id: 'sport', nom: 'Sport', etat: 'a_faire', deplace_de: '2026-12-09' }]);
  });
});
