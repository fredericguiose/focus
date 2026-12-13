import { Loader2, Terminal } from 'lucide-react';
import { useEffect, useState } from 'react';

import type { UsageClaudeCode } from '@/api/contrat';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { NavSemaines } from '@/composants/sommeil/NavSemaines';
import { useFocus } from '@/hooks/useFocus';
import { ajouterJours, formaterDateCourte, formaterDuree } from '@/lib/temps';
import { cn } from '@/lib/utils';

const JOURS = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'];

/** Colonnes de la semaine : la plus haute fait toute la hauteur, les autres à proportion. */
function Semaine({ usage }: { usage: UsageClaudeCode }) {
  const max = Math.max(1, ...usage.jours.map((j) => j.minutes));
  return (
    <ol className="grid grid-cols-7 gap-1.5 sm:gap-3" aria-label="Temps par jour">
      {usage.jours.map((j, i) => {
        const avenir = j.date > usage.aujourdhui;
        return (
          <li key={j.date} className="grid gap-1 text-center" title={`${formaterDateCourte(j.date)} : ${formaterDuree(j.minutes)}, ${j.messages} messages`}>
            <span className={cn('text-xs tabular-nums', j.minutes > 0 ? 'font-medium' : 'text-muted-foreground')}>{avenir ? '' : j.minutes > 0 ? formaterDuree(j.minutes) : '—'}</span>
            <span className="bg-muted/50 flex h-20 items-end overflow-hidden rounded-md">
              <span className={cn('w-full rounded-md', j.date === usage.aujourdhui ? 'bg-primary' : 'bg-primary/50')} style={{ height: `${(j.minutes / max) * 100}%` }} />
            </span>
            <span className={cn('text-xs', j.date === usage.aujourdhui ? 'font-semibold' : 'text-muted-foreground')}>{JOURS[i]}</span>
          </li>
        );
      })}
    </ol>
  );
}

function Repartition({ titre, lignes, total }: { titre: string; lignes: UsageClaudeCode['par_dossier']; total: number }) {
  if (lignes.length === 0) return null;
  return (
    <section className="grid gap-1.5" aria-label={titre}>
      <h3 className="text-muted-foreground text-xs font-medium">{titre}</h3>
      <ul className="grid gap-1.5">
        {lignes.map((l) => (
          <li key={l.nom} className="grid grid-cols-[1fr_auto] items-center gap-x-3 text-sm">
            <span className="truncate">{l.nom}</span>
            <span className="font-medium tabular-nums">{formaterDuree(l.minutes)}</span>
            <span className="bg-muted col-span-2 h-1 overflow-hidden rounded-full">
              <span className="bg-primary/60 block h-full rounded-full" style={{ width: `${Math.min(100, (l.minutes / Math.max(1, total)) * 100)}%` }} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Page Sessions (13/12) : l'usage de Claude Code, à part des sessions (« claude code ne doit pas
 * se compter dans les sessions […] mais dans une card à part […] où on voit mon utilisation sur
 * la semaine »). Mesuré sur le PC depuis les transcriptions, tous comptes confondus ; deux
 * conversations en même temps comptent une fois.
 */
export function CarteClaudeCode() {
  const { api } = useFocus();
  const [recul, setRecul] = useState(0);
  const [usage, setUsage] = useState<UsageClaudeCode | null>(null);
  const [charge, setCharge] = useState(false);
  const [erreur, setErreur] = useState(false);
  // Le lundi de référence est celui de la première réponse : la semaine en cours.
  const [courante, setCourante] = useState<string | null>(null);

  useEffect(() => {
    let perimee = false;
    setCharge(true);
    api.usageClaudeCode(courante && recul > 0 ? ajouterJours(courante, -7 * recul) : undefined).then(
      (u) => {
        if (perimee) return;
        setUsage(u);
        if (recul === 0) setCourante(u.debut);
        setErreur(false);
        setCharge(false);
      },
      () => {
        if (perimee) return;
        setErreur(true);
        setCharge(false);
      },
    );
    return () => {
      perimee = true;
    };
  }, [api, recul, courante]);

  // API plus ancienne, ou collecteur jamais lancé et rien à montrer : la carte ne prend pas de place.
  if (!usage) {
    return erreur ? null : (
      <Card>
        <CardContent className="text-muted-foreground flex items-center gap-2 text-sm">
          <Loader2 className="size-4 animate-spin" /> Lecture de l'usage de Claude Code…
        </CardContent>
      </Card>
    );
  }
  const vide = usage.total_min === 0;
  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Terminal className="text-muted-foreground size-4" /> Claude Code
        </CardTitle>
        <CardDescription>
          {recul === 0 ? 'Cette semaine' : `Semaine du ${formaterDateCourte(usage.debut).replace(/^\S+\s/, '')}`} · temps où une conversation avançait, tous comptes confondus.
        </CardDescription>
        <CardAction>
          <NavSemaines recul={recul} surRecul={setRecul} peutReculer={usage.precedente_consultable} charge={charge} sujet="Claude Code" />
        </CardAction>
      </CardHeader>
      <CardContent className={cn('grid gap-5', charge && 'opacity-60')}>
        {erreur ? <p className="text-avertissement text-xs">Cette semaine n'a pas pu être lue.</p> : null}
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-3xl font-semibold tracking-tight tabular-nums" data-testid="usage-total">
            {formaterDuree(usage.total_min)}
          </span>
          <span className="text-muted-foreground text-sm">
            {vide ? 'aucune activité reçue du PC' : `${usage.messages} ${usage.messages > 1 ? 'messages écrits' : 'message écrit'}`}
          </span>
        </div>
        {vide ? null : (
          <>
            <Semaine usage={usage} />
            <div className="grid gap-5 md:grid-cols-2">
              <Repartition titre="Par dossier" lignes={usage.par_dossier} total={usage.total_min} />
              {usage.par_profil.length > 1 ? <Repartition titre="Par compte" lignes={usage.par_profil} total={usage.total_min} /> : null}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
