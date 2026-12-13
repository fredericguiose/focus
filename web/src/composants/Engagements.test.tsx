import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { DateLocale, ReponseEngagements } from '@/api/contrat';
import { creerApiSimulee } from '@/api/simule';
import type { EngagementGlisse } from '@/composants/engagements/CalendrierMois';
import { MoisCompact } from '@/composants/engagements/MoisCompact';
import type { Geste } from '@/lib/gestesEngagements';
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
    // L'intitulé dit ce que le compte mesure, et sur quelle période.
    expect(screen.getByText('Tenus en décembre')).toBeTruthy();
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
    // Sans Sport à 06:00, la nuit du mardi au mercredi finit plus tard : c'est elle qui s'affiche.
    const nuit = within(fenetre.getByRole('region', { name: 'Prix du changement' }));
    expect(nuit.getByText('Nuit du mardi 8 au mercredi 9')).toBeTruthy();
    expect(nuit.getAllByText(/plus tard$/)).toHaveLength(2);
    expect(nuit.getByText('inchangé')).toBeTruthy();
    expect(fenetre.getByRole<HTMLButtonElement>('button', { name: 'Retirer' }).disabled).toBe(true);
    fireEvent.change(fenetre.getByLabelText(/Raison/), { target: { value: RAISON } });
    fireEvent.click(fenetre.getByRole('button', { name: 'Retirer' }));
    await vider();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(jour('mercredi 9 décembre').getByRole('button', { name: 'Sport, retiré à l’avance' })).toBeTruthy();
  });

  it('changer l’heure d’un engagement obligatoire : une raison, même vers plus tôt ; la même heure ne valide rien', async () => {
    await rendreAvecFocus(<EcranEngagements />, api());
    fireEvent.click(jour('mercredi 9 décembre').getByRole('button', { name: 'Sport à 06:00, à venir' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Changer l’heure' }));
    await avancer(400);
    const fenetre = within(screen.getByRole('dialog', { name: 'Changer l’heure de Sport' }));
    const changer = () => fenetre.getByRole<HTMLButtonElement>('button', { name: 'Changer l’heure' });
    expect(fenetre.getByText('Obligatoire : une raison est demandée.')).toBeTruthy();
    // L'heure actuelle est proposée : tant qu'elle n'a pas changé, il n'y a rien à valider.
    expect(fenetre.getByText('Choisissez une autre heure.')).toBeTruthy();
    expect(changer().disabled).toBe(true);
    fireEvent.change(fenetre.getByLabelText('Heure'), { target: { value: '05:30' } });
    await avancer(400);
    expect(fenetre.getAllByText(/plus tôt$/)).toHaveLength(2);
    expect(changer().disabled).toBe(true);
    fireEvent.change(fenetre.getByLabelText(/Raison/), { target: { value: RAISON } });
    fireEvent.click(changer());
    await vider();
    expect(jour('mercredi 9 décembre').getByRole('button', { name: 'Sport à 05:30, à venir' })).toBeTruthy();
  });

  it('un engagement passé se consulte mais ne se modifie pas', async () => {
    await rendreAvecFocus(<EcranEngagements />, api());
    fireEvent.click(jour('vendredi 4 décembre').getByRole('button', { name: 'Sport à 06:00, sauté' }));
    const fiche = within(screen.getByRole('dialog'));
    expect(fiche.getByText('Sauté')).toBeTruthy();
    expect(fiche.queryByRole('button', { name: 'Retirer' })).toBeNull();
    // Un engagement que rien ne mesure : ni fait ni sauté.
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    fireEvent.click(jour('lundi 7 décembre').getByRole('button', { name: 'Travail à 06:30, non mesuré' }));
    expect(within(screen.getByRole('dialog')).getByText('Non mesuré')).toBeTruthy();
    // Jour passé : pas de bouton d'ajout non plus.
    expect(jour('vendredi 4 décembre').queryByRole('button', { name: /Ajouter un engagement/ })).toBeNull();
  });

  it('le « + » d’un jour propose ce qu’il n’a pas encore, puis l’ajoute', async () => {
    await rendreAvecFocus(<EcranEngagements />, api());
    fireEvent.pointerDown(jour('dimanche 13 décembre').getByRole('button', { name: 'Ajouter un engagement dimanche 13 décembre' }), { button: 0, ctrlKey: false, pointerType: 'mouse' });
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent?.trim())).toEqual(['Sport06:00', 'Travail06:30', 'Révisions', 'Nouvel engagement…']);
    fireEvent.click(screen.getByRole('menuitem', { name: /Révisions/ }));
    await avancer(400);
    const fenetre = within(screen.getByRole('dialog', { name: 'Ajouter Révisions' }));
    // Sans heure, il ne fixe pas le réveil : une ligne le dit, pas de tableau.
    expect(fenetre.getByText('Aucun effet sur le coucher ni le lever.')).toBeTruthy();
    fireEvent.click(fenetre.getByRole('button', { name: 'Ajouter' }));
    await vider();
    expect(jour('dimanche 13 décembre').getByRole('button', { name: 'Révisions, prévu' })).toBeTruthy();
  });

  it('nouvel engagement : le nom suffit ; le jour qui a déjà tout ouvre la création sans menu', async () => {
    await rendreAvecFocus(<EcranEngagements />, api());
    // Le mercredi a déjà les trois engagements de la configuration : le « + » va droit à la création.
    fireEvent.click(jour('mercredi 9 décembre').getByRole('button', { name: 'Ajouter un engagement mercredi 9 décembre' }));
    expect(screen.queryByRole('menuitem')).toBeNull();
    const fenetre = within(screen.getByRole('dialog', { name: 'Nouvel engagement' }));
    expect(fenetre.getByLabelText<HTMLInputElement>('Jour').value).toBe('2026-12-09');
    const ajouter = () => fenetre.getByRole<HTMLButtonElement>('button', { name: 'Ajouter' });
    // Rien n'est saisi : la fenêtre dit ce qui manque.
    expect(fenetre.getByText('Donnez-lui un nom.')).toBeTruthy();
    expect(ajouter().disabled).toBe(true);
    fireEvent.change(fenetre.getByLabelText('Nom'), { target: { value: 'Dentiste' } });
    // Sans heure : pas de préparation à régler, et l'engagement est déjà recevable.
    expect(fenetre.queryByRole('radio', { name: '45 minutes' })).toBeNull();
    await avancer(400);
    expect(ajouter().disabled).toBe(false);
    fireEvent.change(fenetre.getByLabelText('Heure'), { target: { value: '15:00' } });
    fireEvent.click(fenetre.getByRole('radio', { name: '45 minutes' }));
    expect(fenetre.getByText('Réveil à 14:15')).toBeTruthy();
    fireEvent.click(fenetre.getByRole('radio', { name: 'Aucune préparation' }));
    expect(fenetre.getByText('Réveil à 15:00')).toBeTruthy();
    await avancer(400);
    // L'après-midi : ni le coucher ni le lever ne bougent.
    expect(fenetre.getByText('Aucun effet sur le coucher ni le lever.')).toBeTruthy();
    fireEvent.click(ajouter());
    await vider();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(jour('mercredi 9 décembre').getByRole('button', { name: 'Dentiste à 15:00, prévu' })).toBeTruthy();
  });

  it('le bouton « Engagement » crée sans passer par un jour : aujourd’hui par défaut, le jour se change dans la fenêtre', async () => {
    await rendreAvecFocus(<EcranEngagements />, api());
    fireEvent.click(screen.getByRole('button', { name: 'Engagement' }));
    const fenetre = within(screen.getByRole('dialog', { name: 'Nouvel engagement' }));
    expect(fenetre.getByLabelText<HTMLInputElement>('Jour').value).toBe('2026-12-08');
    fireEvent.change(fenetre.getByLabelText('Nom'), { target: { value: 'Appeler mamie' } });
    fireEvent.change(fenetre.getByLabelText('Jour'), { target: { value: '2026-12-13' } });
    await avancer(400);
    fireEvent.click(fenetre.getByRole('button', { name: 'Ajouter' }));
    await vider();
    expect(jour('dimanche 13 décembre').getByRole('button', { name: 'Appeler mamie, prévu' })).toBeTruthy();
  });

  it('engagement répété et suivi : dû chaque semaine ses jours, « à faire » tant que la tâche n’est pas cochée ; il s’arrête depuis sa fiche', async () => {
    await rendreAvecFocus(<EcranEngagements />, api());
    fireEvent.click(screen.getByRole('button', { name: 'Engagement' }));
    const fenetre = within(screen.getByRole('dialog', { name: 'Nouvel engagement' }));
    fireEvent.change(fenetre.getByLabelText('Nom'), { target: { value: 'Lecture' } });
    expect(fenetre.getByText('Ce jour-là seulement')).toBeTruthy();
    fireEvent.click(fenetre.getByRole('button', { name: 'mardi' }));
    fireEvent.click(fenetre.getByRole('button', { name: 'jeudi' }));
    expect(fenetre.getByText('Chaque mardi et jeudi')).toBeTruthy();
    expect(fenetre.getByLabelText('À partir du')).toBeTruthy();
    // Suivi par une tâche Todoist : l'étiquette est exigée.
    fireEvent.click(fenetre.getByRole('radio', { name: 'Tâche Todoist' }));
    expect(fenetre.getByText('Indiquez l’étiquette Todoist de la tâche à cocher.')).toBeTruthy();
    fireEvent.change(fenetre.getByLabelText('Étiquette Todoist'), { target: { value: 'lecture' } });
    await avancer(400);
    fireEvent.click(fenetre.getByRole('button', { name: 'Ajouter' }));
    await vider();
    // Mardi 8 (aujourd'hui), jeudi 10, mardi 15… mais pas le mercredi.
    expect(jour('mardi 8 décembre').getByRole('button', { name: 'Lecture, à faire aujourd’hui' })).toBeTruthy();
    expect(jour('jeudi 10 décembre').getByRole('button', { name: 'Lecture, à venir' })).toBeTruthy();
    expect(jour('mercredi 9 décembre').queryByRole('button', { name: /Lecture/ })).toBeNull();
    expect(jour('mardi 29 décembre').getByRole('button', { name: 'Lecture, à venir' })).toBeTruthy();

    // Sa fiche dit quand il revient et ce qui le prouve ; il s'arrête à partir d'un jour, avec une raison.
    fireEvent.click(jour('jeudi 17 décembre').getByRole('button', { name: 'Lecture, à venir' }));
    const fiche = within(screen.getByRole('dialog'));
    expect(fiche.getByText('Chaque mardi et jeudi')).toBeTruthy();
    expect(fiche.getByText('Fait quand une tâche Todoist « lecture » est cochée')).toBeTruthy();
    expect(fiche.getByRole('button', { name: 'Retirer ce jour-là' })).toBeTruthy();
    fireEvent.click(fiche.getByRole('button', { name: 'Arrêter à partir de ce jour' }));
    await avancer(400);
    const arret = within(screen.getByRole('dialog', { name: 'Arrêter Lecture' }));
    expect(arret.getByText('À partir du jeudi 17 décembre. Les jours d’avant gardent leur histoire.')).toBeTruthy();
    fireEvent.change(arret.getByLabelText(/Raison/), { target: { value: RAISON } });
    fireEvent.click(arret.getByRole('button', { name: 'Arrêter' }));
    await vider();
    expect(jour('mardi 15 décembre').getByRole('button', { name: 'Lecture, à venir' })).toBeTruthy();
    expect(jour('jeudi 17 décembre').queryByRole('button', { name: /Lecture/ })).toBeNull();
    expect(jour('mardi 29 décembre').queryByRole('button', { name: /Lecture/ })).toBeNull();
  });

  it('changer l’heure d’un engagement répété pour ce jour et les suivants : les jours d’avant gardent la leur', async () => {
    await rendreAvecFocus(<EcranEngagements />, api());
    fireEvent.click(screen.getByRole('button', { name: 'Engagement' }));
    const creation = within(screen.getByRole('dialog', { name: 'Nouvel engagement' }));
    fireEvent.change(creation.getByLabelText('Nom'), { target: { value: 'Natation' } });
    fireEvent.change(creation.getByLabelText('Heure'), { target: { value: '18:00' } });
    fireEvent.click(creation.getByRole('button', { name: 'mardi' }));
    fireEvent.click(creation.getByRole('button', { name: 'jeudi' }));
    await avancer(400);
    fireEvent.click(creation.getByRole('button', { name: 'Ajouter' }));
    await vider();

    fireEvent.click(jour('jeudi 17 décembre').getByRole('button', { name: 'Natation à 18:00, prévu' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Changer l’heure ce jour-là' }));
    await avancer(400);
    const fenetre = within(screen.getByRole('dialog', { name: 'Changer l’heure de Natation' }));
    fireEvent.click(fenetre.getByRole('radio', { name: 'Ce jour et les suivants' }));
    fireEvent.change(fenetre.getByLabelText('Heure'), { target: { value: '19:30' } });
    await avancer(400);
    fireEvent.change(fenetre.getByLabelText(/Raison/), { target: { value: RAISON } });
    fireEvent.click(fenetre.getByRole('button', { name: 'Changer l’heure' }));
    await vider();
    expect(jour('mardi 15 décembre').getByRole('button', { name: 'Natation à 18:00, prévu' })).toBeTruthy();
    expect(jour('jeudi 17 décembre').getByRole('button', { name: 'Natation à 19:30, prévu' })).toBeTruthy();
    expect(jour('mardi 29 décembre').getByRole('button', { name: 'Natation à 19:30, prévu' })).toBeTruthy();
  });

  it('un engagement de la configuration ne s’arrête pas depuis la page ; sa fiche dit ses jours', async () => {
    await rendreAvecFocus(<EcranEngagements />, api());
    fireEvent.click(jour('mercredi 9 décembre').getByRole('button', { name: 'Sport à 06:00, à venir' }));
    const fiche = within(screen.getByRole('dialog'));
    expect(fiche.getByText('Chaque lundi, mercredi, vendredi et samedi')).toBeTruthy();
    expect(fiche.getByText('Fait quand une séance Hevy est enregistrée')).toBeTruthy();
    expect(fiche.getByRole('button', { name: 'Retirer' })).toBeTruthy();
    expect(fiche.queryByRole('button', { name: /Arrêter/ })).toBeNull();
  });

  it('nouvel engagement sous un nom déjà prévu ce jour-là : refusé', async () => {
    await rendreAvecFocus(<EcranEngagements />, api());
    fireEvent.click(jour('mercredi 9 décembre').getByRole('button', { name: 'Ajouter un engagement mercredi 9 décembre' }));
    const fenetre = within(screen.getByRole('dialog', { name: 'Nouvel engagement' }));
    fireEvent.change(fenetre.getByLabelText('Nom'), { target: { value: 'Travail' } });
    fireEvent.change(fenetre.getByLabelText('Heure'), { target: { value: '15:00' } });
    await avancer(400);
    expect(fenetre.getByText('Refusé')).toBeTruthy();
    expect(fenetre.getByText(/« Travail » est déjà prévu le 9 déc\./)).toBeTruthy();
    expect(fenetre.getByRole<HTMLButtonElement>('button', { name: 'Ajouter' }).disabled).toBe(true);
  });
});

/** Le mois compact avec l'état que l'écran tient pour lui : jour choisi, engagement à déplacer. */
function Compact({ reponse, surGeste }: { reponse: ReponseEngagements; surGeste: (g: Geste) => void }) {
  const [choisi, setChoisi] = useState<DateLocale | null>(null);
  const [aDeplacer, setADeplacer] = useState<EngagementGlisse | null>(null);
  return <MoisCompact reponse={reponse} fuseau="Europe/Paris" choisi={choisi} surChoix={setChoisi} aDeplacer={aDeplacer} surDeplacement={setADeplacer} surGeste={surGeste} surIcone={() => {}} />;
}

describe('page Engagements : mois compact (téléphone)', () => {
  it('montre aujourd’hui en liste ; choisir un jour change la liste', async () => {
    render(<Compact reponse={await api().engagements()} surGeste={() => {}} />);
    const liste = within(screen.getByRole('region', { name: 'mardi 8 décembre' }));
    expect(liste.getByText('Travail')).toBeTruthy();
    expect(liste.getByText('Prévu · 06:30')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'vendredi 4 décembre' }));
    const passe = within(screen.getByRole('region', { name: 'vendredi 4 décembre' }));
    expect(passe.getByText('Sauté · 06:00')).toBeTruthy();
    // Jour passé : pas d'ajout, et la fiche n'offre aucune action.
    expect(passe.queryByRole('button', { name: /Ajouter/ })).toBeNull();
    fireEvent.click(passe.getByRole('button', { name: /Sport/ }));
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: 'Déplacer' })).toBeNull();
  });

  it('déplacer : « Déplacer » dans la fiche, puis le nouveau jour dans le calendrier', async () => {
    const surGeste = vi.fn();
    render(<Compact reponse={await api().engagements()} surGeste={surGeste} />);
    fireEvent.click(screen.getByRole('button', { name: 'mercredi 9 décembre' }));
    fireEvent.click(within(screen.getByRole('region', { name: 'mercredi 9 décembre' })).getByRole('button', { name: /Sport/ }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Déplacer' }));

    // La liste laisse la place à la consigne ; seuls les jours qui peuvent recevoir Sport répondent.
    expect(within(screen.getByRole('region', { name: 'Déplacer Sport' })).getByText(/Touchez son nouveau jour/)).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'mercredi 9 décembre' })).toBeNull();
    const inactif = (nom: string) => screen.getByRole<HTMLButtonElement>('button', { name: nom }).disabled;
    expect(inactif('vendredi 4 décembre')).toBe(true); // passé
    expect(inactif('mercredi 9 décembre')).toBe(true); // son jour actuel
    expect(inactif('vendredi 11 décembre')).toBe(true); // a déjà Sport
    fireEvent.click(screen.getByRole('button', { name: 'Déplacer Sport au dimanche 13 décembre' }));
    expect(surGeste).toHaveBeenCalledWith({ type: 'deplacer', de: '2026-12-09', vers: '2026-12-13', engagement: expect.objectContaining({ id: 'sport' }) });

    // Tant que rien n'est validé, le choix reste ouvert ; « Annuler » rend la liste.
    expect(screen.getByRole('region', { name: 'Déplacer Sport' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByRole('region', { name: 'Déplacer Sport' })).toBeNull();
    expect(screen.getByRole('region', { name: 'mercredi 9 décembre' })).toBeTruthy();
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
