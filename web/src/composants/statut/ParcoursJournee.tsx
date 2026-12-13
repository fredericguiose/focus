import { AlarmClock, Route } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { ConditionParcours, EtapeParcours, ReponseStatut, SoireeStatut } from '@/api/contrat';
import { ICONES_FAMILLE } from '@/composants/statut/CarteMode';
import { libelleAppareil } from '@/lib/appareils';
import { type FamilleMode, infoMode, STYLES_FAMILLE } from '@/lib/modes';
import { appareilPrincipal, type EtapeJour, etapesDuJour } from '@/lib/parcours';
import { etatCondition, STYLES_ETAT } from '@/lib/etats';
import { formaterHeure, formaterHeureRelative } from '@/lib/temps';
import { cn } from '@/lib/utils';

// Classes écrites en entier pour Tailwind.
const ANNEAU: Record<FamilleMode, string> = {
  nuit: 'ring-mode-nuit/20',
  matin: 'ring-mode-matin/20',
  travail: 'ring-mode-travail/20',
  soiree: 'ring-mode-soiree/20',
  veille: 'ring-destructive/20',
  inconnu: 'ring-mode-inconnu/20',
};

const INTRO: Record<EtapeParcours['logique'], string | null> = {
  tous: 'Il faut :',
  un_parmi: "Il suffit d'un seul :",
  pas: "Se lève quand c'est fait :",
  simple: null,
};

/** Une ligne = un fait et son état, avec la règle de couleurs commune (lib/etats). */
function Condition({ c }: { c: ConditionParcours }) {
  const etat = etatCondition(c);
  const { Icone, couleur, texte } = STYLES_ETAT[etat];
  return (
    <li className="flex items-start gap-2">
      <Icone className={cn('mt-0.5 size-4 shrink-0', couleur)} aria-hidden />
      <span className="min-w-0">
        <span>{c.libelle}</span>
        <span className="sr-only"> : {texte}</span>
        {c.detail ? <span className={cn('block text-xs', etat === 'a_faire' ? 'text-avertissement font-medium' : 'text-muted-foreground')}>{c.detail}</span> : null}
      </span>
    </li>
  );
}

/**
 * 13/12 (« c'est pas clair […] le parcours comment tu le présentes ») : la soirée libre s'ouvre à
 * une heure qui avance avec ce qui est fait. Une ligne par compteur (tâches, retards), avec l'heure
 * qu'il donne maintenant et celle qu'il donnerait une fois fini ; la plus tardive des deux compte.
 */
function OuvertureSoiree({ soiree, fuseau, reportMin }: { soiree: SoireeStatut; fuseau: string; reportMin: number }) {
  const h = (t: string) => formaterHeure(t, fuseau);
  const plusieurs = soiree.prorata.length > 1;
  return (
    <div className="mt-1.5 grid gap-1.5 text-sm" data-testid="ouverture-soiree">
      <span className="text-muted-foreground text-xs">Plus tu en fais, plus elle ouvre tôt :</span>
      <ul className="grid gap-1.5">
        {soiree.prorata.map((p) => {
          const fini = p.total === 0 || p.faites === p.total;
          const quoi = p.taches === 'retards' ? 'Retards rattrapés' : 'Tâches P1/P2 faites';
          const { Icone, couleur } = STYLES_ETAT[fini ? 'fait' : 'a_faire'];
          return (
            <li key={p.taches} className="flex items-start gap-2">
              <Icone className={cn('mt-0.5 size-4 shrink-0', couleur)} aria-hidden />
              <span className="min-w-0">
                <span>
                  {quoi} : <span className="font-medium tabular-nums">{p.total === 0 ? 'rien à faire' : `${p.faites}/${p.total}`}</span>
                </span>
                <span className="text-muted-foreground block text-xs tabular-nums">
                  {fini || p.ouverture === p.si_tout_fait ? `ouvre à ${h(p.ouverture)}` : `ouvre à ${h(p.ouverture)} pour l'instant · à ${h(p.si_tout_fait)} si tout est fait`}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
      {plusieurs ? <span className="text-muted-foreground text-xs">C'est l'heure la plus tardive des deux qui compte.</span> : null}
      {reportMin > 0 ? <span className="text-avertissement text-xs">Dont +{reportMin} min de report du coucher.</span> : null}
    </div>
  );
}

function Pastille({ etape }: { etape: EtapeJour }) {
  if (etape.genre === 'repere') {
    return (
      <span className="bg-muted text-muted-foreground flex size-8 items-center justify-center rounded-full border">
        <AlarmClock className="size-4" />
      </span>
    );
  }
  const famille = infoMode(etape.etape.mode).famille;
  const Icone = ICONES_FAMILLE[famille];
  const styles = STYLES_FAMILLE[famille];
  return (
    <span
      className={cn(
        'flex size-8 items-center justify-center rounded-full',
        etape.etat === 'active' ? cn(styles.fond, 'text-white shadow-sm ring-4', ANNEAU[famille]) : cn(styles.doux, styles.texte),
      )}
    >
      <Icone className="size-4" />
    </span>
  );
}

function Etape({ etape, fuseau, maintenant, derniere, soiree, reportMin }: { etape: EtapeJour; fuseau: string; maintenant: number; derniere: boolean; soiree: SoireeStatut | undefined; reportMin: number }) {
  const active = etape.etat === 'active';
  const heure = etape.genre === 'repere' ? etape.heure : etape.heureFixe;
  const nom = etape.genre === 'repere' ? etape.libelle : etape.etape.nom || infoMode(etape.etape.mode).libelle;
  const styles = etape.genre === 'mode' ? STYLES_FAMILLE[infoMode(etape.etape.mode).famille] : null;
  // Une étape passée ne détaille plus rien : ses conditions ne sont plus des choses à faire.
  const detaillee = etape.genre === 'mode' && etape.heureFixe === null && etape.etat !== 'franchie';
  const toutes = detaillee ? etape.etape.conditions : [];
  // Un verrou (il tient tant qu'un fait n'est pas fait) se lit par ses sorties : le fait attendu,
  // l'heure où il tombe de lui-même, et le retrait de l'engagement s'il le lève (`planning_du`).
  const verrou = toutes.some((c) => c.niee);
  const retraitPossible = verrou && toutes.some((c) => c.type === 'planning_du');
  const conditions = toutes
    .filter((c) => c.type !== 'planning_du')
    .map((c) => (verrou && c.type === 'heure' ? { ...c, libelle: c.libelle.replace(/^Avant /, 'Ou tombe de lui-même à ') } : c));
  const intro = !detaillee ? null : verrou ? "Se lève quand c'est fait :" : INTRO[etape.etape.logique];
  const seulementToujours = conditions.length > 0 && conditions.every((c) => c.type === 'toujours');
  // La soirée au prorata a sa propre présentation : l'heure à droite, ses compteurs dessous.
  const ouverture = detaillee && etape.genre === 'mode' && infoMode(etape.etape.mode).famille === 'soiree' && soiree && soiree.prorata.length > 0 ? soiree : null;
  const heureAffichee = heure ?? (ouverture && etape.etat !== 'active' ? ouverture.ouverture : null);

  return (
    <li className={cn('relative grid grid-cols-[2rem_1fr] gap-x-3', etape.etat === 'franchie' && 'opacity-55')} aria-current={active ? 'step' : undefined}>
      <div className="flex flex-col items-center">
        <Pastille etape={etape} />
        {!derniere ? <span className="bg-border my-1 w-px flex-1" aria-hidden /> : null}
      </div>
      <div className={cn('min-w-0', derniere ? 'pb-0' : 'pb-4')}>
        <div className={cn('rounded-lg', active && styles ? cn('border px-3 py-2.5', styles.bordure, styles.doux) : 'pt-1')}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className={cn('font-semibold', active && styles?.texte)}>{nom}</span>
              {active ? (
                <Badge className={cn('text-white', styles?.fond)}>en cours</Badge>
              ) : etape.etat === 'franchie' && etape.genre === 'mode' ? (
                <span className="text-muted-foreground text-xs">passée</span>
              ) : null}
            </span>
            {heureAffichee ? (
              <span className="text-sm font-semibold tabular-nums">
                {etape.genre === 'mode' && etape.cle === 'NIGHT_LOCK' ? 'Coucher ' : ouverture ? 'Ouvre à ' : ''}
                {formaterHeureRelative(heureAffichee, fuseau, maintenant)}
              </span>
            ) : null}
          </div>
          {/* Le mode par défaut n'a rien à dire de plus que son nom (13/12). */}
          {ouverture ? (
            <OuvertureSoiree soiree={ouverture} fuseau={fuseau} reportMin={reportMin} />
          ) : seulementToujours ? null : conditions.length > 0 ? (
            <div className="mt-1.5 grid gap-1.5 text-sm">
              {intro ? <span className="text-muted-foreground text-xs">{intro}</span> : null}
              <ul className="grid gap-1.5">
                {conditions.map((c, i) => (
                  <Condition key={`${c.type}-${i}`} c={c} />
                ))}
              </ul>
              {retraitPossible ? <span className="text-muted-foreground text-xs">Ou en retirant l'engagement Planning pour aujourd'hui, avec ta raison.</span> : null}
            </div>
          ) : null}
        </div>
      </div>
    </li>
  );
}

/** Le parcours de l'appareil principal, du lever au lever suivant, conditions comprises. */
export function ParcoursJournee({ statut, maintenant }: { statut: ReponseStatut; maintenant: number }) {
  const principal = appareilPrincipal(statut);
  // Le mode sans coucher n'est pas une étape de la journée : il ne se montre que s'il est en cours.
  const etapes = etapesDuJour(principal, statut.journee)?.filter((e) => !(e.genre === 'mode' && infoMode(e.etape.mode).famille === 'veille' && e.etat !== 'active'));

  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Route className="size-4" /> Parcours de la journée
        </CardTitle>
        <CardDescription>{principal ? `${libelleAppareil(principal)}, dans l'ordre de la journée` : "Dans l'ordre de la journée"}</CardDescription>
      </CardHeader>
      <CardContent>
        {etapes ? (
          <ol aria-label="Parcours de la journée">
            {etapes.map((e, i) => (
              <Etape key={`${e.cle}-${i}`} etape={e} fuseau={statut.journee.fuseau} maintenant={maintenant} derniere={i === etapes.length - 1} soiree={statut.soiree} reportMin={statut.journee.prixDuReportMin} />
            ))}
          </ol>
        ) : (
          <p className="text-muted-foreground text-sm">Le parcours n'est pas encore donné par l'API.</p>
        )}
      </CardContent>
    </Card>
  );
}
