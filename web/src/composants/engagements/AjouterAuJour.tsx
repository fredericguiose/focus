import type { ReactNode } from 'react';

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { EngagementAuCatalogue, JourDEngagements } from '@/api/contrat';
import type { Geste } from '@/lib/gestesEngagements';
import { formaterDate } from '@/lib/temps';

/** Le bouton « + » d'un jour : les engagements de la configuration qu'il n'a pas encore. */
export function AjouterAuJour({
  jour,
  ajoutables,
  surGeste,
  children,
}: {
  jour: JourDEngagements;
  ajoutables: EngagementAuCatalogue[];
  surGeste: (g: Geste) => void;
  children: ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuLabel className="text-muted-foreground text-xs font-normal first-letter:uppercase">Ajouter {formaterDate(jour.date)}</DropdownMenuLabel>
        {ajoutables.map((modele) => (
          <DropdownMenuItem key={modele.id} onSelect={() => surGeste({ type: 'ajouter', date: jour.date, modele })}>
            <span className="flex-1">{modele.nom}</span>
            {modele.heure ? <span className="text-muted-foreground text-xs tabular-nums">{modele.heure}</span> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
