import { Plus } from 'lucide-react';
import { Slot } from 'radix-ui';
import type { ReactNode } from 'react';

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { EngagementAuCatalogue, JourDEngagements } from '@/api/contrat';
import type { Geste } from '@/lib/gestesEngagements';
import { formaterDate } from '@/lib/temps';

/**
 * Le bouton « + » d'un jour : les engagements de la configuration qu'il n'a pas encore, puis
 * « Nouvel engagement » (un nom et une heure, ce jour-là seulement). Quand la configuration n'a
 * plus rien à proposer, le bouton ouvre directement la création : pas de menu à une seule ligne.
 */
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
  const creer = () => surGeste({ type: 'creer', date: jour.date });
  if (ajoutables.length === 0) return <Slot.Root onClick={creer}>{children}</Slot.Root>;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        <DropdownMenuLabel className="text-muted-foreground text-xs font-normal first-letter:uppercase">Ajouter {formaterDate(jour.date)}</DropdownMenuLabel>
        {ajoutables.map((modele) => (
          <DropdownMenuItem key={modele.id} onSelect={() => surGeste({ type: 'ajouter', date: jour.date, modele })}>
            <span className="flex-1">{modele.nom}</span>
            {modele.heure ? <span className="text-muted-foreground text-xs tabular-nums">{modele.heure}</span> : null}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={creer}>
          <Plus /> Nouvel engagement…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
