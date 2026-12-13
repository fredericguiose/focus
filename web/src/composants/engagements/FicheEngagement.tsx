import { CalendarArrowRight, CircleStop, Clock, type LucideIcon, Repeat, ScanSearch, SmilePlus, Trash2, Unplug } from 'lucide-react';
import { type ReactNode, useState } from 'react';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { EngagementAuCalendrier, EngagementAuCatalogue, JourDEngagements } from '@/api/contrat';
import { type Geste, resumeDesJours, resumeDuSuivi } from '@/lib/gestesEngagements';
import { formaterDate, formaterHeure } from '@/lib/temps';
import { cn } from '@/lib/utils';
import { ETATS, type EtatAffiche } from './etats';
import { IconeEngagement } from './IconeEngagement';
import { SelecteurIcone } from './SelecteurIcone';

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

/** Une ligne d'information de la fiche : une petite icône et sa phrase. */
function Info({ icone: Icone, children }: { icone: LucideIcon; children: ReactNode }) {
  return (
    <span className="text-muted-foreground flex items-start gap-1.5 text-xs">
      <Icone className="mt-0.5 size-3 shrink-0" aria-hidden />
      <span>{children}</span>
    </span>
  );
}

/**
 * Ce qui s'ouvre au clic sur un engagement : son état en toutes lettres, quand il revient, ce qui
 * le prouve, et, tant qu'il reste à faire, ses actions. Le déplacement dépend de la mise en page :
 * en calendrier on glisse l'engagement (`conseil` le rappelle) ; en mois compact, `surDeplacer`
 * fait choisir le jour. L'icône se choisit ici, pour tous les jours de l'engagement.
 */
export function FicheEngagement({
  jour,
  engagement,
  etat,
  fuseau,
  modifiable,
  modele,
  conseil,
  surGeste,
  surDeplacer,
  surIcone,
  children,
}: {
  jour: JourDEngagements;
  engagement: EngagementAuCalendrier;
  etat: EtatAffiche;
  fuseau: string;
  modifiable: boolean;
  /** L'engagement dans la configuration, s'il en vient : ses jours habituels. */
  modele?: EngagementAuCatalogue;
  conseil?: string;
  surGeste: (g: Geste) => void;
  surDeplacer?: () => void;
  surIcone: (engagement: string, icone: string | null) => void;
  children: ReactNode;
}) {
  const [ouverte, setOuverte] = useState(false);
  const [choixIcone, setChoixIcone] = useState(false);
  const { libelle, texte, icone: IconeEtat } = ETATS[etat];
  const puisFermer = (action: () => void) => () => {
    setOuverte(false);
    action();
  };
  // Quand il revient : la règle qu'il porte (créé ici), sinon les jours de la configuration.
  const jours = engagement.repete?.jours ?? (engagement.origine === 'routine' ? modele?.jours : undefined);
  return (
    <Popover
      open={ouverte}
      onOpenChange={(o) => {
        setOuverte(o);
        if (!o) setChoixIcone(false);
      }}
    >
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-0">
        {/* Une information par ligne : rien ne partage sa ligne avec le nom, donc rien ne déborde. */}
        <div className="grid gap-1 p-3">
          <div className="flex items-start gap-2">
            <span className="min-w-0 flex-1 leading-tight font-semibold break-words">{engagement.nom}</span>
            <button
              type="button"
              aria-label={engagement.icone ? 'Changer l’icône' : 'Choisir une icône'}
              aria-expanded={choixIcone}
              title={engagement.icone ? 'Changer l’icône' : 'Choisir une icône'}
              onClick={() => setChoixIcone((v) => !v)}
              className={cn(
                'focus-visible:ring-ring/60 hover:bg-accent text-muted-foreground -mt-1 -mr-1 flex size-7 shrink-0 items-center justify-center rounded-md outline-none transition-colors focus-visible:ring-2',
                choixIcone && 'bg-accent text-foreground',
              )}
            >
              <IconeEngagement nom={engagement.icone} className="text-foreground size-4" secours={<SmilePlus className="size-4" aria-hidden />} />
            </button>
          </div>
          <span className={cn('flex items-center gap-1.5 text-sm font-medium', texte)}>
            <IconeEtat className="size-3.5 shrink-0" strokeWidth={2.5} aria-hidden />
            {libelle}
          </span>
          <span className="text-muted-foreground text-sm first-letter:uppercase">
            {formaterDate(jour.date)}
            {engagement.heure ? ` · ${formaterHeure(engagement.heure, fuseau)}` : ''}
            {engagement.obligatoire ? '' : ' · facultatif'}
          </span>
          {engagement.raison_retrait ? <span className="text-sm text-pretty">« {engagement.raison_retrait} »</span> : null}
          {engagement.deplace_de ? <span className="text-muted-foreground text-sm">Déplacé depuis {formaterDate(engagement.deplace_de)}</span> : null}
          {jours && jours.length > 0 ? (
            <Info icone={Repeat}>
              {resumeDesJours(jours)}
              {engagement.repete?.jusqu ? `, jusqu’au ${formaterDate(engagement.repete.jusqu)}` : ''}
            </Info>
          ) : null}
          {engagement.suivi ? <Info icone={ScanSearch}>{resumeDuSuivi(engagement.suivi)}</Info> : null}
          {etat === 'connecteur_inactif' ? <Info icone={Unplug}>Sa source n’a pas synchronisé depuis ce jour : il n’est ni fait ni sauté. Voir la page Connecteurs.</Info> : null}
        </div>
        {choixIcone ? (
          <div className="border-t p-2">
            <SelecteurIcone
              valeur={engagement.icone}
              surChoix={(icone) => {
                setChoixIcone(false);
                surIcone(engagement.id, icone);
              }}
            />
          </div>
        ) : null}
        {modifiable && !choixIcone ? (
          <div className="grid border-t p-1">
            <Action icone={Clock} onClick={puisFermer(() => surGeste({ type: 'changer_heure', date: jour.date, engagement }))}>
              {engagement.repete ? 'Changer l’heure ce jour-là' : 'Changer l’heure'}
            </Action>
            {surDeplacer ? (
              <Action icone={CalendarArrowRight} onClick={puisFermer(surDeplacer)}>
                Déplacer
              </Action>
            ) : null}
            <Action icone={Trash2} danger onClick={puisFermer(() => surGeste({ type: 'retirer', date: jour.date, engagement }))}>
              {engagement.repete ? 'Retirer ce jour-là' : 'Retirer'}
            </Action>
            {engagement.repete ? (
              <Action icone={CircleStop} danger onClick={puisFermer(() => surGeste({ type: 'arreter', date: jour.date, engagement }))}>
                Arrêter à partir de ce jour
              </Action>
            ) : null}
          </div>
        ) : null}
        {modifiable && conseil && !choixIcone ? <p className="text-muted-foreground border-t px-3 py-2 text-xs">{conseil}</p> : null}
      </PopoverContent>
    </Popover>
  );
}
