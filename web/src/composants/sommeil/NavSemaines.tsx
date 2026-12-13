import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';

import { Button } from '@/components/ui/button';

/**
 * 13/12 (« qu'on puisse voir sur plusieurs semaines ») : remonter d'une semaine, revenir d'une
 * semaine. `recul` 0 : la période que montre le statut.
 */
export function NavSemaines({
  recul,
  surRecul,
  peutReculer,
  charge,
  sujet,
}: {
  recul: number;
  surRecul: (recul: number) => void;
  peutReculer: boolean;
  charge: boolean;
  /** Ce que les flèches font défiler, pour les lecteurs d'écran : « sommeil », « régularité ». */
  sujet: string;
}) {
  return (
    <span className="flex items-center gap-1">
      {charge ? <Loader2 className="text-muted-foreground size-3.5 animate-spin" aria-label="Lecture de la semaine" /> : null}
      {recul > 0 ? (
        <Button type="button" variant="ghost" size="sm" className="text-muted-foreground h-7 px-2 text-xs" onClick={() => surRecul(0)}>
          Aujourd'hui
        </Button>
      ) : null}
      <Button type="button" variant="outline" size="icon" className="size-7" aria-label={`Semaine précédente (${sujet})`} disabled={!peutReculer} onClick={() => surRecul(recul + 1)}>
        <ChevronLeft className="size-4" />
      </Button>
      <Button type="button" variant="outline" size="icon" className="size-7" aria-label={`Semaine suivante (${sujet})`} disabled={recul === 0} onClick={() => surRecul(recul - 1)}>
        <ChevronRight className="size-4" />
      </Button>
    </span>
  );
}
