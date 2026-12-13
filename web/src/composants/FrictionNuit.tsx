import { Check } from 'lucide-react';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Textarea } from '@/components/ui/textarea';
import { RAISON_MIN, longueurRaison } from '@/lib/decisionNuit';
import { cn } from '@/lib/utils';
import { debutDePhrase, memePhrase } from '../../../core/src/exceptions';

/** La friction est-elle remplie ? Même jugement que l'API, qui reste seule juge à l'envoi. */
export function frictionRemplie(raison: string, minimum: number, phrase?: { attendue: string; saisie: string }): boolean {
  return longueurRaison(raison) >= minimum && (phrase === undefined || memePhrase(phrase.saisie, phrase.attendue));
}

/**
 * Friction d'un desserrage : une raison, à chaque fois (02/12 : plus de phrase avant le verrou).
 * 12/12 : après le verrou, ou pour renoncer au coucher, la raison est plus longue (`minimum`) et
 * l'API demande de recopier une phrase qui dit ce que la décision coûte (`phrase`).
 */
export function FrictionNuit({
  raison,
  onRaison,
  desactive = false,
  minimum = RAISON_MIN,
  phrase,
}: {
  raison: string;
  onRaison: (valeur: string) => void;
  desactive?: boolean;
  minimum?: number;
  phrase?: { attendue: string; saisie: string; surSaisie: (valeur: string) => void };
}) {
  const longueur = longueurRaison(raison);
  const valide = longueur >= minimum;
  const recopiee = phrase ? memePhrase(phrase.saisie, phrase.attendue) : false;
  return (
    <fieldset disabled={desactive} className="grid gap-5 disabled:opacity-60">
      <div className="grid gap-2">
        <Label htmlFor="friction-raison">Raison (au moins {minimum} caractères)</Label>
        <Textarea
          id="friction-raison"
          value={raison}
          onChange={(e) => onRaison(e.target.value)}
          rows={minimum > RAISON_MIN ? 4 : 3}
          placeholder="Pourquoi faut-il repousser le coucher ou l'engagement ? Soyez précis."
        />
        <div className="flex items-center gap-3">
          <Progress
            value={Math.min(100, (longueur / minimum) * 100)}
            aria-label="Longueur de la raison"
            className={cn('h-1.5 flex-1', valide && '[&>[data-slot=progress-indicator]]:bg-succes')}
          />
          <span aria-live="polite" className={cn('text-xs tabular-nums', valide ? 'text-succes font-medium' : 'text-muted-foreground')}>
            {longueur} / {minimum} caractères
          </span>
        </div>
      </div>
      {phrase ? (
        <div className="grid gap-2">
          <Label htmlFor="friction-phrase">Recopiez cette phrase</Label>
          {/* Non sélectionnable et collage refusé : l'écrire, c'est lire ce que la décision coûte. */}
          <p className="bg-muted/60 rounded-lg border px-3 py-2 text-sm font-medium text-pretty select-none" data-testid="phrase-attendue">
            {phrase.attendue}
          </p>
          <div className="relative">
            <Input
              id="friction-phrase"
              value={phrase.saisie}
              onChange={(e) => phrase.surSaisie(e.target.value)}
              onPaste={(e) => e.preventDefault()}
              onDrop={(e) => e.preventDefault()}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              // Rouge seulement sur une faute : un début juste, en cours de frappe, n'en est pas une.
              aria-invalid={!debutDePhrase(phrase.saisie, phrase.attendue)}
              className={cn('pr-9', recopiee && 'border-succes/60')}
            />
            {recopiee ? <Check className="text-succes absolute top-1/2 right-3 size-4 -translate-y-1/2" aria-label="Phrase recopiée" /> : null}
          </div>
          <p className="text-muted-foreground text-xs">La casse, les accents et la ponctuation ne comptent pas.</p>
        </div>
      ) : null}
    </fieldset>
  );
}
