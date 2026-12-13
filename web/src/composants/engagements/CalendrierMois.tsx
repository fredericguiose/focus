import { useDraggable, useDroppable } from '@dnd-kit/core';
import { Plus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import type { EngagementAuCalendrier, JourDEngagements, ReponseEngagements } from '@/api/contrat';
import { ajoutables, type Geste, gesteAuLacher, modifiable } from '@/lib/gestesEngagements';
import { dansLeMois, trierParHeure } from '@/lib/moisEngagements';
import { formaterDate, formaterHeure } from '@/lib/temps';
import { cn } from '@/lib/utils';
import { AjouterAuJour } from './AjouterAuJour';
import { etatAffiche } from './etats';
import { FicheEngagement } from './FicheEngagement';
import { Pastille } from './Pastille';

export interface EngagementGlisse {
  date: string;
  engagement: EngagementAuCalendrier;
}

/** Choisir l'icône d'un engagement (pour tous ses jours) ; null : aucune. */
export type SurIcone = (engagement: string, icone: string | null) => void;

const JOURS = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'];

function Engagement({
  jour,
  engagement,
  reponse,
  fuseau,
  surGeste,
  surIcone,
}: {
  jour: JourDEngagements;
  engagement: EngagementAuCalendrier;
  reponse: ReponseEngagements;
  fuseau: string;
  surGeste: (g: Geste) => void;
  surIcone: SurIcone;
}) {
  const mobile = modifiable(engagement, jour);
  const glisse: EngagementGlisse = { date: jour.date, engagement };
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `e|${jour.date}|${engagement.id}`, data: glisse, disabled: !mobile });
  const etat = etatAffiche(engagement, jour.date, reponse.aujourdhui);
  return (
    <FicheEngagement
      jour={jour}
      engagement={engagement}
      etat={etat}
      fuseau={fuseau}
      modifiable={mobile}
      modele={reponse.catalogue.find((c) => c.id === engagement.id)}
      conseil="Pour le déplacer, glissez-le sur un autre jour."
      surGeste={surGeste}
      surIcone={surIcone}
    >
      <Pastille
        ref={setNodeRef}
        nom={engagement.nom}
        heure={engagement.heure ? formaterHeure(engagement.heure, fuseau) : null}
        etat={etat}
        icone={engagement.icone}
        className={cn(mobile && 'cursor-grab touch-none active:cursor-grabbing', isDragging && 'opacity-30')}
        {...(mobile ? listeners : {})}
        {...(mobile ? attributes : {})}
      />
    </FicheEngagement>
  );
}

function Case({
  jour,
  reponse,
  fuseau,
  glisse,
  surGeste,
  surIcone,
}: {
  jour: JourDEngagements;
  reponse: ReponseEngagements;
  fuseau: string;
  glisse: EngagementGlisse | null;
  surGeste: (g: Geste) => void;
  surIcone: SurIcone;
}) {
  const cible = glisse !== null && gesteAuLacher(glisse, jour) !== null;
  const { setNodeRef, isOver } = useDroppable({ id: `j|${jour.date}`, data: jour, disabled: !cible });
  const hors = !dansLeMois(jour.date, reponse.mois);
  const estAujourdhui = jour.date === reponse.aujourdhui;
  const aAjouter = ajoutables(jour, reponse.catalogue);
  return (
    <div
      ref={setNodeRef}
      aria-label={formaterDate(jour.date)}
      role="group"
      className={cn(
        'group/jour bg-card flex min-h-32 min-w-0 flex-col gap-1 p-1.5 transition-[opacity,background-color]',
        // Couleur opaque : les traits de la grille sont le fond du conteneur, un fond translucide le laisserait voir.
        hors && 'bg-background',
        // Pendant un glisser : les jours qui ne peuvent pas recevoir l'engagement s'effacent.
        glisse !== null && !cible && 'opacity-40',
        cible && isOver && 'bg-accent outline-ring outline-2 -outline-offset-2 outline-solid',
      )}
    >
      <div className="flex h-6 items-center justify-between">
        <span
          className={cn(
            'flex size-6 items-center justify-center rounded-full text-xs tabular-nums',
            estAujourdhui ? 'bg-primary text-primary-foreground font-semibold' : hors ? 'text-muted-foreground/50' : 'text-muted-foreground',
          )}
        >
          {Number(jour.date.slice(8))}
        </span>
        {jour.modifiable ? (
          <AjouterAuJour jour={jour} ajoutables={aAjouter} surGeste={surGeste}>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Ajouter un engagement ${formaterDate(jour.date)}`}
              className="text-muted-foreground opacity-0 group-hover/jour:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-70"
            >
              <Plus />
            </Button>
          </AjouterAuJour>
        ) : null}
      </div>
      <div className={cn('flex min-w-0 flex-col gap-1', hors && 'opacity-60')}>
        {trierParHeure(jour.engagements).map((e) => (
          <Engagement key={e.id} jour={jour} engagement={e} reponse={reponse} fuseau={fuseau} surGeste={surGeste} surIcone={surIcone} />
        ))}
      </div>
    </div>
  );
}

/** Le mois en calendrier (ordinateur) : une case par jour, les engagements en pastilles qu'on glisse d'un jour à l'autre. */
export function CalendrierMois({
  reponse,
  fuseau,
  glisse,
  surGeste,
  surIcone,
}: {
  reponse: ReponseEngagements;
  fuseau: string;
  glisse: EngagementGlisse | null;
  surGeste: (g: Geste) => void;
  surIcone: SurIcone;
}) {
  return (
    <div className="overflow-hidden rounded-xl border">
      <div className="bg-muted/40 grid grid-cols-7 border-b">
        {JOURS.map((j) => (
          <div key={j} className="text-muted-foreground px-2.5 py-2 text-xs font-medium">
            {j}
          </div>
        ))}
      </div>
      <div className="bg-border grid grid-cols-7 gap-px">
        {reponse.jours.map((j) => (
          <Case key={j.date} jour={j} reponse={reponse} fuseau={fuseau} glisse={glisse} surGeste={surGeste} surIcone={surIcone} />
        ))}
      </div>
    </div>
  );
}
