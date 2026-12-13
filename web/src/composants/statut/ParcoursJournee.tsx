import { AlarmClock, CalendarArrowRight, Route, Zap } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { ConditionParcours, EtapeParcours, ReponseStatut, SoireeStatut } from '@/api/contrat';
import { ICONES_FAMILLE } from '@/composants/statut/CarteMode';
import { libelleAppareil } from '@/lib/appareils';
import { type FamilleMode, infoMode, STYLES_FAMILLE } from '@/lib/modes';
import { appareilPrincipal, type EtapeJour, etapesDuJour } from '@/lib/parcours';
import { etatCondition, STYLES_ETAT } from '@/lib/etats';
import { formaterDuree, formaterHeure, formaterHeureRelative } from '@/lib/temps';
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

/** « +20 min » avec l'icône d'une tâche repoussée : le prix du report, là où il pèse. */
function Report({ minutes }: { minutes: number }) {
  return (
    <span
      className="text-avertissement border-avertissement/40 inline-flex items-center gap-1 rounded-full border px-1.5 py-px text-xs font-medium whitespace-nowrap"
      title={`${formaterDuree(minutes)} de prix du report : une tâche P1/P2 repoussée à un autre jour aujourd'hui`}
    >
      <CalendarArrowRight className="size-3" aria-hidden />+{formaterDuree(minutes)}
      <span className="sr-only"> de report de tâche</span>
    </span>
  );
}

/**
 * 13/12 (« c'est pas clair », « faut que tu lises réellement les règles », « beaucoup trop de
 * texte ») : la soirée libre au prorata (CDC §17, `ouvertureAuProrata` du moteur). Une ligne par
 * objectif (tâches P1/P2 du jour, retards) : où il en est, le pas gagné par chose faite, le prix du
 * report s'il le subit, et l'heure qu'il donne (en couleur : celui qui fixe la soirée). L'heure de la
 * soirée n'est dite qu'une fois, dans l'en-tête, avec l'heure la plus tôt atteignable.
 */
function OuvertureSoiree({ soiree, fuseau }: { soiree: SoireeStatut; fuseau: string }) {
  const h = (t: number | string) => formaterHeure(typeof t === 'string' ? t : new Date(t).toISOString(), fuseau);
  const ms = Date.parse;
  const actuelle = ms(soiree.ouverture);
  const bonus = soiree.prorata.find((p) => p.bonus_des !== null && ms(p.bonus_des) < ms(p.si_tout_fait) && p.faites < p.total);
  return (
    <div className="mt-2 grid gap-2.5 text-sm" data-testid="ouverture-soiree">
      <ul className="grid gap-2.5">
        {soiree.prorata.map((p) => {
          const fini = p.total === 0 || p.faites === p.total;
          // L'objectif qui donne l'heure la plus tardive est celui qui fixe la soirée : son heure est en couleur.
          const fixe = !fini && ms(p.ouverture) >= actuelle;
          const pasMin = p.total > 0 ? Math.round((ms(p.si_rien_fait) - ms(p.si_tout_fait)) / 60_000 / p.total) : 0;
          const report = p.report_min ?? 0;
          const pas = `−${formaterDuree(pasMin)} par ${p.taches === 'retards' ? 'retard' : 'tâche'}`;
          return (
            <li key={p.taches} className="grid grid-cols-[1fr_auto] items-baseline gap-x-3 gap-y-1">
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-medium">{p.taches === 'retards' ? 'Retards à rattraper' : 'Tâches P1/P2 du jour'}</span>
                <span className={cn('font-semibold tabular-nums', fini && 'text-succes')}>{p.total === 0 ? 'aucun' : `${p.faites}/${p.total}`}</span>
                {/* Au téléphone, le pas passe sous le nom : à droite, il écraserait la ligne. */}
                {(!fini && pasMin > 0) || report > 0 ? (
                  <span className="text-muted-foreground flex w-full items-center gap-2 text-xs sm:hidden">
                    {!fini && pasMin > 0 ? pas : null}
                    {report > 0 ? <Report minutes={report} /> : null}
                  </span>
                ) : null}
              </span>
              <span className="flex items-center justify-end gap-2 text-right">
                {!fini && pasMin > 0 ? <span className="text-muted-foreground hidden text-xs whitespace-nowrap sm:inline">{pas}</span> : null}
                {report > 0 ? (
                  <span className="hidden sm:inline-flex">
                    <Report minutes={report} />
                  </span>
                ) : null}
                <span className={cn('font-semibold tabular-nums', fixe ? 'text-avertissement' : fini ? 'text-succes' : 'text-muted-foreground')}>{h(p.ouverture)}</span>
              </span>
              {/* La barre se remplit avec ce qui est fait. */}
              <span className="bg-muted col-span-2 h-1.5 overflow-hidden rounded-full" aria-hidden>
                <span className={cn('block h-full rounded-full', fini ? 'bg-succes' : 'bg-avertissement')} style={{ width: `${p.total === 0 ? 100 : (p.faites / p.total) * 100}%` }} />
              </span>
            </li>
          );
        })}
      </ul>
      {soiree.prorata.length > 1 && actuelle > Math.max(...soiree.prorata.map((p) => ms(p.si_tout_fait))) ? (
        <p className="text-muted-foreground text-xs">La plus tardive des deux heures compte.</p>
      ) : null}
      {bonus ? (
        <p className="border-succes/30 bg-succes/5 flex items-center gap-1.5 justify-self-start rounded-lg border px-2.5 py-1 text-xs sm:rounded-full" data-testid="bonus-soiree">
          <Zap className="text-succes size-3.5 shrink-0" aria-hidden />
          <span>
            <span className="font-medium">Bonus</span> : tâches finies avant {h(bonus.si_tout_fait)}, ouverture immédiate (dès {h(bonus.bonus_des!)})
          </span>
        </p>
      ) : null}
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
  // l'heure où il tombe de lui-même, et le retrait de l'engagement s'il le lève (`engagement_du`).
  const verrou = toutes.some((c) => c.niee);
  // « Planning dû aujourd'hui » : le premier mot du libellé est le nom de l'engagement.
  const engagementRetirable = toutes.find((c) => c.type === 'engagement_du')?.libelle.split(' ')[0] ?? '';
  const retraitPossible = verrou && engagementRetirable !== '';
  const conditions = toutes
    .filter((c) => c.type !== 'engagement_du')
    .map((c) => (verrou && c.type === 'heure' ? { ...c, libelle: c.libelle.replace(/^Avant /, 'Ou tombe de lui-même à ') } : c));
  const intro = !detaillee ? null : verrou ? "Se lève quand c'est fait :" : INTRO[etape.etape.logique];
  const seulementToujours = conditions.length > 0 && conditions.every((c) => c.type === 'toujours');
  // La soirée au prorata a sa propre présentation : l'heure à droite, ses compteurs dessous.
  const ouverture = detaillee && etape.genre === 'mode' && infoMode(etape.etape.mode).famille === 'soiree' && soiree && soiree.prorata.length > 0 ? soiree : null;
  const heureAffichee = heure ?? (ouverture && etape.etat !== 'active' ? ouverture.ouverture : null);
  // L'heure la plus tôt atteignable : tous les objectifs atteints (la plus tardive de leurs heures normales).
  const plusTot = ouverture ? new Date(Math.max(...ouverture.prorata.map((p) => Date.parse(p.si_tout_fait)))).toISOString() : null;
  const auPlusTot = plusTot && ouverture && Date.parse(plusTot) < Date.parse(ouverture.ouverture) ? plusTot : null;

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
              <span className="grid justify-items-end text-sm font-semibold tabular-nums">
                <span className="flex items-center gap-2">
                  {ouverture && reportMin > 0 ? <Report minutes={reportMin} /> : null}
                  <span>
                    {etape.genre === 'mode' && etape.cle === 'NIGHT_LOCK' ? 'Coucher ' : ouverture ? 'Ouvre à ' : ''}
                    {formaterHeureRelative(heureAffichee, fuseau, maintenant)}
                  </span>
                </span>
                {auPlusTot ? <span className="text-succes text-xs font-medium">au plus tôt {formaterHeure(auPlusTot, fuseau)}</span> : null}
              </span>
            ) : null}
          </div>
          {/* Le mode par défaut n'a rien à dire de plus que son nom (13/12). */}
          {ouverture ? (
            <OuvertureSoiree soiree={ouverture} fuseau={fuseau} />
          ) : seulementToujours ? null : conditions.length > 0 ? (
            <div className="mt-1.5 grid gap-1.5 text-sm">
              {intro ? <span className="text-muted-foreground text-xs">{intro}</span> : null}
              <ul className="grid gap-1.5">
                {conditions.map((c, i) => (
                  <Condition key={`${c.type}-${i}`} c={c} />
                ))}
              </ul>
              {retraitPossible ? <span className="text-muted-foreground text-xs">Ou en retirant l'engagement {engagementRetirable} pour aujourd'hui, avec ta raison.</span> : null}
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
