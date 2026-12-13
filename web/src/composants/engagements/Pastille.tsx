import type { ComponentProps } from 'react';

import { cn } from '@/lib/utils';
import { ETATS, type EtatAffiche } from './etats';

/** Un engagement dans une case du calendrier : état (icône et couleur), nom, heure. */
export function Pastille({
  nom,
  heure,
  etat,
  className,
  ...props
}: { nom: string; heure: string | null; etat: EtatAffiche } & ComponentProps<'button'>) {
  const { icone: Icone, pastille, libelle, barre } = ETATS[etat];
  return (
    <button
      type="button"
      className={cn(
        'focus-visible:ring-ring/60 @container flex h-6 w-full min-w-0 items-center gap-1 rounded-md px-1.5 text-left text-xs font-medium outline-none transition-[opacity,box-shadow,filter] select-none hover:brightness-95 focus-visible:ring-2 dark:hover:brightness-125',
        pastille,
        className,
      )}
      aria-label={`${nom}${heure ? ` à ${heure}` : ''}, ${libelle.toLowerCase()}`}
      {...props}
    >
      <Icone className="size-3 shrink-0" strokeWidth={2.5} aria-hidden />
      <span className={cn('min-w-0 flex-1 truncate', barre && 'decoration-muted-foreground/60 line-through')}>{nom}</span>
      {/* Pastille étroite (petite fenêtre, tablette) : le nom d’abord, l’heure reste dans la fiche. */}
      {heure ? <span className="hidden shrink-0 font-normal tabular-nums opacity-75 @[6.5rem]:inline">{heure}</span> : null}
    </button>
  );
}
