import { Clock, Trash2 } from 'lucide-react';
import { type ReactNode, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { EngagementAuCalendrier, JourDEngagements } from '@/api/contrat';
import type { Geste } from '@/lib/gestesEngagements';
import { formaterDate, formaterHeure } from '@/lib/temps';
import { cn } from '@/lib/utils';
import { ETATS, type EtatAffiche } from './etats';

/**
 * Ce qui s'ouvre au clic sur un engagement : son état en toutes lettres et, tant qu'il reste à
 * faire, ses deux actions. Le déplacement, lui, se fait en le glissant (`conseil` le rappelle).
 */
export function FicheEngagement({
  jour,
  engagement,
  etat,
  fuseau,
  modifiable,
  conseil,
  surGeste,
  children,
}: {
  jour: JourDEngagements;
  engagement: EngagementAuCalendrier;
  etat: EtatAffiche;
  fuseau: string;
  modifiable: boolean;
  conseil: string;
  surGeste: (g: Geste) => void;
  children: ReactNode;
}) {
  const [ouverte, setOuverte] = useState(false);
  const { libelle, pastille } = ETATS[etat];
  const lancer = (g: Geste) => {
    setOuverte(false);
    surGeste(g);
  };
  return (
    <Popover open={ouverte} onOpenChange={setOuverte}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" className="grid w-64 gap-3 p-3">
        <div className="grid gap-1">
          <div className="flex items-start justify-between gap-2">
            <span className="min-w-0 font-semibold break-words">{engagement.nom}</span>
            <Badge variant="outline" className={cn('shrink-0 border-transparent', pastille)}>
              {libelle}
            </Badge>
          </div>
          <span className="text-muted-foreground text-sm first-letter:uppercase">
            {formaterDate(jour.date)}
            {engagement.heure ? ` · ${formaterHeure(engagement.heure, fuseau)}` : ''}
            {engagement.obligatoire ? '' : ' · facultatif'}
          </span>
          {engagement.deplace_de ? <span className="text-muted-foreground text-sm">Déplacé depuis {formaterDate(engagement.deplace_de)}</span> : null}
        </div>
        {modifiable ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" size="sm" onClick={() => lancer({ type: 'changer_heure', date: jour.date, engagement })}>
                <Clock /> Heure
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="text-destructive hover:text-destructive hover:bg-destructive/10"
                onClick={() => lancer({ type: 'retirer', date: jour.date, engagement })}
              >
                <Trash2 /> Retirer
              </Button>
            </div>
            <p className="text-muted-foreground text-xs">{conseil}</p>
          </>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
