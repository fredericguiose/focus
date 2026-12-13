import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { PrixException } from '@/api/contrat';
import { ApercuPrix } from '@/composants/ApercuPrix';

const FUSEAU = 'America/Cayenne';
// Nuit du samedi 19 au dimanche 20 décembre 2026 à Cayenne (UTC−3) : coucher 23:00, lever 07:00.
const INCHANGE: PrixException = {
  admissible: true,
  friction: 'aucune',
  resserre: true,
  coucherAvant: '2026-12-20T02:00:00Z',
  coucherApres: '2026-12-20T02:00:00Z',
  leverAvant: '2026-12-20T10:00:00Z',
  leverApres: '2026-12-20T10:00:00Z',
  detteAvantMin: 0,
  detteApresMin: 0,
};
const AVANCEE: PrixException = { ...INCHANGE, coucherApres: '2026-12-20T00:30:00Z', leverApres: '2026-12-20T08:30:00Z' };
// Nuit du dimanche 13 au lundi 14 : lever repoussé d'une heure, coucher aussi (desserrage, raison à fournir).
const RECULEE: PrixException = {
  ...INCHANGE,
  admissible: false,
  friction: 'raison',
  frictionManquante: true,
  resserre: false,
  coucherAvant: '2026-12-14T00:30:00Z',
  coucherApres: '2026-12-14T01:30:00Z',
  leverAvant: '2026-12-14T08:30:00Z',
  leverApres: '2026-12-14T09:30:00Z',
};

const apercu = () => within(screen.getByRole('region', { name: 'Prix du changement' }));
const ligne = (terme: string) => screen.getByText(terme).parentElement?.textContent;

describe('ApercuPrix', () => {
  it('nuit inchangée : une ligne, pas de tableau', () => {
    render(<ApercuPrix prix={INCHANGE} calcul={false} fuseau={FUSEAU} />);
    expect(apercu().getByText('Aucun effet sur le coucher ni le lever.')).toBeTruthy();
    expect(apercu().queryByText('Coucher')).toBeNull();
  });

  it('nuit avancée : la nuit datée, avant et après, l’écart en toutes lettres', () => {
    render(<ApercuPrix prix={AVANCEE} calcul={false} fuseau={FUSEAU} />);
    expect(apercu().getByText('Nuit du samedi 19 au dimanche 20')).toBeTruthy();
    expect(ligne('Coucher')).toBe('Coucher23:0021:301 h 30 plus tôt');
    expect(ligne('Lever')).toBe('Lever07:0005:301 h 30 plus tôt');
    expect(ligne('Sommeil')).toBe('Sommeil8 hinchangé');
  });

  it('déplacement : une nuit par jour touché, dans l’ordre du geste ; la raison manquante n’est pas un refus', () => {
    render(<ApercuPrix prix={[RECULEE, AVANCEE]} calcul={false} fuseau={FUSEAU} />);
    expect(apercu().getAllByRole('heading').map((h) => h.textContent)).toEqual(['Nuit du dimanche 13 au lundi 14', 'Nuit du samedi 19 au dimanche 20']);
    expect(apercu().getAllByText('1 h plus tard')).toHaveLength(2);
    expect(apercu().queryByText('Refusé')).toBeNull();
  });

  it('déplacement dont un seul jour bouge : seule cette nuit s’affiche', () => {
    render(<ApercuPrix prix={[INCHANGE, RECULEE]} calcul={false} fuseau={FUSEAU} />);
    expect(apercu().getAllByRole('heading')).toHaveLength(1);
    expect(apercu().queryByText('Aucun effet sur le coucher ni le lever.')).toBeNull();
  });

  it('sommeil réduit et refus : l’écart « de moins » et le motif', () => {
    const refuse: PrixException = { ...AVANCEE, admissible: false, coucherApres: '2026-12-20T02:00:00Z', motifRefus: 'sommeil prévu 6 h 30, sous le minimum de 7 h' };
    render(<ApercuPrix prix={refuse} calcul={false} fuseau={FUSEAU} />);
    expect(ligne('Sommeil')).toBe('Sommeil8 h6 h 301 h 30 de moins');
    expect(apercu().getByText('Refusé')).toBeTruthy();
    expect(apercu().getByText(/sommeil prévu 6 h 30, sous le minimum de 7 h\.$/)).toBeTruthy();
  });

  it('refus sans que la nuit bouge : le motif seul', () => {
    render(<ApercuPrix prix={{ ...INCHANGE, admissible: false, motifRefus: 'la nuit du 19 déc. est passée' }} calcul={false} fuseau={FUSEAU} />);
    expect(apercu().getByText('Refusé')).toBeTruthy();
    expect(apercu().queryByText('Aucun effet sur le coucher ni le lever.')).toBeNull();
    expect(apercu().queryByText('Coucher')).toBeNull();
  });

  it('pendant le recalcul : rien encore, ou l’ancien prix signalé comme en cours de mise à jour', () => {
    const { rerender } = render(<ApercuPrix prix={null} calcul fuseau={FUSEAU} />);
    expect(apercu().queryByText(/Aucun effet|Coucher/)).toBeNull();
    rerender(<ApercuPrix prix={AVANCEE} calcul fuseau={FUSEAU} />);
    expect(screen.getByRole('region', { name: 'Prix du changement' }).getAttribute('aria-busy')).toBe('true');
    rerender(<ApercuPrix prix={null} calcul={false} fuseau={FUSEAU} />);
    expect(apercu().getByText('L’effet sur la nuit s’affiche dès que la saisie est complète.')).toBeTruthy();
  });
});
