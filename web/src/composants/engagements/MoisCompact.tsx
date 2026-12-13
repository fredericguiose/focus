import { useDraggable, useDroppable } from '@dnd-kit/core';
import { GripVertical, Plus } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import type { EngagementAuCalendrier, JourDEngagements, ReponseEngagements } from '@/api/contrat';
import { ajoutables, type Geste, gesteAuLacher, modifiable } from '@/lib/gestesEngagements';
import { dansLeMois, jourInitial, trierParHeure } from '@/lib/moisEngagements';
import { formaterDate, formaterHeure } from '@/lib/temps';
import { cn } from '@/lib/utils';
import { AjouterAuJour } from './AjouterAuJour';
import type { EngagementGlisse } from './CalendrierMois';
import { ETATS, etatAffiche } from './etats';
import { FicheEngagement } from './FicheEngagement';

const INITIALES = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const POINTS_MAX = 4;

function Case({ jour, reponse, choisi, glisse, surChoix }: { jour: JourDEngagements; reponse: ReponseEngagements; choisi: boolean; glisse: EngagementGlisse | null; surChoix: () => void }) {
  const cible = glisse !== null && gesteAuLacher(glisse, jour) !== null;
  const { setNodeRef, isOver } = useDroppable({ id: `j|${jour.date}`, data: jour, disabled: !cible });
  const hors = !dansLeMois(jour.date, reponse.mois);
  const estAujourdhui = jour.date === reponse.aujourdhui;
  const engagements = trierParHeure(jour.engagements);
  return (
    <button
      ref={setNodeRef}
      type="button"
      aria-label={formaterDate(jour.date)}
      aria-pressed={choisi}
      onClick={surChoix}
      className={cn(
        'focus-visible:ring-ring/60 flex h-12 flex-col items-center justify-start gap-1 rounded-lg pt-1 outline-none transition-[opacity,background-color] focus-visible:ring-2',
        choisi && 'bg-accent',
        // Pendant un glisser : les jours qui ne peuvent pas recevoir l'engagement s'effacent.
        glisse !== null && !cible && 'opacity-30',
        cible && isOver && 'bg-accent outline-ring outline-2 outline-solid',
      )}
    >
      <span
        className={cn(
          'flex size-6 items-center justify-center rounded-full text-sm tabular-nums',
          estAujourdhui ? 'bg-primary text-primary-foreground font-semibold' : hors ? 'text-muted-foreground/50' : choisi ? 'font-semibold' : '',
        )}
      >
        {Number(jour.date.slice(8))}
      </span>
      <span className={cn('flex h-1.5 items-center gap-0.5', hors && 'opacity-50')} aria-hidden>
        {engagements.slice(0, POINTS_MAX).map((e) => (
          <span key={e.id} className={cn('size-1.5 rounded-full', ETATS[etatAffiche(e, jour.date, reponse.aujourdhui)].point)} />
        ))}
      </span>
    </button>
  );
}

function Ligne({ jour, engagement, reponse, fuseau, surGeste }: { jour: JourDEngagements; engagement: EngagementAuCalendrier; reponse: ReponseEngagements; fuseau: string; surGeste: (g: Geste) => void }) {
  const mobile = modifiable(engagement, jour);
  const glisse: EngagementGlisse = { date: jour.date, engagement };
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `e|${jour.date}|${engagement.id}`, data: glisse, disabled: !mobile });
  const etat = etatAffiche(engagement, jour.date, reponse.aujourdhui);
  const { icone: Icone, pastille, libelle, barre } = ETATS[etat];
  return (
    <li className={cn('bg-card flex items-center gap-1 rounded-xl border pr-1', isDragging && 'opacity-40')}>
      <FicheEngagement jour={jour} engagement={engagement} etat={etat} fuseau={fuseau} modifiable={mobile} conseil="Pour le déplacer, glissez la poignée sur un jour du calendrier." surGeste={surGeste}>
        <button type="button" className="focus-visible:ring-ring/60 flex min-w-0 flex-1 items-center gap-3 rounded-xl p-2.5 text-left outline-none focus-visible:ring-2">
          <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg', pastille)}>
            <Icone className="size-4" strokeWidth={2.5} aria-hidden />
          </span>
          <span className="grid min-w-0">
            <span className={cn('truncate font-medium', barre && 'decoration-muted-foreground/60 line-through')}>{engagement.nom}</span>
            <span className="text-muted-foreground truncate text-xs">
              {libelle}
              {engagement.heure ? ` · ${formaterHeure(engagement.heure, fuseau)}` : ''}
            </span>
          </span>
        </button>
      </FicheEngagement>
      {mobile ? (
        <button
          ref={setNodeRef}
          type="button"
          aria-label={`Déplacer ${engagement.nom}`}
          className="text-muted-foreground focus-visible:ring-ring/60 flex size-10 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg outline-none focus-visible:ring-2"
          {...listeners}
          {...attributes}
        >
          <GripVertical className="size-4" />
        </button>
      ) : null}
    </li>
  );
}

/** Le mois sur téléphone : un calendrier compact (un point par engagement) et, dessous, le jour choisi en liste. */
export function MoisCompact({ reponse, fuseau, glisse, surGeste }: { reponse: ReponseEngagements; fuseau: string; glisse: EngagementGlisse | null; surGeste: (g: Geste) => void }) {
  const [choisi, setChoisi] = useState(() => jourInitial(reponse));
  const jour = reponse.jours.find((j) => j.date === choisi) ?? reponse.jours[0];
  if (!jour) return null;
  const aAjouter = ajoutables(jour, reponse.catalogue);
  return (
    <div className="grid gap-5">
      <div className="rounded-xl border p-2">
        <div className="grid grid-cols-7 pb-1">
          {INITIALES.map((initiale, i) => (
            <span key={i} className="text-muted-foreground text-center text-xs font-medium">
              {initiale}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-y-1">
          {reponse.jours.map((j) => (
            <Case key={j.date} jour={j} reponse={reponse} choisi={j.date === jour.date} glisse={glisse} surChoix={() => setChoisi(j.date)} />
          ))}
        </div>
      </div>

      <section aria-label={formaterDate(jour.date)} className="grid gap-3">
        <div className="flex min-h-8 items-center justify-between gap-2">
          <h3 className="font-semibold first-letter:uppercase">{formaterDate(jour.date)}</h3>
          {aAjouter.length > 0 ? (
            <AjouterAuJour jour={jour} ajoutables={aAjouter} surGeste={surGeste}>
              <Button variant="outline" size="sm">
                <Plus /> Ajouter
              </Button>
            </AjouterAuJour>
          ) : null}
        </div>
        {jour.engagements.length === 0 ? (
          <p className="text-muted-foreground text-sm">Rien de prévu ce jour-là.</p>
        ) : (
          <ul className="grid gap-2">
            {trierParHeure(jour.engagements).map((e) => (
              <Ligne key={e.id} jour={jour} engagement={e} reponse={reponse} fuseau={fuseau} surGeste={surGeste} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
