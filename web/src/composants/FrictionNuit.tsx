import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Textarea } from '@/components/ui/textarea';
import { RAISON_MIN, validerFriction } from '@/lib/decisionNuit';
import { cn } from '@/lib/utils';

/** Raison d'un desserrage : au moins 50 caractères, à chaque fois (02/12 : plus de phrase). */
export function FrictionNuit({
  raison,
  onRaison,
  desactive = false,
}: {
  raison: string;
  onRaison: (valeur: string) => void;
  desactive?: boolean;
}) {
  const v = validerFriction(raison);
  return (
    <fieldset disabled={desactive} className="grid gap-5 disabled:opacity-60">
      <div className="grid gap-2">
        <Label htmlFor="friction-raison">Raison (au moins {RAISON_MIN} caractères)</Label>
        <Textarea
          id="friction-raison"
          value={raison}
          onChange={(e) => onRaison(e.target.value)}
          rows={3}
          placeholder="Pourquoi faut-il repousser le coucher ou l'engagement ? Soyez précis."
        />
        <div className="flex items-center gap-3">
          <Progress
            value={Math.min(100, (v.longueur / RAISON_MIN) * 100)}
            aria-label="Longueur de la raison"
            className={cn('h-1.5 flex-1', v.valide && '[&>[data-slot=progress-indicator]]:bg-succes')}
          />
          <span aria-live="polite" className={cn('text-xs tabular-nums', v.valide ? 'text-succes font-medium' : 'text-muted-foreground')}>
            {v.longueur} / {RAISON_MIN} caractères
          </span>
        </div>
      </div>
    </fieldset>
  );
}
