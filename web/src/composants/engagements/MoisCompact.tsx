import { ChevronRight, Plus } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { Button } from '@/components/ui/button';
import type { DateLocale, EngagementAuCalendrier, JourDEngagements, ReponseEngagements } from '@/api/contrat';
import { ajoutables, type Geste, gesteAuLacher, modifiable } from '@/lib/gestesEngagements';
import { dansLeMois, jourInitial, trierParHeure } from '@/lib/moisEngagements';
import { formaterDate, formaterHeure } from '@/lib/temps';
import { cn } from '@/lib/utils';
import { AjouterAuJour } from './AjouterAuJour';
import type { EngagementGlisse, SurIcone } from './CalendrierMois';
import { ETATS, etatAffiche } from './etats';
import { FicheEngagement } from './FicheEngagement';
import { IconeEngagement, initiale } from './IconeEngagement';

const INITIALES = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const POINTS_MAX = 4;

/**
 * Un jour du mois compact. Hors déplacement, le toucher le choisit (sa liste s'affiche dessous).
 * Pendant un déplacement (`aDeplacer`), seuls les jours qui peuvent recevoir l'engagement
 * répondent : le toucher l'y dépose.
 */
function Case({
  jour,
  reponse,
  choisi,
  aDeplacer,
  surChoix,
  surDepot,
}: {
  jour: JourDEngagements;
  reponse: ReponseEngagements;
  choisi: boolean;
  aDeplacer: EngagementGlisse | null;
  surChoix: () => void;
  surDepot: (g: Geste) => void;
}) {
  const depot = aDeplacer ? gesteAuLacher(aDeplacer, jour) : null;
  const origine = aDeplacer?.date === jour.date;
  const hors = !dansLeMois(jour.date, reponse.mois);
  const estAujourdhui = jour.date === reponse.aujourdhui;
  const engagements = trierParHeure(jour.engagements);
  return (
    <button
      type="button"
      aria-label={aDeplacer && depot ? `Déplacer ${aDeplacer.engagement.nom} au ${formaterDate(jour.date)}` : formaterDate(jour.date)}
      aria-pressed={aDeplacer ? undefined : choisi}
      disabled={aDeplacer !== null && depot === null}
      onClick={() => (depot ? surDepot(depot) : surChoix())}
      className={cn(
        'focus-visible:ring-ring/60 flex h-12 flex-col items-center justify-start gap-1 rounded-lg pt-1 outline-none transition-[opacity,background-color,box-shadow] focus-visible:ring-2',
        !aDeplacer && choisi && 'bg-accent',
        // Pendant un déplacement : les jours possibles se détachent, le jour de départ garde un cadre, le reste s'efface.
        depot && 'bg-accent/60 ring-border ring-1 ring-inset',
        aDeplacer && origine && 'outline-muted-foreground/60 outline-1 -outline-offset-1 outline-dashed',
        aDeplacer && !depot && !origine && 'opacity-30',
      )}
    >
      <span
        className={cn(
          'flex size-6 items-center justify-center rounded-full text-sm tabular-nums',
          estAujourdhui ? 'bg-primary text-primary-foreground font-semibold' : hors ? 'text-muted-foreground/50' : choisi && !aDeplacer ? 'font-semibold' : '',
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

function Ligne({
  jour,
  engagement,
  reponse,
  fuseau,
  surGeste,
  surDeplacement,
  surIcone,
}: {
  jour: JourDEngagements;
  engagement: EngagementAuCalendrier;
  reponse: ReponseEngagements;
  fuseau: string;
  surGeste: (g: Geste) => void;
  surDeplacement: (e: EngagementGlisse) => void;
  surIcone: SurIcone;
}) {
  const mobile = modifiable(engagement, jour);
  const etat = etatAffiche(engagement, jour.date, reponse.aujourdhui);
  const { pastille, libelle, barre } = ETATS[etat];
  return (
    <li>
      <FicheEngagement
        jour={jour}
        engagement={engagement}
        etat={etat}
        fuseau={fuseau}
        modifiable={mobile}
        modele={reponse.catalogue.find((c) => c.id === engagement.id)}
        surGeste={surGeste}
        surDeplacer={() => surDeplacement({ date: jour.date, engagement })}
        surIcone={surIcone}
      >
        <button type="button" className="bg-card focus-visible:ring-ring/60 flex w-full min-w-0 items-center gap-3 rounded-xl border p-2.5 text-left outline-none focus-visible:ring-2">
          {/* La couleur dit l'état ; dedans, l'icône de l'engagement, à défaut son initiale. */}
          <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-lg text-sm font-semibold', pastille)} aria-hidden>
            <IconeEngagement nom={engagement.icone} className="size-4" secours={initiale(engagement.nom)} />
          </span>
          <span className="grid min-w-0 flex-1">
            <span className={cn('truncate font-medium', barre && 'decoration-muted-foreground/60 line-through')}>{engagement.nom}</span>
            <span className="text-muted-foreground truncate text-xs">
              {libelle}
              {engagement.heure ? ` · ${formaterHeure(engagement.heure, fuseau)}` : ''}
            </span>
          </span>
          {/* Le chevron dit que la ligne s'ouvre : heure, déplacement et retrait sont dans la fiche. */}
          {mobile ? <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden /> : null}
        </button>
      </FicheEngagement>
    </li>
  );
}

/**
 * Le mois sur téléphone : un calendrier compact (un point par engagement) et, dessous, le jour
 * choisi en liste. Pas de glisser ici : une poignée dans une liste se lit « réordonner ». On
 * déplace en deux touchers : « Déplacer » dans la fiche, puis le nouveau jour dans le calendrier.
 */
export function MoisCompact({
  reponse,
  fuseau,
  choisi,
  surChoix,
  aDeplacer,
  surDeplacement,
  surGeste,
  surIcone,
}: {
  reponse: ReponseEngagements;
  fuseau: string;
  /** Jour montré en liste ; null ou hors de la grille : aujourd'hui, sinon le 1er du mois. */
  choisi: DateLocale | null;
  surChoix: (date: DateLocale) => void;
  /** L'engagement dont on choisit le nouveau jour ; null hors déplacement. */
  aDeplacer: EngagementGlisse | null;
  surDeplacement: (e: EngagementGlisse | null) => void;
  surGeste: (g: Geste) => void;
  surIcone: SurIcone;
}) {
  const calendrier = useRef<HTMLDivElement>(null);
  // Le calendrier est peut-être sorti de l'écran (liste longue) : on y ramène pour choisir le jour.
  useEffect(() => {
    if (aDeplacer) calendrier.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [aDeplacer]);

  const initial = jourInitial(reponse);
  const jour = reponse.jours.find((j) => j.date === choisi) ?? reponse.jours.find((j) => j.date === initial) ?? reponse.jours[0];
  if (!jour) return null;
  const aAjouter = ajoutables(jour, reponse.catalogue);
  return (
    <div className="grid gap-5">
      <div ref={calendrier} className="scroll-mt-16 rounded-xl border p-2">
        <div className="grid grid-cols-7 pb-1">
          {INITIALES.map((initiale, i) => (
            <span key={i} className="text-muted-foreground text-center text-xs font-medium">
              {initiale}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {reponse.jours.map((j) => (
            <Case key={j.date} jour={j} reponse={reponse} choisi={j.date === jour.date} aDeplacer={aDeplacer} surChoix={() => surChoix(j.date)} surDepot={surGeste} />
          ))}
        </div>
      </div>

      {aDeplacer ? (
        <section aria-label={`Déplacer ${aDeplacer.engagement.nom}`} className="bg-accent/50 flex items-center gap-3 rounded-xl border p-3">
          <div className="grid min-w-0 flex-1 gap-0.5" role="status">
            <h3 className="font-semibold">Déplacer {aDeplacer.engagement.nom}</h3>
            <p className="text-muted-foreground text-sm">
              Prévu {formaterDate(aDeplacer.date)}. Touchez son nouveau jour dans le calendrier.
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => surDeplacement(null)}>
            Annuler
          </Button>
        </section>
      ) : (
        <section aria-label={formaterDate(jour.date)} className="grid gap-3">
          <div className="flex min-h-8 items-center justify-between gap-2">
            <h3 className="font-semibold first-letter:uppercase">{formaterDate(jour.date)}</h3>
            {jour.modifiable ? (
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
                <Ligne key={e.id} jour={jour} engagement={e} reponse={reponse} fuseau={fuseau} surGeste={surGeste} surDeplacement={surDeplacement} surIcone={surIcone} />
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
