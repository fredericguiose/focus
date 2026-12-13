import { PowerOff } from 'lucide-react';

import type { ReponseStatut } from '@/api/contrat';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { texteDesArrets } from '@/lib/arrets';

/**
 * Décision du 12/12 : un arrêt du client d'un appareil se voit. Affichée seulement s'il y en a eu
 * cette semaine (focusd coupé alors que le PC tournait, ou sans trace d'arrêt propre).
 */
export function AlerteArrets({ statut, maintenant }: { statut: ReponseStatut; maintenant: number }) {
  const texte = texteDesArrets(statut.arrets_semaine, statut.appareils, statut.journee.fuseau, maintenant);
  if (!texte) return null;
  return (
    <Alert className="border-avertissement/40 text-avertissement">
      <PowerOff />
      <AlertTitle className="line-clamp-none">{texte.titre}</AlertTitle>
      <AlertDescription>
        <ul className="grid gap-0.5">
          {texte.lignes.map((l) => (
            <li key={l.cle} className="tabular-nums">
              {/* Une heure ou une durée ne se coupe pas en fin de ligne : le retour se fait entre deux informations. */}
              <span className="text-foreground font-medium whitespace-nowrap">{l.appareil}</span> ·{' '}
              <span className="whitespace-nowrap">{l.periode}</span> · <span className="whitespace-nowrap">{l.duree}</span> · {l.cause}
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}
