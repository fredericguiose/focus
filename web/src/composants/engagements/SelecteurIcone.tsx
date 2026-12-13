import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { SUGGESTIONS, useIcones } from '@/lib/icones';
import { cn } from '@/lib/utils';

/** Au-delà, la recherche demande d'être précisée : inutile de dessiner des centaines d'icônes. */
const RESULTATS_MAX = 84;

/**
 * Choix de l'icône d'un engagement parmi celles de Lucide : des propositions d'abord, puis la
 * recherche par nom (les noms de la bibliothèque sont en anglais).
 */
export function SelecteurIcone({ valeur, surChoix }: { valeur: string | null; surChoix: (icone: string | null) => void }) {
  const icones = useIcones(true);
  const [recherche, setRecherche] = useState('');
  const mots = recherche.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const noms = !icones ? [] : mots.length === 0 ? SUGGESTIONS.filter((n) => icones.has(n)) : [...icones.keys()].filter((n) => mots.every((m) => n.includes(m)));
  return (
    <div className="grid gap-2">
      <Input
        value={recherche}
        onChange={(e) => setRecherche(e.target.value)}
        placeholder="Chercher en anglais : book, bike, music…"
        aria-label="Chercher une icône"
        autoComplete="off"
        className="h-8 text-sm"
      />
      {icones ? (
        <div role="listbox" aria-label="Icônes" className="grid max-h-44 grid-cols-7 gap-1 overflow-y-auto p-0.5">
          {noms.slice(0, RESULTATS_MAX).map((nom) => {
            const Icone = icones.get(nom)!;
            return (
              <button
                key={nom}
                type="button"
                role="option"
                aria-selected={nom === valeur}
                aria-label={nom}
                title={nom}
                onClick={() => surChoix(nom)}
                className={cn(
                  'focus-visible:ring-ring/60 hover:bg-accent flex aspect-square items-center justify-center rounded-md outline-none transition-colors focus-visible:ring-2',
                  nom === valeur && 'bg-primary text-primary-foreground hover:bg-primary',
                )}
              >
                <Icone className="size-4" aria-hidden />
              </button>
            );
          })}
        </div>
      ) : (
        <Skeleton className="h-24" />
      )}
      {icones && noms.length === 0 ? <p className="text-muted-foreground text-xs">Aucune icône ne porte ce nom.</p> : null}
      {noms.length > RESULTATS_MAX ? <p className="text-muted-foreground text-xs">{noms.length} icônes : précisez la recherche pour voir les suivantes.</p> : null}
      {valeur ? (
        <Button type="button" variant="ghost" size="sm" className="justify-self-start" onClick={() => surChoix(null)}>
          Retirer l’icône
        </Button>
      ) : null}
    </div>
  );
}
