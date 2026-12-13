import { ShieldAlert } from 'lucide-react';

import type { ReponseStatut } from '@/api/contrat';
import { Badge } from '@/components/ui/badge';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { nomDuMode } from '@/lib/nuit';
import { formaterDateCourte, formaterHeure } from '@/lib/temps';

/** Page Sommeil (spec §3) : les reports du coucher de la semaine, chacun avec sa raison. */
export function CarteReports({ statut }: { statut: ReponseStatut }) {
  const semaine = statut.reports_coucher_semaine;
  if (!semaine) return null;
  const fuseau = statut.journee.fuseau;
  const nomMode = nomDuMode(statut.actions?.sous_plancher?.plancher_min);
  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle>Reports du coucher</CardTitle>
        <CardDescription>Cette semaine, du dimanche soir au samedi soir.</CardDescription>
        <CardAction>
          <span className="text-2xl font-semibold tabular-nums">{semaine.nombre}</span>
        </CardAction>
      </CardHeader>
      <CardContent className="grid gap-3">
        {semaine.alerte ? (
          <Badge variant="outline" className="text-avertissement border-avertissement/40 justify-self-start">
            <ShieldAlert /> plus de 2 : à relire au bilan
          </Badge>
        ) : null}
        {semaine.reports.length === 0 ? (
          <p className="text-muted-foreground text-sm">Aucun report cette semaine.</p>
        ) : (
          <ul className="grid gap-3">
            {semaine.reports.map((r) => (
              <li key={`${r.nuit}|${r.le}`} className="grid gap-0.5 text-sm">
                <span className="font-medium tabular-nums">
                  {formaterDateCourte(r.nuit)} ·{' '}
                  {r.sans_coucher
                    ? `coucher levé à ${formaterHeure(r.le, fuseau)} (${nomMode})`
                    : `${formaterHeure(r.avant, fuseau)} → ${formaterHeure(r.apres, fuseau)}`}
                </span>
                {r.engagement ? (
                  <span className="text-muted-foreground text-xs first-letter:uppercase">
                    {r.engagement} {r.geste === 'retire' ? 'retiré' : 'décalé'} le lendemain
                  </span>
                ) : null}
                {r.raison ? <span className="text-muted-foreground text-pretty">{r.raison}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
