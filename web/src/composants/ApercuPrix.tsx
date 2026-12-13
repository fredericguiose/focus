import { ArrowRight } from 'lucide-react';

import { Skeleton } from '@/components/ui/skeleton';
import type { DateLocale, PrixException } from '@/api/contrat';
import { ajouterJours, dateLocale, formaterDuree, formaterHeure } from '@/lib/temps';
import { cn } from '@/lib/utils';

/** Minutes d'un instant ISO à un autre. */
const minutesEntre = (de: string, a: string) => Math.round((Date.parse(a) - Date.parse(de)) / 60000);

/** Le changement touche-t-il au coucher ou au lever ? */
export const changeLaNuit = (p: PrixException) => p.coucherAvant !== p.coucherApres || p.leverAvant !== p.leverApres;

/** Refusé pour de bon : un refus qui ne tient qu'à la raison manquante n'en est pas un. */
const estRefuse = (p: PrixException) => !p.admissible && p.frictionManquante !== true;

const JOUR = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', weekday: 'long', day: 'numeric' });
const jour = (date: DateLocale) => JOUR.format(new Date(`${date}T00:00:00Z`));

/** « Nuit du samedi 19 au dimanche 20 » : celle qui finit au lever que le changement déplace. */
function titreDeLaNuit(p: PrixException, fuseau: string): string {
  const matin = dateLocale(Date.parse(p.leverApres), fuseau);
  return `Nuit du ${jour(ajouterJours(matin, -1))} au ${jour(matin)}`;
}

const ecartHoraire = (minutes: number) => (minutes === 0 ? 'inchangé' : `${formaterDuree(minutes)} plus ${minutes < 0 ? 'tôt' : 'tard'}`);
const ecartDeDuree = (minutes: number) => (minutes === 0 ? 'inchangé' : `${formaterDuree(minutes)} de ${minutes < 0 ? 'moins' : 'plus'}`);

function Ligne({ terme, avant, apres, ecart, alerte = false }: { terme: string; avant: string; apres: string; ecart: string; alerte?: boolean }) {
  const change = avant !== apres;
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-baseline gap-x-3 px-3 py-2">
      <dt className="text-muted-foreground">{terme}</dt>
      <dd className="flex flex-wrap items-baseline gap-x-1.5 tabular-nums">
        {change ? (
          <>
            <span className="text-muted-foreground line-through">{avant}</span>
            <ArrowRight className="text-muted-foreground size-3.5 self-center" aria-label="devient" />
          </>
        ) : null}
        <span className={cn('font-semibold', change && alerte && 'text-avertissement')}>{apres}</span>
      </dd>
      <dd className="text-muted-foreground text-xs">{ecart}</dd>
    </div>
  );
}

function MotifDuRefus({ prix }: { prix: PrixException }) {
  return (
    <p className="text-destructive text-sm">
      <strong className="font-semibold">Refusé</strong> : {prix.motifRefus ? `${prix.motifRefus.replace(/\.$/, '')}.` : 'ce changement n’est pas possible.'}
    </p>
  );
}

/** Une nuit que le changement déplace : coucher, lever et sommeil, avant et après. */
function Nuit({ prix, fuseau }: { prix: PrixException; fuseau: string }) {
  const heure = (instant: string) => formaterHeure(instant, fuseau);
  const sommeilAvant = minutesEntre(prix.coucherAvant, prix.leverAvant);
  const sommeilApres = minutesEntre(prix.coucherApres, prix.leverApres);
  const refuse = estRefuse(prix);
  return (
    <div className="grid gap-1.5">
      <h4 className="text-muted-foreground text-xs font-medium">{titreDeLaNuit(prix, fuseau)}</h4>
      <dl className={cn('divide-y rounded-lg border text-sm', refuse ? 'border-destructive/40 bg-destructive/5' : 'bg-muted/30')}>
        <Ligne
          terme="Coucher"
          avant={heure(prix.coucherAvant)}
          apres={heure(prix.coucherApres)}
          ecart={ecartHoraire(minutesEntre(prix.coucherAvant, prix.coucherApres))}
          alerte={!prix.resserre}
        />
        <Ligne terme="Lever" avant={heure(prix.leverAvant)} apres={heure(prix.leverApres)} ecart={ecartHoraire(minutesEntre(prix.leverAvant, prix.leverApres))} />
        <Ligne
          terme="Sommeil"
          avant={formaterDuree(sommeilAvant)}
          apres={formaterDuree(sommeilApres)}
          ecart={ecartDeDuree(sommeilApres - sommeilAvant)}
          alerte={sommeilApres < sommeilAvant}
        />
      </dl>
      {prix.leverPlafonne ? (
        <p className="text-avertissement text-xs">
          Lever ramené à {heure(prix.leverApres)} au lieu de {heure(prix.leverPlafonne.voulu)} :{' '}
          {prix.leverPlafonne.cause === 'reveil_libre' ? 'plafond du réveil libre.' : 'règle des levers réguliers (écart maximal avec les levers de la semaine).'}
        </p>
      ) : null}
      {refuse ? <MotifDuRefus prix={prix} /> : null}
    </div>
  );
}

/**
 * Ce que le changement coûte : la ou les nuits qu'il déplace (deux pour un engagement déplacé d'un
 * jour à l'autre). Il ne dit rien de la raison à fournir : le champ de saisie s'en charge.
 * `calcul` avec un prix déjà affiché : c'est l'ancien, il s'estompe en attendant le nouveau.
 */
export function ApercuPrix({
  prix,
  calcul,
  fuseau,
  vide = 'L’effet sur la nuit s’affiche dès que la saisie est complète.',
}: {
  prix: PrixException | PrixException[] | null;
  calcul: boolean;
  fuseau: string;
  /** Ce qui s'affiche tant qu'il n'y a rien à juger. */
  vide?: string;
}) {
  if (!prix) {
    return (
      <section aria-label="Prix du changement">
        {calcul ? <Skeleton className="h-5 w-56" /> : <p className="text-muted-foreground text-sm">{vide}</p>}
      </section>
    );
  }
  const tous = Array.isArray(prix) ? prix : [prix];
  const nuits = tous.filter(changeLaNuit);
  // Refusé sans que la nuit bouge : le motif seul.
  const refusSeuls = tous.filter((p) => estRefuse(p) && !changeLaNuit(p));
  return (
    <section aria-label="Prix du changement" aria-live="polite" aria-busy={calcul} className={cn('grid gap-3 transition-opacity', calcul && 'opacity-50')}>
      {nuits.map((p) => (
        <Nuit key={`${p.leverAvant}|${p.leverApres}|${p.coucherApres}`} prix={p} fuseau={fuseau} />
      ))}
      {refusSeuls.map((p, i) => (
        <MotifDuRefus key={i} prix={p} />
      ))}
      {nuits.length === 0 && refusSeuls.length === 0 ? <p className="text-muted-foreground text-sm">Aucun effet sur le coucher ni le lever.</p> : null}
    </section>
  );
}
