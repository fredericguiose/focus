import { useEffect, useState } from 'react';

/**
 * Largeur du contenu d'un élément, suivie en direct ; null tant qu'il n'est pas mesuré. Sert à
 * choisir une mise en page selon la place réelle (barre latérale ouverte ou non), pas selon la
 * largeur de la fenêtre.
 */
export function useLargeur<E extends HTMLElement>(): [(element: E | null) => void, number | null] {
  const [element, setElement] = useState<E | null>(null);
  const [largeur, setLargeur] = useState<number | null>(null);
  useEffect(() => {
    if (!element) return;
    const observateur = new ResizeObserver(([entree]) => {
      if (entree) setLargeur(entree.contentRect.width);
    });
    observateur.observe(element);
    return () => observateur.disconnect();
  }, [element]);
  return [setElement, largeur];
}
