import { CarteCetteNuit } from '@/composants/sommeil/CarteCetteNuit';
import { CarteReports } from '@/composants/sommeil/CarteReports';
import { CarteRegularite } from '@/composants/statut/CarteRegularite';
import { CarteSommeil } from '@/composants/statut/CarteSommeil';
import { useHeureServeur, useStatut } from '@/hooks/useFocus';

/**
 * Page Sommeil (spec des écrans §3) : ce soir et ce qui change l'heure du coucher ; la semaine, la
 * dette et les bilans ; la régularité ; les reports avec leur raison.
 */
export function EcranSommeil() {
  const statut = useStatut();
  const maintenant = useHeureServeur();
  return (
    <div className="grid gap-4 md:gap-6">
      <div className="grid grid-cols-1 gap-4 md:gap-6 lg:grid-cols-3 lg:items-start">
        <div className="min-w-0 lg:col-span-2">
          <CarteCetteNuit statut={statut} maintenant={maintenant} />
        </div>
        <CarteReports statut={statut} />
      </div>
      <div className="grid min-w-0 gap-4 md:gap-6 [&>*]:min-w-0">
        <CarteSommeil statut={statut} />
        <CarteRegularite statut={statut} />
      </div>
    </div>
  );
}
