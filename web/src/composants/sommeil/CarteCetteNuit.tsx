import { AlarmClock, BedDouble, CalendarClock, Eye, ShieldAlert } from 'lucide-react';
import { useState } from 'react';

import type { ReponseStatut } from '@/api/contrat';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { JeVaisDormir } from '@/composants/actions/JeVaisDormir';
import { ChangerCoucher } from '@/composants/sommeil/ChangerCoucher';
import { EngagementsDuLever } from '@/composants/sommeil/EngagementsDuLever';
import { RenoncerCoucher } from '@/composants/sommeil/RenoncerCoucher';
import { nomDuMode, phraseSommeilPerdu, sommeilPerduMin } from '@/lib/nuit';
import { lignesOuverture } from '@/lib/soiree';
import { formaterDuree, formaterEcart, formaterHeure } from '@/lib/temps';
import { phrase } from '@/lib/texte';

function Fait({ titre, valeur, detail }: { titre: string; valeur: string; detail?: React.ReactNode }) {
  return (
    <div className="grid content-start gap-0.5">
      <dt className="text-muted-foreground text-xs font-medium">{titre}</dt>
      <dd className="text-2xl font-semibold tracking-tight tabular-nums">{valeur}</dd>
      {detail ? <dd className="text-muted-foreground text-xs">{detail}</dd> : null}
    </div>
  );
}

/**
 * Page Sommeil (spec §3) : ce soir, et tout ce qui change l'heure du coucher. Ce qui est proposé
 * suit l'API (`phase`, `actions`) : rien n'est déduit ici de l'heure.
 */
export function CarteCetteNuit({ statut, maintenant }: { statut: ReponseStatut; maintenant: number }) {
  const [dormir, setDormir] = useState(false);
  const [changer, setChanger] = useState(false);
  const [renoncer, setRenoncer] = useState(false);
  const [lever, setLever] = useState(false);
  // L'engagement de demain dont le réveil est le lever : c'est lui qu'on décale pour dormir plus tard.
  const fixeLeLever = (statut.engagements_demain ?? []).find((e) => e.reveil === statut.journee.leverSuivant);
  const j = statut.journee;
  const actions = statut.actions;
  const phase = statut.phase;
  const sansCoucher = phase === 'sans_coucher';
  const decaler = actions?.decaler_coucher;
  const mode = actions?.sous_plancher;
  const nomMode = nomDuMode(mode?.plancher_min);
  const prevuMin = (statut.objectif_sommeil_min ?? 480) - j.detteNuitMin;
  const ouverture = lignesOuverture(statut.soiree, j.fuseau)[0];

  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle>{phase === 'nuit' || sansCoucher ? 'Cette nuit' : 'Ce soir'}</CardTitle>
        <CardDescription>
          {sansCoucher ? `${nomMode} : plus de coucher cette nuit.` : phase === 'nuit' ? 'La nuit a commencé.' : 'Le coucher, le lever et ce qui les change.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        {sansCoucher ? (
          <div className="border-destructive/30 bg-destructive/5 grid gap-1 rounded-lg border p-3">
            <p className="flex items-center gap-2 text-sm font-medium">
              <Eye className="text-destructive size-4 shrink-0" />
              <span data-testid="sommeil-perdu">{phraseSommeilPerdu(sommeilPerduMin(j, maintenant))}</span>
            </p>
            <p className="text-muted-foreground text-xs">
              Coucher levé à {j.sousPlancherDepuis ? formaterHeure(j.sousPlancherDepuis, j.fuseau) : '—'}. « Je vais dormir » met fin au mode et arrête le compteur.
            </p>
          </div>
        ) : null}

        <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4">
          <Fait
            titre="Coucher"
            valeur={sansCoucher ? 'Aucun' : formaterHeure(j.coucherApplique, j.fuseau)}
            detail={
              sansCoucher ? (
                `prévu ${formaterHeure(j.coucherPrevu, j.fuseau)}`
              ) : j.coucherApplique !== j.coucherPrevu ? (
                <span className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="outline">décalé</Badge> prévu {formaterHeure(j.coucherPrevu, j.fuseau)}
                </span>
              ) : Date.parse(j.coucherApplique) > maintenant ? (
                formaterEcart(Date.parse(j.coucherApplique) - maintenant)
              ) : (
                'nuit en cours'
              )
            }
          />
          <Fait
            titre="Lever"
            valeur={formaterHeure(j.leverSuivant, j.fuseau)}
            detail={`${formaterEcart(Date.parse(j.leverSuivant) - maintenant)}${fixeLeLever ? ` · ${fixeLeLever.nom}` : ''}`}
          />
          {sansCoucher ? null : (
            <Fait
              titre="Ouverture de la soirée"
              valeur={formaterHeure(j.ouverture, j.fuseau)}
              detail={ouverture ? ouverture.avancement : j.prixDuReportMin > 0 ? `+${formaterDuree(j.prixDuReportMin)} de report` : undefined}
            />
          )}
          <Fait
            titre="Sommeil prévu"
            valeur={formaterDuree(Math.max(0, prevuMin))}
            detail={sansCoucher ? 'tant que le mode dure' : j.detteNuitMin > 0 ? `${formaterDuree(j.detteNuitMin)} de moins que l’objectif` : 'objectif tenu'}
          />
        </dl>

        {!actions ? (
          <p className="text-muted-foreground rounded-lg border border-dashed p-3 text-sm">Actions indisponibles : l'API doit être mise à jour.</p>
        ) : (
          <div className="grid gap-2">
            <div className="flex flex-wrap gap-2">
              {actions.je_vais_dormir.disponible ? (
                <Button size="lg" className="bg-mode-nuit hover:bg-mode-nuit/90 gap-2 text-white" onClick={() => setDormir(true)}>
                  <BedDouble className="size-5" />
                  Je vais dormir
                </Button>
              ) : null}
              {decaler && !sansCoucher ? (
                <Button size="lg" variant="outline" className="gap-2" disabled={decaler.mode === 'indisponible'} onClick={() => setChanger(true)}>
                  <CalendarClock className="size-5" />
                  {decaler.mode === 'verrou' ? 'Reculer le coucher' : "Changer l'heure du coucher"}
                  {decaler.mode === 'decision_de_nuit' || decaler.mode === 'verrou' ? (
                    <Badge variant="outline" className="text-avertissement border-avertissement/40">
                      <ShieldAlert /> {decaler.mode === 'verrou' ? 'après le verrou' : 'décision de nuit'}
                    </Badge>
                  ) : null}
                </Button>
              ) : null}
              {fixeLeLever && !sansCoucher ? (
                <Button size="lg" variant="outline" className="gap-2" onClick={() => setLever(true)}>
                  <AlarmClock className="size-5" />
                  Changer le lever
                </Button>
              ) : null}
              {mode && !mode.en_cours ? (
                <Button size="lg" variant="ghost" className="text-muted-foreground gap-2" disabled={!mode.disponible} onClick={() => setRenoncer(true)}>
                  <Eye className="size-5" />
                  {nomMode}…
                </Button>
              ) : null}
            </div>
            {decaler && !sansCoucher && decaler.mode !== 'raison' && decaler.motif ? <p className="text-muted-foreground text-xs">{phrase(decaler.motif)}.</p> : null}
            {mode && !mode.en_cours && !mode.disponible && mode.motif ? (
              <p className="text-muted-foreground text-xs">
                {nomMode} : {mode.motif}.
              </p>
            ) : null}
            {!actions.je_vais_dormir.disponible && actions.je_vais_dormir.motif && phase !== 'nuit' ? (
              <p className="text-muted-foreground text-xs">{phrase(actions.je_vais_dormir.motif)}.</p>
            ) : null}
          </div>
        )}
      </CardContent>
      <EngagementsDuLever statut={statut} ouverte={lever} surChangement={setLever} />
      <JeVaisDormir ouverte={dormir} surChangement={setDormir} />
      <ChangerCoucher ouverte={changer} surChangement={setChanger} surRenoncer={() => setRenoncer(true)} />
      <RenoncerCoucher ouverte={renoncer} surChangement={setRenoncer} />
    </Card>
  );
}
