import { Hourglass, Layers, Lock, Plus, Search, Timer } from 'lucide-react';
import { useState } from 'react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { CarteSession } from '@/composants/CarteSession';
import { EnTeteEcran } from '@/composants/EnTeteEcran';
import { FenetreAdaptative } from '@/composants/FenetreAdaptative';
import { Indicateur } from '@/composants/statut/Indicateur';
import { OuvrirSession } from '@/composants/OuvrirSession';
import { CarteClaudeCode } from '@/composants/sessions/CarteClaudeCode';
import { Historique } from '@/composants/sessions/Historique';
import type { ReponseStatut } from '@/api/contrat';
import { useHeureServeur, useStatut } from '@/hooks/useFocus';
import { motifsSansSession } from '@/lib/appareils';
import { infoMode, raisonLisible } from '@/lib/modes';
import { appareilPrincipal } from '@/lib/parcours';
import { formaterDuree, formaterHeureRelative } from '@/lib/temps';

/** Pourquoi aucune session ne peut s'ouvrir (null si un appareil le peut), avec le motif de chaque appareil. */
export function motifSessionsInterdites(
  statut: ReponseStatut,
  maintenant: number,
): { titre: string; detail: string | null; motifs: string[] } | null {
  if (statut.appareils.some((a) => a.session_possible)) return null;
  const principal = appareilPrincipal(statut);
  // Quand le titre dit déjà le mode, les motifs identiques à celui de l'appareil principal sont omis.
  const motifs = motifsSansSession(statut.appareils, principal?.session_motif ?? null);
  // Une heure de fin n'est affichée que si elle est certaine (`jusqua` suppose les faits constants).
  const fin = principal?.sortie ? (principal.sortie.certaine ? principal.sortie.au_plus_tard : null) : principal?.jusqua;
  const jusqua = fin ? ` jusqu'à ${formaterHeureRelative(fin, statut.journee.fuseau, maintenant)}` : '';
  if (statut.phase === 'nuit' || principal?.mode === 'NIGHT_LOCK') {
    return { titre: `Sessions interdites pendant la nuit,${jusqua}`.replace(/,$/, ''), detail: 'Aucune app ne peut être débloquée avant le lever.', motifs };
  }
  if (principal?.sessions === 'interdites') {
    const detail = principal.sortie && !principal.sortie.certaine ? `Se termine ${principal.sortie.texte}.` : raisonLisible(principal.raison);
    return { titre: `Sessions interdites en mode ${infoMode(principal.mode).libelle}${jusqua}`, detail, motifs };
  }
  return { titre: 'Aucune session possible en ce moment', detail: null, motifs: motifsSansSession(statut.appareils) };
}

export function EcranSessions() {
  const statut = useStatut();
  const maintenant = useHeureServeur();
  const { sessions, sessions_du_jour: cumul } = statut;
  const [ouverture, setOuverture] = useState(false);
  // 12/12 : recherche rapide, si la configuration la prévoit (quota du jour, sans tâche, sur PC).
  const [recherche, setRecherche] = useState(false);
  const quota = cumul?.recherche_rapide;
  const rechercheEnCours = sessions.some((s) => s.type === 'recherche_rapide');
  const pcPossible = statut.appareils.some((a) => a.session_possible && a.type !== 'iphone');
  const motifRecherche = !quota
    ? null
    : rechercheEnCours
      ? 'une recherche rapide est déjà en cours'
      : quota.reste_s <= 0
        ? `les ${formaterDuree(quota.quota_min)} du jour sont utilisées`
        : !pcPossible
          ? 'aucun PC ne permet une session en ce moment'
          : null;
  const interdites = motifSessionsInterdites(statut, maintenant);
  const autorisees = interdites === null;
  const restantMin = cumul ? Math.max(0, cumul.plafond_min - cumul.cumul_min) : null;

  return (
    <div className="grid gap-6">
      <EnTeteEcran
        titre="Sessions"
        description="Débloquer des apps pour une tâche du jour. Une question vient vérifier que la tâche avance."
        action={
          <div className="flex flex-wrap items-center justify-end gap-2">
            {quota ? (
              <Button variant="outline" onClick={() => setRecherche(true)} disabled={motifRecherche !== null} title={motifRecherche ?? undefined}>
                <Search /> Recherche rapide
                <span className="text-muted-foreground tabular-nums">{formaterDuree(Math.floor(quota.reste_s / 60))}</span>
              </Button>
            ) : null}
            <Button onClick={() => setOuverture(true)} disabled={!autorisees}>
              <Plus /> Ouvrir une session
            </Button>
          </div>
        }
      />

      {interdites ? (
        <Alert className="border-mode-nuit/40">
          <Lock />
          <AlertTitle className="line-clamp-none">{interdites.titre}</AlertTitle>
          <AlertDescription>
            {interdites.detail ? <p>{interdites.detail}</p> : null}
            <ul className="list-disc pl-4">
              {interdites.motifs.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
        <div className="col-span-2 lg:col-span-1">
          <Indicateur
            titre="Cumul du jour"
            icone={Hourglass}
            valeur={cumul ? formaterDuree(cumul.cumul_min) : 'non disponible'}
            pied={
              cumul ? (
                <div className="grid w-full gap-1.5">
                  <Progress value={Math.min(100, (cumul.cumul_min / cumul.plafond_min) * 100)} aria-label="Cumul des sessions du jour" />
                  <span>plafond {formaterDuree(cumul.plafond_min)}</span>
                </div>
              ) : undefined
            }
          />
        </div>
        <Indicateur titre="Ouvertes" icone={Layers} valeur={sessions.length} pied={sessions.length === 0 ? 'aucune en cours' : 'en cours'} />
        <Indicateur titre="Reste aujourd'hui" icone={Timer} valeur={restantMin === null ? '—' : formaterDuree(restantMin)} pied="avant le plafond" />
      </div>

      {sessions.length === 0 ? (
        <Card className="border-dashed shadow-none">
          <CardContent className="grid justify-items-center gap-3 py-8 text-center">
            <span className="bg-muted flex size-12 items-center justify-center rounded-full">
              <Layers className="text-muted-foreground size-5" />
            </span>
            <div className="grid gap-1">
              <p className="font-medium">Aucune session ouverte.</p>
              <p className="text-muted-foreground text-sm">Les apps bloquées le restent jusqu'à la prochaine session.</p>
            </div>
            {autorisees ? (
              <Button variant="outline" onClick={() => setOuverture(true)}>
                <Plus /> Ouvrir une session
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {sessions.map((s) => (
            <CarteSession key={s.id} session={s} />
          ))}
        </div>
      )}

      {/* Relu quand une session s'ouvre ou se ferme. */}
      <Historique cle={sessions.map((s) => s.id).join(',')} />
      <CarteClaudeCode />

      <FenetreAdaptative
        ouverte={ouverture}
        surChangement={setOuverture}
        titre="Ouvrir une session"
        description="Choisissez la tâche et les apps à débloquer."
      >
        {ouverture ? <OuvrirSession surTermine={() => setOuverture(false)} /> : null}
      </FenetreAdaptative>
      <FenetreAdaptative
        ouverte={recherche}
        surChangement={setRecherche}
        titre="Recherche rapide"
        description={
          quota
            ? `Sans tâche, sur le quota du jour : il reste ${formaterDuree(Math.floor(quota.reste_s / 60))} sur ${formaterDuree(quota.quota_min)}. « J'ai fini » arrête le compteur.`
            : undefined
        }
      >
        {recherche ? <OuvrirSession recherche surTermine={() => setRecherche(false)} /> : null}
      </FenetreAdaptative>
    </div>
  );
}
