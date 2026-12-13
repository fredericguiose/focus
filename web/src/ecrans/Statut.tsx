import { ChevronDown } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { RattraperSommeil } from '@/composants/actions/RattraperSommeil';
import { AlerteArrets } from '@/composants/statut/AlerteArrets';
import { AlerteEtiquettes } from '@/composants/statut/AlerteEtiquettes';
import { CarteCeSoir } from '@/composants/statut/CarteCeSoir';
import { CarteMode } from '@/composants/statut/CarteMode';
import { CartesDomaines } from '@/composants/statut/CartesDomaines';
import { ParcoursJournee } from '@/composants/statut/ParcoursJournee';
import { useHeureServeur, useStatut } from '@/hooks/useFocus';
import { cn } from '@/lib/utils';

/**
 * Tableau de bord (spec des écrans §1) : le mode en cours et ce qui manque pour passer au suivant,
 * le coucher de ce soir, une carte de résumé par domaine. On n'y modifie rien, sauf « Je vais
 * dormir ». Le suivi détaillé est sur la page de chaque domaine.
 */
export function EcranStatut() {
  const statut = useStatut();
  const maintenant = useHeureServeur();
  const [parcours, setParcours] = useState(false);

  return (
    <div className="grid gap-4 md:gap-6">
      <AlerteEtiquettes statut={statut} />
      <AlerteArrets statut={statut} maintenant={maintenant} />
      <div className="grid grid-cols-1 gap-4 md:gap-6 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2 [&>*]:h-full">
          <CarteMode statut={statut} maintenant={maintenant} />
        </div>
        <CarteCeSoir statut={statut} maintenant={maintenant} />
      </div>

      <CartesDomaines statut={statut} />

      <div className="grid gap-3">
        <Button variant="ghost" size="sm" className="text-muted-foreground justify-self-start" aria-expanded={parcours} onClick={() => setParcours((v) => !v)}>
          <ChevronDown className={cn('transition-transform', parcours && 'rotate-180')} />
          Parcours de la journée
        </Button>
        {parcours ? <ParcoursJournee statut={statut} maintenant={maintenant} /> : null}
      </div>
      <RattraperSommeil />
    </div>
  );
}

export function SqueletteStatut() {
  return (
    <div className="grid gap-4 md:gap-6" aria-label="Chargement du statut">
      <div className="grid grid-cols-1 gap-4 md:gap-6 lg:grid-cols-3">
        <Skeleton className="h-52 rounded-xl lg:col-span-2" />
        <Skeleton className="h-52 rounded-xl" />
      </div>
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Card key={i} className="gap-3 py-5">
            <CardHeader className="gap-3 px-5">
              <Skeleton className="h-3.5 w-20" />
              <Skeleton className="h-8 w-24" />
            </CardHeader>
            <CardContent className="px-5">
              <Skeleton className="h-3 w-16" />
            </CardContent>
          </Card>
        ))}
      </div>
      <Skeleton className="h-56 rounded-xl" />
      <Skeleton className="h-52 rounded-xl" />
    </div>
  );
}
