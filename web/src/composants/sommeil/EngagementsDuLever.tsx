import { useEffect, useState } from 'react';

import type { EngagementAuCalendrier, ReponseEngagements, ReponseStatut } from '@/api/contrat';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FenetreGeste } from '@/composants/engagements/FenetreGeste';
import { useFocus } from '@/hooks/useFocus';
import type { Geste } from '@/lib/gestesEngagements';
import { dateLocale, formaterHeure } from '@/lib/temps';

/**
 * 13/12 (« faudrait qu'on puisse aussi décaler un engagement dans sommeil […] si jamais je veux me
 * coucher plus tard que ce qui est prévu ») : les engagements à heure fixe du jour du prochain
 * lever, avec les mêmes gestes que la page Engagements (changer l'heure, retirer). Le lever suit,
 * donc le coucher aussi ; l'API reste juge du prix et de la raison.
 */
export function EngagementsDuLever({ statut }: { statut: ReponseStatut }) {
  const { api } = useFocus();
  const j = statut.journee;
  const jour = dateLocale(Date.parse(j.leverSuivant), j.fuseau);
  const mois = jour.slice(0, 7);
  const [reponse, setReponse] = useState<ReponseEngagements | null>(null);
  const [geste, setGeste] = useState<Geste | null>(null);
  // Relu quand le lever change : un geste fait ici ou ailleurs a pu changer la liste.
  useEffect(() => {
    let perimee = false;
    api.engagements(mois).then(
      (r) => {
        if (!perimee) setReponse(r);
      },
      () => {
        /* sans la liste, la page Engagements reste le chemin */
      },
    );
    return () => {
      perimee = true;
    };
  }, [api, mois, j.leverSuivant]);

  const duJour = reponse?.jours.find((d) => d.date === jour);
  const aHeure = (duJour?.engagements ?? [])
    .filter((e): e is EngagementAuCalendrier & { heure: string } => e.heure !== null && e.etat !== 'saute_declare')
    .sort((a, b) => Date.parse(a.heure) - Date.parse(b.heure));
  if (!duJour?.modifiable || aHeure.length === 0) return null;
  const reveils = new Map((statut.engagements_demain ?? []).map((e) => [e.id, e.reveil]));

  return (
    <section aria-label="Ce qui fixe le lever" className="grid gap-2 border-t pt-4">
      <h3 className="text-muted-foreground text-xs font-medium">Ce qui fixe le lever</h3>
      <ul className="grid gap-2">
        {aHeure.map((e) => {
          const reveil = reveils.get(e.id);
          return (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
              <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <span className="font-medium">{e.nom}</span>
                <span className="text-muted-foreground tabular-nums">
                  {formaterHeure(e.heure, j.fuseau)}
                  {reveil ? ` · réveil ${formaterHeure(reveil, j.fuseau)}` : ''}
                </span>
                {reveil === j.leverSuivant ? <Badge variant="outline">fixe le lever</Badge> : null}
              </p>
              <span className="flex gap-1.5">
                <Button type="button" size="sm" variant="outline" onClick={() => setGeste({ type: 'changer_heure', date: jour, engagement: e })}>
                  Décaler
                </Button>
                <Button type="button" size="sm" variant="ghost" className="text-muted-foreground" onClick={() => setGeste({ type: 'retirer', date: jour, engagement: e })}>
                  Retirer
                </Button>
              </span>
            </li>
          );
        })}
      </ul>
      <FenetreGeste geste={geste} catalogue={reponse?.catalogue ?? []} fuseau={j.fuseau} aujourdhui={reponse?.aujourdhui ?? ''} surTermine={() => setGeste(null)} />
    </section>
  );
}
