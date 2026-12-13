import { DndContext, type DragEndEvent, DragOverlay, type DragStartEvent, type Modifier, PointerSensor, pointerWithin, useSensor, useSensors } from '@dnd-kit/core';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { useEffect, useState } from 'react';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import type { DateLocale, JourDEngagements, ReponseEngagements } from '@/api/contrat';
import { versErreurFocus } from '@/api/erreur';
import { CalendrierMois, type EngagementGlisse } from '@/composants/engagements/CalendrierMois';
import { ETATS, LEGENDE } from '@/composants/engagements/etats';
import { FenetreGeste } from '@/composants/engagements/FenetreGeste';
import { MoisCompact } from '@/composants/engagements/MoisCompact';
import { Pastille } from '@/composants/engagements/Pastille';
import { useFocus, useStatut } from '@/hooks/useFocus';
import { useLargeur } from '@/hooks/useLargeur';
import { type Geste, gesteAuLacher } from '@/lib/gestesEngagements';
import { bilanDuMois, decalerMois, nomDuMois, titreMois } from '@/lib/moisEngagements';
import { formaterHeure } from '@/lib/temps';
import { cn } from '@/lib/utils';

/**
 * Par engagement suivi (ceux qu'une mesure prouve) : jours tenus sur jours dus, dans le mois
 * affiché, jusqu'à aujourd'hui. L'intitulé dit la période : sans lui, « 4/5 » se lit sur la semaine.
 */
function Bilan({ reponse, sousLeTitre }: { reponse: ReponseEngagements; sousLeTitre: boolean }) {
  const bilans = bilanDuMois(reponse);
  if (bilans.length === 0) return null;
  return (
    <div className={cn('flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm', sousLeTitre ? 'w-full' : 'ml-auto')}>
      <span className="text-muted-foreground">Tenus en {nomDuMois(reponse.mois)}</span>
      <dl aria-label="Engagements tenus ce mois" className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        {bilans.map((b) => (
          <div key={b.id} className="flex items-baseline gap-1.5" title={`${b.nom} : fait ${b.tenus} fois sur les ${b.attendus} où il était dû`}>
            <dt className="font-medium">{b.nom}</dt>
            <dd className={cn('font-semibold tabular-nums', b.tenus === b.attendus && 'text-succes')}>
              {b.tenus}/{b.attendus}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** La couleur dit l'état ; l'icône, elle, est celle de l'engagement. */
function Legende() {
  return (
    <ul aria-label="Légende" className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {LEGENDE.map((etat) => {
        const { pastille, libelle, barre } = ETATS[etat];
        return (
          <li key={etat} className="flex items-center gap-1.5">
            <span className={cn('rounded px-1.5 py-0.5 text-[0.6875rem] leading-none font-medium', pastille, barre && 'decoration-muted-foreground/60 line-through')} aria-hidden>
              Aa
            </span>
            {libelle}
          </li>
        );
      })}
    </ul>
  );
}

/** La pastille qu'on glisse reste centrée sous le pointeur, où qu'on l'ait attrapée. */
const sousLePointeur: Modifier = ({ activatorEvent, draggingNodeRect, transform }) => {
  if (!draggingNodeRect || !(activatorEvent instanceof PointerEvent)) return transform;
  return {
    ...transform,
    x: transform.x + activatorEvent.clientX - draggingNodeRect.left - draggingNodeRect.width / 2,
    y: transform.y + activatorEvent.clientY - draggingNodeRect.top - draggingNodeRect.height / 2,
  };
};

/** Largeur de page (px) à partir de laquelle le calendrier remplace le mois compact. */
const LARGEUR_DU_CALENDRIER = 700;

export function EcranEngagements() {
  const { api } = useFocus();
  const fuseau = useStatut().journee.fuseau;
  // Sous cette largeur, une case du calendrier ne tient plus un nom d'engagement : mois compact.
  const [mesurer, largeur] = useLargeur<HTMLDivElement>();
  const compact = largeur !== null && largeur < LARGEUR_DU_CALENDRIER;
  /** Mois demandé ; indéfini : le mois en cours. */
  const [mois, setMois] = useState<string | undefined>(undefined);
  const [reponse, setReponse] = useState<ReponseEngagements | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [relecture, setRelecture] = useState(0);
  const [glisse, setGlisse] = useState<EngagementGlisse | null>(null);
  const [geste, setGeste] = useState<Geste | null>(null);
  // Mois compact : le jour montré en liste, et l'engagement dont on choisit le nouveau jour. Tenus
  // ici pour survivre au changement de mois (déplacer d'un mois à l'autre) et connaître l'issue du geste.
  const [jourChoisi, setJourChoisi] = useState<DateLocale | null>(null);
  const [aDeplacer, setADeplacer] = useState<EngagementGlisse | null>(null);

  useEffect(() => {
    // Deux mois demandés coup sur coup : seule la dernière réponse compte.
    let perimee = false;
    api.engagements(mois).then(
      (r) => {
        if (perimee) return;
        setReponse(r);
        setErreur(null);
      },
      (e: unknown) => {
        if (!perimee) setErreur(versErreurFocus(e).message);
      },
    );
    return () => {
      perimee = true;
    };
  }, [api, mois, relecture]);

  // L'icône d'un engagement vaut pour tous ses jours : on relit le mois une fois enregistrée.
  const choisirIcone = (engagement: string, icone: string | null) => {
    api.choisirIcone(engagement, icone).then(
      () => setRelecture((n) => n + 1),
      (e: unknown) => toast.error('Icône non enregistrée', { description: versErreurFocus(e).message }),
    );
  };

  // Changer de mois : la liste du mois compact repart du jour par défaut de ce mois.
  const allerAu = (m: string | undefined) => {
    setMois(m);
    setJourChoisi(null);
  };

  // Hors du mois compact, personne ne choisit de jour : un déplacement entamé ne reste pas en suspens.
  useEffect(() => {
    if (!compact) setADeplacer(null);
  }, [compact]);

  // Échap abandonne le choix du jour (sauf fenêtre de confirmation ouverte : c'est elle qu'il ferme).
  const choixDuJour = aDeplacer !== null && geste === null;
  useEffect(() => {
    if (!choixDuJour) return;
    const surTouche = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setADeplacer(null);
    };
    window.addEventListener('keydown', surTouche);
    return () => window.removeEventListener('keydown', surTouche);
  }, [choixDuJour]);

  // 6 px avant de glisser : un clic simple ouvre la fiche de l'engagement. Le jour visé est celui
  // sous le pointeur (pointerWithin), pas celui que la pastille recouvre le plus.
  const capteurs = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const auDebut = (e: DragStartEvent) => setGlisse((e.active.data.current as EngagementGlisse | undefined) ?? null);
  const aLaFin = (e: DragEndEvent) => {
    const source = e.active.data.current as EngagementGlisse | undefined;
    const cible = e.over?.data.current as JourDEngagements | undefined;
    setGlisse(null);
    const deplacement = source && cible ? gesteAuLacher(source, cible) : null;
    if (deplacement) setGeste(deplacement);
  };

  const affiche = mois ?? reponse?.mois;
  const enCours = reponse?.aujourdhui.slice(0, 7);
  const enAttente = reponse !== null && mois !== undefined && reponse.mois !== mois;

  return (
    <div ref={mesurer} className="grid gap-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className={cn('text-xl font-semibold tracking-tight', !compact && 'min-w-44')}>{affiche ? titreMois(affiche) : <Skeleton className="h-7 w-40" />}</h2>
        <div className={cn('flex items-center gap-1', compact && 'ml-auto')}>
          <Button variant="outline" size="icon-sm" aria-label="Mois précédent" disabled={!affiche} onClick={() => affiche && allerAu(decalerMois(affiche, -1))}>
            <ChevronLeft />
          </Button>
          <Button variant="outline" size="icon-sm" aria-label="Mois suivant" disabled={!affiche} onClick={() => affiche && allerAu(decalerMois(affiche, 1))}>
            <ChevronRight />
          </Button>
          {affiche && enCours && affiche !== enCours ? (
            <Button variant="ghost" size="sm" onClick={() => allerAu(undefined)}>
              Aujourd’hui
            </Button>
          ) : null}
        </div>
        {reponse && !enAttente ? <Bilan reponse={reponse} sousLeTitre={compact} /> : null}
        {/* Créer sans chercher le jour dans la grille : il se choisit dans la fenêtre (aujourd'hui par défaut). */}
        {reponse && !compact ? (
          <Button size="sm" className={cn(!enAttente && bilanDuMois(reponse).length > 0 ? '' : 'ml-auto')} onClick={() => setGeste({ type: 'creer', date: reponse.aujourdhui })}>
            <Plus /> Engagement
          </Button>
        ) : null}
      </div>

      {erreur ? (
        <Alert variant="destructive">
          <AlertDescription>{erreur}</AlertDescription>
        </Alert>
      ) : null}

      {reponse ? (
        <DndContext sensors={capteurs} collisionDetection={pointerWithin} modifiers={[sousLePointeur]} onDragStart={auDebut} onDragEnd={aLaFin} onDragCancel={() => setGlisse(null)}>
          <div key={reponse.mois} className={cn('animate-in fade-in-0 transition-opacity duration-200', enAttente && 'pointer-events-none opacity-50')}>
            {compact ? (
              <MoisCompact
                reponse={reponse}
                fuseau={fuseau}
                choisi={jourChoisi}
                surChoix={setJourChoisi}
                aDeplacer={aDeplacer}
                surDeplacement={setADeplacer}
                surGeste={setGeste}
                surIcone={choisirIcone}
              />
            ) : (
              <CalendrierMois reponse={reponse} fuseau={fuseau} glisse={glisse} surGeste={setGeste} surIcone={choisirIcone} />
            )}
          </div>
          <DragOverlay dropAnimation={null}>
            {glisse ? (
              <Pastille
                nom={glisse.engagement.nom}
                heure={glisse.engagement.heure ? formaterHeure(glisse.engagement.heure, fuseau) : null}
                etat="a_venir"
                tabIndex={-1}
                className="ring-border w-36 cursor-grabbing shadow-lg ring-1"
              />
            ) : null}
          </DragOverlay>
        </DndContext>
      ) : erreur ? null : (
        <Skeleton className="h-80 rounded-xl md:h-[40rem]" />
      )}

      {reponse && !compact ? <Legende /> : null}

      <FenetreGeste
        geste={geste}
        catalogue={reponse?.catalogue ?? []}
        fuseau={fuseau}
        aujourdhui={reponse?.aujourdhui ?? ''}
        surTermine={(fait) => {
          setGeste(null);
          if (!fait) return;
          setRelecture((n) => n + 1);
          // Déplacement fait : on montre le jour d'arrivée. Annulé, le choix du jour reste ouvert.
          if (geste?.type === 'deplacer') setJourChoisi(geste.vers);
          setADeplacer(null);
        }}
      />
    </div>
  );
}
