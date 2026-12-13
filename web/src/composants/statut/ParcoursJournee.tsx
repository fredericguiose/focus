import { AlarmClock, Route } from 'lucide-react';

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

/**
 * 13/12 (« c'est pas clair […] le parcours comment tu le présentes », « faut que tu lises réellement
 * les règles ») : la soirée libre au prorata (CDC §17, `ouvertureAuProrata` du moteur), dite telle
 * qu'elle est, en objectifs (« tout fait signifierait toutes les tâches », alors que seules les P1/P2
 * du jour et les retards comptent). Chaque objectif donne une heure entre l'heure normale (atteint)
 * et « rien fait » ; chaque tâche faite l'avance d'un pas égal ; la soirée ouvre à la plus
 * tardive des heures des compteurs. Bonus des tâches : tout fait avant l'heure normale, elle ouvre
 * dès la dernière cochée, sans descendre sous un plancher.
 */
function OuvertureSoiree({ soiree, fuseau, reportMin }: { soiree: SoireeStatut; fuseau: string; reportMin: number }) {
  const h = (t: number | string) => formaterHeure(typeof t === 'string' ? t : new Date(t).toISOString(), fuseau);
  const ms = Date.parse;
  const tot = Math.max(...soiree.prorata.map((p) => ms(p.si_tout_fait)));
  const tard = Math.max(...soiree.prorata.map((p) => ms(p.si_rien_fait)));
  const actuelle = ms(soiree.ouverture);
  const aFaire = soiree.prorata.filter((p) => p.total > 0 && p.faites < p.total);
  // « tes 2 tâches P1/P2 et tes 4 retards » : ce qu'il reste, nommé, plutôt que « les deux ».
  const reste = aFaire
    .map((p) => {
      const n = p.total - p.faites;
      return p.taches === 'retards' ? `${n} retard${n > 1 ? 's' : ''}` : `${n} tâche${n > 1 ? 's' : ''} P1/P2`;
    })
    .join(' et ');
  const bonus = soiree.prorata.find((p) => p.bonus_des !== null && ms(p.bonus_des) < ms(p.si_tout_fait) && p.faites < p.total);
  return (
    <div className="mt-2 grid gap-3 text-sm" data-testid="ouverture-soiree">
      {tard > tot ? (
        <p className="text-muted-foreground text-xs">
          {soiree.prorata.length > 1 ? 'Deux objectifs avancent' : 'Un objectif avance'} son ouverture : de{' '}
          <span className="text-foreground font-medium tabular-nums">{h(tard)}</span> si rien n'est fait, jusqu'à{' '}
          <span className="text-foreground font-medium tabular-nums">{h(tot)}</span> {soiree.prorata.length > 1 ? 'les deux objectifs atteints' : "l'objectif atteint"}.
        </p>
      ) : null}
      <ul className="grid gap-3">
        {soiree.prorata.map((p) => {
          const fini = p.total === 0 || p.faites === p.total;
          // Le compteur qui donne l'heure la plus tardive est celui qui retient la soirée.
          const retient = !fini && ms(p.ouverture) >= actuelle;
          const pasMin = p.total > 0 ? Math.round((ms(p.si_rien_fait) - ms(p.si_tout_fait)) / 60_000 / p.total) : 0;
          // Si cet objectif seul était atteint : l'ouverture resterait à l'heure du plus tardif des autres.
          const autres = soiree.prorata.length > 1 ? Math.max(...soiree.prorata.filter((x) => x !== p).map((x) => ms(x.ouverture))) : null;
          const seul = Math.max(ms(p.si_tout_fait), autres ?? 0);
          const quoi = p.taches === 'retards' ? 'Objectif : rattraper tes retards' : 'Objectif : tes tâches P1/P2 du jour';
          return (
            <li key={p.taches} className="grid gap-1">
              <span className="flex items-baseline justify-between gap-3">
                <span className="font-medium">{quoi}</span>
                <span className={cn('font-semibold tabular-nums', fini ? 'text-succes' : 'text-foreground')}>{p.total === 0 ? 'rien à faire' : `${p.faites}/${p.total}`}</span>
              </span>
              {/* La barre se remplit avec ce qui est fait : pleine, ce compteur ne retient plus rien. */}
              <span className="bg-muted h-1.5 overflow-hidden rounded-full" aria-hidden>
                <span className={cn('block h-full rounded-full', fini ? 'bg-succes' : 'bg-avertissement')} style={{ width: `${p.total === 0 ? 100 : (p.faites / p.total) * 100}%` }} />
              </span>
              {fini ? (
                <span className="text-succes text-xs">Atteint : cet objectif ne retient plus la soirée.</span>
              ) : (
                <span className="text-muted-foreground text-xs">
                  À ce stade, cet objectif fixe l'ouverture à{' '}
                  <span className={cn('font-semibold tabular-nums', retient ? 'text-avertissement' : 'text-foreground')}>{h(p.ouverture)}</span>
                  {pasMin > 0 ? (
                    <>
                      . {p.taches === 'retards' ? 'Chaque retard rattrapé' : 'Chaque tâche faite'} avance cette heure de{' '}
                      <span className="text-foreground font-medium whitespace-nowrap">{formaterDuree(pasMin)}</span>.
                    </>
                  ) : (
                    '.'
                  )}
                  {/* Les objectifs ne se partagent pas le temps : chacun a toute la plage, le plus en retard décide. */}
                  {autres !== null ? (
                    <span className="block">
                      {seul >= actuelle ? (
                        <>L'atteindre seul ne change rien : l'autre objectif retient la soirée à {h(seul)}.</>
                      ) : (
                        <>
                          L'atteindre seul : ouverture à <span className="text-foreground font-medium tabular-nums">{h(seul)}</span>.
                        </>
                      )}
                    </span>
                  ) : null}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {aFaire.length > 1 ? <p className="text-muted-foreground text-xs">Les deux objectifs ne se partagent pas le temps : chacun a sa propre heure, et la soirée ouvre à la plus tardive des deux. Il faut avancer les deux.</p> : null}
      {actuelle > tot && reste ? (
        <p className="border-succes/30 bg-succes/5 rounded-lg border px-3 py-2">
          Il te reste {reste}. {soiree.prorata.length > 1 ? 'Les deux objectifs atteints' : 'Objectif atteint'} : ouverture à <span className="text-succes font-semibold tabular-nums">{h(tot)}</span>, soit{' '}
          <span className="font-semibold whitespace-nowrap">{formaterDuree(Math.round((actuelle - tot) / 60_000))} plus tôt</span>.
          {bonus ? (
            <span className="text-muted-foreground mt-1 block text-xs">
              Bonus : toutes les tâches P1/P2 faites avant {h(bonus.si_tout_fait)}, elle ouvre dès la dernière cochée, au plus tôt à {h(bonus.bonus_des!)}.
            </span>
          ) : null}
        </p>
      ) : null}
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
