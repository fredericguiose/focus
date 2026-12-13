import { useEffect, useState } from 'react';

import type { DateLocale, SemaineDeSommeil } from '@/api/contrat';
import { useApiSiPresente } from '@/hooks/useFocus';

/** Une semaine close ne change plus : relue une fois par session, partagée entre les cartes. */
const lues = new Map<DateLocale, SemaineDeSommeil>();

/** Pour les tests : oublie les semaines déjà lues. */
export function oublierSemaines(): void {
  lues.clear();
}

/**
 * La semaine close du lundi `debut` (13/12, flèches des cartes Sommeil et Régularité) ; null tant
 * qu'aucune n'est demandée. `possible` faux : la carte est montrée seule, sans API, donc sans flèches. `donnees` garde la dernière semaine montrée pendant que la suivante se lit.
 */
export function useSemainePassee(debut: DateLocale | null) {
  const api = useApiSiPresente();
  const [etat, setEtat] = useState<{ debut: DateLocale | null; donnees: SemaineDeSommeil | null; erreur: boolean }>({ debut: null, donnees: null, erreur: false });
  useEffect(() => {
    if (debut === null || api === null) return;
    const connue = lues.get(debut);
    if (connue) {
      setEtat({ debut, donnees: connue, erreur: false });
      return;
    }
    let perimee = false;
    api.semaineSommeil(debut).then(
      (s) => {
        lues.set(debut, s);
        if (!perimee) setEtat({ debut, donnees: s, erreur: false });
      },
      () => {
        if (!perimee) setEtat((e) => ({ ...e, debut, erreur: true }));
      },
    );
    return () => {
      perimee = true;
    };
  }, [api, debut]);
  if (debut === null || api === null) return { donnees: null, charge: false, erreur: false, possible: api !== null };
  return {
    possible: true, donnees: etat.donnees, charge: etat.debut !== debut, erreur: etat.debut === debut && etat.erreur };
}
