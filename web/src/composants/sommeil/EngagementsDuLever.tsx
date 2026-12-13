import { useEffect, useState } from 'react';

import type { EngagementAuCalendrier, ReponseEngagements, ReponseStatut } from '@/api/contrat';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FenetreGeste } from '@/composants/engagements/FenetreGeste';
import { FenetreAdaptative } from '@/composants/FenetreAdaptative';
import { useFocus } from '@/hooks/useFocus';
import type { Geste } from '@/lib/gestesEngagements';
import { dateLocale, formaterDate, formaterHeure } from '@/lib/temps';

/**
 * 13/12 (« faudrait qu'on puisse aussi décaler un engagement dans sommeil […] si jamais je veux me
 * coucher plus tard que ce qui est prévu ») : les engagements à heure fixe du jour du prochain
 * lever, avec les mêmes gestes que la page Engagements (changer l'heure, retirer). Le lever suit,
 * donc le coucher aussi ; l'API reste juge du prix et de la raison. Dans une fenêtre, ouverte par
 * « Changer le lever » : la carte ne porte pas la liste (« si j'ai bcp d'engagement ça fait moche »).
 */
export function EngagementsDuLever({ statut, ouverte, surChangement }: { statut: ReponseStatut; ouverte: boolean; surChangement: (ouverte: boolean) => void }) {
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
  const aHeure = (duJour?.modifiable ? duJour.engagements : [])
    .filter((e): e is EngagementAuCalendrier & { heure: string } => e.heure !== null && e.etat !== 'saute_declare')
    .sort((a, b) => Date.parse(a.heure) - Date.parse(b.heure));
  const reveils = new Map((statut.engagements_demain ?? []).map((e) => [e.id, e.reveil]));

  const fixe = aHeure.find((e) => reveils.get(e.id) === j.leverSuivant);
  const choisir = (g: Geste) => {
    // Une fenêtre à la fois : la liste se ferme, celle du geste s'ouvre.
    surChangement(false);
    setGeste(g);
  };

  return (
    <>
      <FenetreAdaptative
        etroite
        ouverte={ouverte}
        surChangement={surChangement}
        titre="Changer le lever"
        description={`${formaterDate(jour)} : le lever suit l'engagement le plus tôt. Le décaler ou le retirer déplace le lever, donc le coucher.`}
      >
        <ul className="grid gap-1" aria-label="Ce qui fixe le lever">
          {aHeure.map((e) => {
            const reveil = reveils.get(e.id);
            return (
              <li key={e.id} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                <span className="grid min-w-0 gap-0.5">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
                    {e.nom}
                    {e === fixe ? <Badge variant="outline">fixe le lever</Badge> : null}
                  </span>
                  <span className="text-muted-foreground text-xs tabular-nums">
                    {formaterHeure(e.heure, j.fuseau)}
                    {reveil ? ` · réveil ${formaterHeure(reveil, j.fuseau)}` : ''}
                  </span>
                </span>
                <span className="flex shrink-0 gap-1.5">
                  <Button type="button" size="sm" variant="outline" onClick={() => choisir({ type: 'changer_heure', date: jour, engagement: e })}>
                    Décaler
                  </Button>
                  <Button type="button" size="sm" variant="ghost" className="text-muted-foreground" onClick={() => choisir({ type: 'retirer', date: jour, engagement: e })}>
                    Retirer
                  </Button>
                </span>
              </li>
            );
          })}
        </ul>
      </FenetreAdaptative>
      <FenetreGeste geste={geste} catalogue={reponse?.catalogue ?? []} fuseau={j.fuseau} aujourdhui={reponse?.aujourdhui ?? ''} surTermine={() => setGeste(null)} />
    </>
  );
}
