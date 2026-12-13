import { CalendarArrowRight, Clock, type LucideIcon, Trash2 } from 'lucide-react';
import { type ReactNode, useState } from 'react';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { EngagementAuCalendrier, JourDEngagements } from '@/api/contrat';
import type { Geste } from '@/lib/gestesEngagements';
import { formaterDate, formaterHeure } from '@/lib/temps';
import { cn } from '@/lib/utils';
import { ETATS, type EtatAffiche } from './etats';

function Action({ icone: Icone, danger = false, onClick, children }: { icone: LucideIcon; danger?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'focus-visible:ring-ring/60 flex h-9 w-full items-center gap-2.5 rounded-md px-2 text-left text-sm outline-none transition-colors focus-visible:ring-2',
        danger ? 'text-destructive hover:bg-destructive/10' : 'hover:bg-accent',
      )}
    >
      <Icone className={cn('size-4 shrink-0', !danger && 'text-muted-foreground')} aria-hidden />
      {children}
    </button>
  );
}

/**
 * Ce qui s'ouvre au clic sur un engagement : son état en toutes lettres et, tant qu'il reste à
 * faire, ses actions. Le déplacement dépend de la mise en page : en calendrier on glisse
 * l'engagement (`conseil` le rappelle) ; en mois compact, `surDeplacer` fait choisir le jour.
 */
export function FicheEngagement({
  jour,
  engagement,
  etat,
  fuseau,
  modifiable,
  conseil,
  surGeste,
  surDeplacer,
  children,
}: {
  jour: JourDEngagements;
  engagement: EngagementAuCalendrier;
  etat: EtatAffiche;
  fuseau: string;
  modifiable: boolean;
  conseil?: string;
  surGeste: (g: Geste) => void;
  surDeplacer?: () => void;
  children: ReactNode;
}) {
  const [ouverte, setOuverte] = useState(false);
  const { libelle, texte, icone: Icone } = ETATS[etat];
  const puisFermer = (action: () => void) => () => {
    setOuverte(false);
    action();
  };
  return (
    <Popover open={ouverte} onOpenChange={setOuverte}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-0">
        {/* Une information par ligne : rien ne partage sa ligne avec le nom, donc rien ne déborde. */}
        <div className="grid gap-1 p-3">
          <span className="leading-tight font-semibold break-words">{engagement.nom}</span>
          <span className={cn('flex items-center gap-1.5 text-sm font-medium', texte)}>
            <Icone className="size-3.5 shrink-0" strokeWidth={2.5} aria-hidden />
            {libelle}
          </span>
          <span className="text-muted-foreground text-sm first-letter:uppercase">
            {formaterDate(jour.date)}
            {engagement.heure ? ` · ${formaterHeure(engagement.heure, fuseau)}` : ''}
            {engagement.obligatoire ? '' : ' · facultatif'}
          </span>
          {engagement.deplace_de ? <span className="text-muted-foreground text-sm">Déplacé depuis {formaterDate(engagement.deplace_de)}</span> : null}
        </div>
        {modifiable ? (
          <div className="grid border-t p-1">
            <Action icone={Clock} onClick={puisFermer(() => surGeste({ type: 'changer_heure', date: jour.date, engagement }))}>
              Changer l’heure
            </Action>
            {surDeplacer ? (
              <Action icone={CalendarArrowRight} onClick={puisFermer(surDeplacer)}>
                Déplacer
              </Action>
            ) : null}
            <Action icone={Trash2} danger onClick={puisFermer(() => surGeste({ type: 'retirer', date: jour.date, engagement }))}>
              Retirer
            </Action>
          </div>
        ) : null}
        {modifiable && conseil ? <p className="text-muted-foreground border-t px-3 py-2 text-xs">{conseil}</p> : null}
      </PopoverContent>
    </Popover>
  );
}
