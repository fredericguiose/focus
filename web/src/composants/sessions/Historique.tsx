import { ChevronDown, History, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import type { ReponseHistorique, SessionPassee } from '@/api/contrat';
import { type ErreurFocus, versErreurFocus } from '@/api/erreur';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { ErreurAffichee } from '@/composants/ErreurAffichee';
import { useFocus, useStatut } from '@/hooks/useFocus';
import { formaterDateCourte, formaterDuree, formaterHeure } from '@/lib/temps';
import { cn } from '@/lib/utils';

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

/** Le temps d'une journée passé sur une même tâche : ses sessions, de la première à la dernière. */
export interface TempsParTache {
  cle: string;
  nom: string;
  total_min: number;
  sessions: SessionPassee[];
}

/**
 * 13/12 (« l'ui de l'historique est très mauvais », « l'ux ») : une journée se lit par tâche, pas
 * par session. Les sessions d'une même tâche s'additionnent ; les tâches vont de la plus longue à
 * la plus courte. Les recherches rapides forment une seule ligne.
 */
export function parTache(sessions: SessionPassee[]): TempsParTache[] {
  const groupes = new Map<string, TempsParTache>();
  for (const s of sessions) {
    const cle = s.tache?.id ?? `type:${s.type}`;
    const g = groupes.get(cle) ?? { cle, nom: s.tache?.nom ?? 'Recherche rapide', total_min: 0, sessions: [] };
    g.total_min += s.duree_min;
    g.sessions.push(s);
    groupes.set(cle, g);
  }
  const liste = [...groupes.values()];
  for (const g of liste) g.sessions.sort((a, b) => (a.ouverte_le < b.ouverte_le ? -1 : 1));
  return liste.sort((a, b) => b.total_min - a.total_min || (a.sessions[0]!.ouverte_le < b.sessions[0]!.ouverte_le ? 1 : -1));
}

/** Une couleur par tâche de la journée, dans l'ordre ; au-delà de la palette, gris. */
const COULEURS = ['bg-chart-1', 'bg-chart-2', 'bg-chart-3', 'bg-chart-4', 'bg-chart-5'];
const couleur = (rang: number) => COULEURS[rang] ?? 'bg-muted-foreground/40';

const fin = (s: SessionPassee, fuseau: string) => (s.fermee_le ? formaterHeure(s.fermee_le, fuseau) : 'en cours');

/**
 * Une session dans le détail d'une tâche : ce que la ligne ne dit pas déjà. Ses heures seulement si
 * la tâche en a eu plusieurs (sinon la ligne les donne) ; les apps en pastilles ; comment elle a
 * fini si ce n'est pas une fermeture ordinaire ; sa raison.
 */
function Detail({ session: s, fuseau, avecHeures }: { session: SessionPassee; fuseau: string; avecHeures: boolean }) {
  const motif = s.motif_fin && s.motif_fin !== 'fermee' ? FINS[s.motif_fin] : null;
  const rien = s.apps.length === 0 && !motif && !s.raison && !avecHeures;
  return (
    <li className="grid gap-1.5">
      {avecHeures ? (
        <p className="flex items-baseline justify-between gap-3 text-xs tabular-nums">
          <span className="font-medium">
            {formaterHeure(s.ouverte_le, fuseau)} → {fin(s, fuseau)}
          </span>
          <span className="text-muted-foreground">{formaterDuree(s.duree_min)}</span>
        </p>
      ) : null}
      {s.raison ? <p className="text-sm text-pretty">« {s.raison} »</p> : null}
      {s.apps.length > 0 || motif ? (
        <p className="flex flex-wrap items-center gap-1.5" title={s.apps.map((a) => a.nom).join(', ')}>
          {s.apps.slice(0, 4).map((a) => (
            <Badge key={a.id} variant="secondary" className="font-normal">
              {a.nom}
            </Badge>
          ))}
          {s.apps.length > 4 ? <span className="text-muted-foreground text-xs">et {s.apps.length - 4} autres</span> : null}
          {motif ? <span className="text-muted-foreground text-xs">{s.apps.length > 0 ? '· ' : ''}{motif}</span> : null}
        </p>
      ) : null}
      {rien ? <p className="text-muted-foreground text-xs">Rien de plus à dire sur cette session.</p> : null}
    </li>
  );
}

function Tache({ tache: t, rang, fuseau }: { tache: TempsParTache; rang: number; fuseau: string }) {
  const [ouverte, setOuverte] = useState(false);
  const premiere = t.sessions[0]!;
  const derniere = t.sessions.at(-1)!;
  const enCours = t.sessions.some((s) => s.fermee_le === null);
  // La raison se lit sans clic quand la tâche n'a eu qu'une session ; sinon elles sont dans le détail.
  const raison = t.sessions.length === 1 ? premiere.raison : null;
  return (
    <li>
      <button
        type="button"
        aria-expanded={ouverte}
        onClick={() => setOuverte((o) => !o)}
        className={cn("hover:bg-accent/50 focus-visible:bg-accent/50 -mx-2 grid w-[calc(100%+1rem)] grid-cols-[auto_1fr_auto] items-baseline gap-x-2.5 rounded-md px-2 py-2 text-left outline-none", ouverte && "bg-accent/30")}
      >
        <span aria-hidden className={cn('size-2 translate-y-[-1px] self-center rounded-full', couleur(rang))} />
        <span className="min-w-0 truncate text-sm font-medium">{t.nom}</span>
        <span className="text-sm font-semibold tabular-nums">{formaterDuree(t.total_min)}</span>
        <span className="text-muted-foreground col-start-2 text-xs tabular-nums">
          {t.sessions.length > 1 ? `${t.sessions.length} sessions · ` : ''}
          {formaterHeure(premiere.ouverte_le, fuseau)} → {fin(derniere, fuseau)}
          {enCours ? <span className="text-succes"> · en cours</span> : null}
        </span>
        <ChevronDown aria-hidden className={cn('text-muted-foreground size-3.5 self-center justify-self-end transition-transform', ouverte && 'rotate-180')} />
        {raison && !ouverte ? <span className="text-muted-foreground col-span-2 col-start-2 truncate text-xs">« {raison} »</span> : null}
      </button>
      {ouverte ? (
        <ul className="bg-muted/40 mt-0.5 mb-2 ml-[18px] grid gap-3 rounded-lg px-3 py-2.5 [&>li+li]:border-t [&>li+li]:pt-3">
          {t.sessions.map((s) => (
            <Detail key={s.id} session={s} fuseau={fuseau} avecHeures={t.sessions.length > 1} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** Une journée : son total, où le temps est allé (barre), puis ses tâches. Repliée, il reste l'en-tête et la barre. */
function Jour({ nom, jour, fuseau, ouvertAuDepart }: { nom: string; jour: ReponseHistorique['jours'][number]; fuseau: string; ouvertAuDepart: boolean }) {
  const [ouvert, setOuvert] = useState(ouvertAuDepart);
  const taches = parTache(jour.sessions);
  return (
    <section aria-label={nom} className="grid gap-2">
      <button
        type="button"
        aria-expanded={ouvert}
        onClick={() => setOuvert((o) => !o)}
        className="focus-visible:ring-ring/50 group grid gap-2 rounded-md text-left outline-none focus-visible:ring-[3px]"
      >
        <span className="flex items-baseline justify-between gap-2">
          <span className="flex items-baseline gap-2">
            <span className="text-sm font-semibold">{nom}</span>
            <span className="text-muted-foreground text-xs">
              {taches.length} {taches.length > 1 ? 'tâches' : 'tâche'}
            </span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="text-sm font-semibold tabular-nums">{formaterDuree(jour.total_min)}</span>
            <ChevronDown aria-hidden className={cn('text-muted-foreground size-4 transition-transform', ouvert && 'rotate-180')} />
          </span>
        </span>
        {jour.total_min > 0 ? (
          <span aria-hidden className="bg-muted flex h-1.5 gap-px overflow-hidden rounded-full">
            {taches.map((t, i) => (
              <span key={t.cle} title={`${t.nom} : ${formaterDuree(t.total_min)}`} className={couleur(i)} style={{ flexGrow: t.total_min, flexBasis: 0 }} />
            ))}
          </span>
        ) : null}
      </button>
      {ouvert ? (
        <ul className="grid">
          {taches.map((t, i) => (
            <Tache key={t.cle} tache={t} rang={i} fuseau={fuseau} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/**
 * Page Sessions (spec des écrans §4) : l'historique par jour et par tâche, le temps d'abord ; un
 * clic sur une tâche montre ses sessions, avec la raison donnée à l'ouverture. Les deux jours les
 * plus récents sont ouverts, les autres repliés sur leur total. `cle` change quand une session
 * s'ouvre ou se ferme : la liste se relit.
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

  const aujourdhui = statut.aujourdhui ?? statut.journee.date;
  return (
    <Card className="gap-4">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2">
          <History className="text-muted-foreground size-4" /> Historique
          {charge && historique ? <Loader2 className="text-muted-foreground size-3.5 animate-spin" /> : null}
        </CardTitle>
        <ToggleGroup type="single" variant="outline" size="sm" aria-label="Période" value={String(jours)} onValueChange={(v) => (v ? setJours(Number(v)) : undefined)}>
          <ToggleGroupItem value={String(JOURS_COURT)}>7 jours</ToggleGroupItem>
          <ToggleGroupItem value={String(JOURS_LONG)}>30 jours</ToggleGroupItem>
        </ToggleGroup>
      </CardHeader>
      <CardContent className="grid gap-5">
        <ErreurAffichee erreur={erreur} />
        {historique === null && !erreur ? (
          <p className="text-muted-foreground flex items-center gap-2 text-sm">
            <Loader2 className="size-4 animate-spin" /> Lecture de l'historique…
          </p>
        ) : null}
        {historique && historique.jours.length === 0 ? <p className="text-muted-foreground text-sm">Aucune session sur cette période.</p> : null}
        {historique?.jours.map((j, i) => (
          <Jour key={j.date} nom={nomDuJour(j.date, aujourdhui)} jour={j} fuseau={historique.fuseau} ouvertAuDepart={i < 2} />
        ))}
      </CardContent>
    </Card>
  );
}
