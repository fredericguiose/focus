import { History, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import type { ReponseHistorique, SessionPassee } from '@/api/contrat';
import { type ErreurFocus, versErreurFocus } from '@/api/erreur';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ErreurAffichee } from '@/composants/ErreurAffichee';
import { useFocus, useStatut } from '@/hooks/useFocus';
import { formaterDateCourte, formaterDuree, formaterHeure } from '@/lib/temps';

const JOURS_COURT = 7;
const JOURS_LONG = 30;

const FINS: Record<NonNullable<SessionPassee['motif_fin']>, string> = {
  fermee: 'fermée',
  arretee: 'arrêtée à la question',
  sans_reponse: 'sans réponse à la question',
  tache_terminee: 'tâche terminée',
  mode_interdit: 'fermée par le mode',
  plafond_atteint: 'temps du jour écoulé',
};

/** « Aujourd'hui », « Hier », sinon « mar. 3 nov. ». */
export function nomDuJour(date: string, aujourdhui: string): string {
  if (date === aujourdhui) return "Aujourd'hui";
  const veille = new Date(Date.parse(`${aujourdhui}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  return date === veille ? 'Hier' : formaterDateCourte(date);
}

/** « Claude, YouTube », ou « ChatGPT, Gemini, Claude et 19 autres » : une session peut ouvrir des groupes entiers. */
export function resumeDesApps(apps: SessionPassee['apps'], visibles = 3): string {
  const noms = apps.map((a) => a.nom);
  if (noms.length <= visibles + 1) return noms.join(', ');
  return `${noms.slice(0, visibles).join(', ')} et ${noms.length - visibles} autres`;
}

function Ligne({ session: s, fuseau }: { session: SessionPassee; fuseau: string }) {
  return (
    <li className="grid gap-0.5 py-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <span className="min-w-0 font-medium text-pretty">{s.tache?.nom ?? 'Recherche rapide'}</span>
        <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
          {formaterHeure(s.ouverte_le, fuseau)} → {s.fermee_le ? formaterHeure(s.fermee_le, fuseau) : 'en cours'} · {formaterDuree(s.duree_min)}
        </span>
      </div>
      <div className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <span title={s.apps.map((a) => a.nom).join(', ')}>{resumeDesApps(s.apps)}</span>
        {s.motif_fin && s.motif_fin !== 'fermee' ? <Badge variant="outline">{FINS[s.motif_fin]}</Badge> : null}
      </div>
      {s.raison ? <p className="text-sm text-pretty">« {s.raison} »</p> : null}
    </li>
  );
}

/**
 * Page Sessions (spec des écrans §4) : l'historique par jour, avec la raison donnée à
 * l'ouverture. Sept jours d'abord ; le mois sur demande. `cle` change quand une session s'ouvre ou
 * se ferme : la liste se relit.
 */
export function Historique({ cle }: { cle: string }) {
  const { api } = useFocus();
  const statut = useStatut();
  const [jours, setJours] = useState(JOURS_COURT);
  const [historique, setHistorique] = useState<ReponseHistorique | null>(null);
  const [erreur, setErreur] = useState<ErreurFocus | null>(null);
  const [charge, setCharge] = useState(false);

  const lire = useCallback(async () => {
    setCharge(true);
    try {
      setHistorique(await api.historiqueSessions(jours));
      setErreur(null);
    } catch (e) {
      setErreur(versErreurFocus(e));
    } finally {
      setCharge(false);
    }
  }, [api, jours]);

  useEffect(() => {
    void lire();
  }, [lire, cle]);

  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <History className="text-muted-foreground size-4" /> Historique
        </CardTitle>
        <CardDescription>{jours === JOURS_COURT ? 'Les 7 derniers jours.' : 'Les 30 derniers jours.'}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <ErreurAffichee erreur={erreur} />
        {historique === null && !erreur ? (
          <p className="text-muted-foreground flex items-center gap-2 text-sm">
            <Loader2 className="size-4 animate-spin" /> Lecture de l'historique…
          </p>
        ) : null}
        {historique && historique.jours.length === 0 ? <p className="text-muted-foreground text-sm">Aucune session sur cette période.</p> : null}
        {historique?.jours.map((j) => (
          <section key={j.date} aria-label={nomDuJour(j.date, statut.aujourdhui ?? statut.journee.date)} className="grid gap-1">
            <h3 className="flex items-baseline justify-between gap-2 border-b pb-1.5 text-sm font-medium">
              {nomDuJour(j.date, statut.aujourdhui ?? statut.journee.date)}
              <span className="text-muted-foreground text-xs tabular-nums">{formaterDuree(j.total_min)}</span>
            </h3>
            <ul className="divide-y">
              {j.sessions.map((s) => (
                <Ligne key={s.id} session={s} fuseau={historique.fuseau} />
              ))}
            </ul>
          </section>
        ))}
        {historique && jours === JOURS_COURT ? (
          <Button variant="ghost" size="sm" className="text-muted-foreground justify-self-start" disabled={charge} onClick={() => setJours(JOURS_LONG)}>
            Voir les 30 derniers jours
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}
