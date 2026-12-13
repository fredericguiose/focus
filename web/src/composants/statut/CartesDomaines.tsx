import { CalendarCheck, ChevronRight, Layers, type LucideIcon, Moon } from 'lucide-react';
import type { ReactNode } from 'react';

import type { ReponseStatut } from '@/api/contrat';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { Ecran } from '@/composants/coquille/navigation';
import { ETATS } from '@/composants/engagements/etats';
import { accorde, semaineAAfficher } from '@/composants/statut/CarteSommeil';
import { formaterDuree } from '@/lib/temps';
import { cn } from '@/lib/utils';

/** Une carte de résumé : tout entière un lien vers la page du domaine (spec §1). */
function Domaine({ ecran, titre, icone: Icone, children }: { ecran: Ecran; titre: string; icone: LucideIcon; children: ReactNode }) {
  return (
    <a href={`#${ecran}`} aria-label={`${titre} : ouvrir la page`} className="group focus-visible:ring-ring/50 rounded-xl outline-none focus-visible:ring-[3px]">
      <Card className="group-hover:border-foreground/20 h-full gap-3 py-4 transition-colors sm:py-5">
        <CardHeader className="px-4 sm:px-5">
          <CardDescription className="flex items-center justify-between gap-2 font-medium">
            <span className="flex items-center gap-1.5">
              <Icone className="size-3.5" />
              {titre}
            </span>
            <ChevronRight className="size-4 opacity-60 transition-transform group-hover:translate-x-0.5" />
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2 px-4 sm:px-5">{children}</CardContent>
      </Card>
    </a>
  );
}

function Engagements({ statut }: { statut: ReponseStatut }) {
  const duJour = (statut.engagements_verifies ?? []).filter((e) => e.date === statut.aujourdhui);
  return (
    <Domaine ecran="engagements" titre="Engagements" icone={CalendarCheck}>
      {duJour.length === 0 ? (
        <CardTitle className="text-base font-medium">Aucun aujourd'hui</CardTitle>
      ) : (
        <ul className="grid gap-1.5">
          {duJour.map((e) => {
            const etat = ETATS[e.statut];
            return (
              <li key={e.engagement} className="flex items-center justify-between gap-2 text-sm">
                <span className={cn('truncate font-medium', etat.barre && 'text-muted-foreground line-through')}>{e.nom}</span>
                <span className={cn('flex shrink-0 items-center gap-1 text-xs', etat.texte)}>
                  <etat.icone className="size-3.5" />
                  {e.statut === 'a_faire' ? 'À faire' : etat.libelle}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Domaine>
  );
}

function Sommeil({ statut }: { statut: ReponseStatut }) {
  const derniere = statut.nuits?.at(-1);
  const dormi = derniere?.endormi_min;
  // Même semaine que la page Sommeil : celle en cours, ou la dernière close tant que la nouvelle
  // n'a aucune nuit mesurée (le dimanche). Sinon la carte dit « rien » pendant que la page compte.
  const semaine = semaineAAfficher(statut.dette_semaine, statut.bilans_semaines)?.semaine;
  return (
    <Domaine ecran="sommeil" titre="Sommeil" icone={Moon}>
      <CardTitle className="text-2xl font-semibold tracking-tight tabular-nums">{dormi != null ? formaterDuree(dormi) : '—'}</CardTitle>
      <p className="text-muted-foreground text-xs">{dormi != null ? 'dormies la nuit dernière' : 'nuit dernière non mesurée'}</p>
      {semaine ? (
        <p className="text-sm" data-testid="resume-dette">
          {semaine.reste_min > 0 ? (
            <>
              <span className="font-medium tabular-nums">{formaterDuree(semaine.reste_min)}</span>{' '}
              {semaine.close ? `non ${accorde(semaine.reste_min, 'rattrapée')} la semaine passée` : 'à rattraper cette semaine'}
            </>
          ) : semaine.close ? (
            'Rien à rattraper : semaine passée soldée'
          ) : (
            'Rien à rattraper cette semaine'
          )}
        </p>
      ) : null}
    </Domaine>
  );
}

function Sessions({ statut }: { statut: ReponseStatut }) {
  const ouvertes = statut.sessions;
  const cumul = statut.sessions_du_jour;
  return (
    <Domaine ecran="sessions" titre="Sessions" icone={Layers}>
      {ouvertes.length === 0 ? (
        <CardTitle className="text-base font-medium">Aucune session ouverte</CardTitle>
      ) : (
        <ul className="grid gap-1">
          {ouvertes.map((s) => (
            <li key={s.id} className="truncate text-sm font-medium">
              {s.tache?.nom ?? 'Recherche rapide'}
            </li>
          ))}
        </ul>
      )}
      {cumul ? (
        <p className="text-muted-foreground text-xs">
          <span className="text-foreground font-medium tabular-nums">{formaterDuree(cumul.cumul_min)}</span> de session aujourd'hui, sur {formaterDuree(cumul.plafond_min)}
        </p>
      ) : null}
    </Domaine>
  );
}

/** Tableau de bord (spec §1) : une carte de résumé par domaine, sans historique ni formulaire. */
export function CartesDomaines({ statut }: { statut: ReponseStatut }) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-3 md:gap-6">
      <Engagements statut={statut} />
      <Sommeil statut={statut} />
      <Sessions statut={statut} />
    </div>
  );
}
