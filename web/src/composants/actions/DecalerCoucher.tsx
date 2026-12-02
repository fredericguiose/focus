import { ArrowLeft, CalendarClock, CalendarPlus, CalendarX2, ChevronRight, Clock, Loader2, ShieldAlert, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import type { DemandeException, EngagementDemain, PrixException, ReponseStatut } from '@/api/contrat';
import { type ErreurFocus, versErreurFocus } from '@/api/erreur';
import { ApercuPrix } from '@/composants/ApercuPrix';
import { ErreurAffichee } from '@/composants/ErreurAffichee';
import { FenetreAdaptative } from '@/composants/FenetreAdaptative';
import { Champ } from '@/composants/formulaire';
import { FrictionNuit } from '@/composants/FrictionNuit';
import { useApercuPrix } from '@/hooks/useApercuPrix';
import { useFocus, useHeureServeur, useStatut } from '@/hooks/useFocus';
import { validerFriction } from '@/lib/decisionNuit';
import { type ChampsAjout as ChampsAjoutType, demandeAjout, PREPARATION_DEFAUT } from '@/lib/engagement';
import { ajouterJours, formaterHeure, heureLocale } from '@/lib/temps';
import { phrase } from '@/lib/texte';
import { cn } from '@/lib/utils';
import { ChampsAjout } from './ChampsAjout';

export type OptionDecalage = 'retire' | 'ajoute' | 'decale' | 'retire_jour' | 'decale_jour' | 'coucher';

/** Options qui portent sur un engagement d'aujourd'hui (02/12 : possible avant son heure). */
const DU_JOUR: OptionDecalage[] = ['retire_jour', 'decale_jour'];
const estRetrait = (o: OptionDecalage) => o === 'retire' || o === 'retire_jour';
const estDecalage = (o: OptionDecalage) => o === 'decale' || o === 'decale_jour';

const OPTIONS: { option: OptionDecalage; titre: string; description: string; icone: LucideIcon; classe: string }[] = [
  {
    option: 'retire',
    titre: 'Retirer un engagement de demain',
    description: 'Le réveil recule si cet engagement le fixait. Obligatoire : une raison est demandée.',
    icone: CalendarX2,
    classe: 'bg-destructive/10 text-destructive',
  },
  {
    option: 'ajoute',
    titre: 'Ajouter un engagement demain',
    description: 'Un engagement qui avance le réveil.',
    icone: CalendarPlus,
    classe: 'bg-mode-travail/12 text-mode-travail',
  },
  {
    option: 'decale',
    titre: 'Décaler un engagement de demain',
    description: "Changer l'heure d'un engagement, ou en donner une à un engagement sans heure.",
    icone: CalendarClock,
    classe: 'bg-mode-matin/12 text-mode-matin',
  },
  {
    option: 'retire_jour',
    titre: "Retirer un engagement d'aujourd'hui",
    description: "Avant son heure : il compte comme sauté déclaré. Le lever et le coucher ne changent pas.",
    icone: CalendarX2,
    classe: 'bg-destructive/10 text-destructive',
  },
  {
    option: 'decale_jour',
    titre: "Décaler un engagement d'aujourd'hui",
    description: 'Avant son heure, vers une heure à venir. Le lever et le coucher ne changent pas.',
    icone: CalendarClock,
    classe: 'bg-mode-matin/12 text-mode-matin',
  },
  {
    option: 'coucher',
    titre: "Choisir l'heure de coucher",
    description: 'Une autre heure pour cette nuit.',
    icone: Clock,
    classe: 'bg-mode-nuit/12 text-mode-nuit',
  },
];

/** Encore modifiable aujourd'hui : son heure (à défaut son réveil) est à venir, ou il n'en a pas. */
export function engagementAVenir(e: EngagementDemain, maintenantMs: number): boolean {
  const heure = e.heure ?? e.reveil;
  return heure === null || Date.parse(heure) > maintenantMs;
}

/**
 * Engagements proposés : tous ceux de demain ; aujourd'hui, ceux dont l'heure n'est pas passée
 * (heure passée = engagement manqué, l'API refuse). Le prix dépend de « obligatoire ».
 */
export function engagementsPour(
  option: OptionDecalage,
  listes: { demain: EngagementDemain[]; aujourdhui: EngagementDemain[] },
  maintenantMs: number,
): EngagementDemain[] {
  if (DU_JOUR.includes(option)) return listes.aujourdhui.filter((e) => engagementAVenir(e, maintenantMs));
  return estRetrait(option) || estDecalage(option) ? listes.demain : [];
}

function BandeauDecision({ motif }: { motif: string | null }) {
  return (
    <Alert className="border-avertissement/40 text-avertissement">
      <ShieldAlert />
      <AlertTitle>Décision de nuit</AlertTitle>
      <AlertDescription>
        {motif ? <p>{phrase(motif)}.</p> : null}
        <p>Une raison d'au moins 50 caractères à chaque report, autant de fois que nécessaire jusqu'au coucher. Chaque report compte en dette.</p>
      </AlertDescription>
    </Alert>
  );
}

function MenuOptions({
  listes,
  maintenantMs,
  choisir,
}: {
  listes: { demain: EngagementDemain[]; aujourdhui: EngagementDemain[] };
  maintenantMs: number;
  choisir: (o: OptionDecalage) => void;
}) {
  return (
    <ul className="grid gap-2">
      {OPTIONS.map(({ option, titre, description, icone: Icone, classe }) => {
        const vide = (estRetrait(option) || estDecalage(option)) && engagementsPour(option, listes, maintenantMs).length === 0;
        return (
          <li key={option}>
            <button
              type="button"
              disabled={vide}
              onClick={() => choisir(option)}
              className="hover:bg-accent/60 focus-visible:ring-ring/50 flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition-colors outline-none focus-visible:ring-3 disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:bg-transparent"
            >
              <span className={cn('flex size-10 shrink-0 items-center justify-center rounded-lg', classe)}>
                <Icone className="size-5" />
              </span>
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="text-sm font-medium">{titre}</span>
                <span className="text-muted-foreground text-xs">
                  {vide ? (DU_JOUR.includes(option) ? "Aucun engagement à venir aujourd'hui." : 'Aucun engagement demain.') : description}
                </span>
              </span>
              <ChevronRight className="text-muted-foreground size-4 shrink-0" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function ChoixEngagement({
  engagements,
  valeur,
  surChoix,
  fuseau,
  legende,
}: {
  engagements: EngagementDemain[];
  valeur: string;
  surChoix: (id: string) => void;
  fuseau: string;
  legende: string;
}) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 text-sm font-medium">{legende}</legend>
      <RadioGroup value={valeur} onValueChange={surChoix} className="gap-2">
        {engagements.map((e) => {
          const id = `engagement-${e.id}`;
          return (
            <Label
              key={e.id}
              htmlFor={id}
              className={cn(
                'hover:bg-accent/50 flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-3 font-normal transition-colors',
                valeur === e.id && 'border-primary bg-accent/40',
              )}
            >
              <RadioGroupItem id={id} value={e.id} />
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="font-medium">{e.nom}</span>
                <span className="text-muted-foreground text-xs tabular-nums">
                  {e.sans_heure ? 'sans heure, ne fixe pas le réveil' : e.heure ? `à ${formaterHeure(e.heure, fuseau)}` : ''}
                  {e.reveil ? `${e.heure ? ' · ' : ''}réveil ${formaterHeure(e.reveil, fuseau)}` : ''}
                </span>
              </span>
              <span className="flex shrink-0 flex-wrap justify-end gap-1">
                {e.obligatoire ? null : <Badge variant="secondary">facultatif</Badge>}
                {e.origine === 'exception' ? <Badge variant="outline">ajouté</Badge> : null}
              </span>
            </Label>
          );
        })}
      </RadioGroup>
    </fieldset>
  );
}

function aideDecalage(e: EngagementDemain, fuseau: string, duJour: boolean): string {
  if (duJour) {
    const actuelle = e.heure ? `Actuellement à ${formaterHeure(e.heure, fuseau)}. ` : '';
    return `${actuelle}Une heure à venir. ${e.obligatoire ? 'Plus tard : une raison est demandée.' : 'Facultatif : c’est libre.'} Le lever et le coucher ne changent pas.`;
  }
  if (e.sans_heure) {
    return 'Sans heure, il ne fixe pas le réveil. Avec une heure, il fixe celui de demain (heure moins la préparation, 30 min par défaut). C’est libre : cela ne peut pas retarder le lever.';
  }
  const actuelle = e.heure ? `Actuellement à ${formaterHeure(e.heure, fuseau)}. ` : '';
  return actuelle + (e.obligatoire ? 'Plus tôt : libre. Plus tard : une raison est demandée.' : 'Facultatif : plus tôt ou plus tard, c’est libre.');
}

/** Heure de coucher : saisie libre et raccourcis relatifs au coucher appliqué. */
function ChampCoucher({ valeur, surChangement, statut }: { valeur: string; surChangement: (h: string) => void; statut: ReponseStatut }) {
  const j = statut.journee;
  const coucher = Date.parse(j.coucherApplique);
  return (
    <Champ id="decaler-heure" libelle="Heure de coucher" aide={`Prévu : ${formaterHeure(j.coucherApplique, j.fuseau)}`}>
      <Input id="decaler-heure" type="time" value={valeur} onChange={(e) => surChangement(e.target.value)} className="tabular-nums" />
      <div className="flex flex-wrap gap-2">
        {[15, 30, 60].map((m) => {
          const h = heureLocale(coucher + m * 60_000, j.fuseau);
          return (
            <Button key={m} type="button" variant={valeur === h ? 'secondary' : 'outline'} size="sm" onClick={() => surChangement(h)}>
              +{m === 60 ? '1 h' : `${m} min`}
            </Button>
          );
        })}
      </div>
    </Champ>
  );
}

function FormulaireOption({ option, decisionDeNuit, surTermine }: { option: OptionDecalage; decisionDeNuit: boolean; surTermine: () => void }) {
  const { api, rafraichir } = useFocus();
  const statut = useStatut();
  const maintenant = useHeureServeur();
  const j = statut.journee;
  const demain = ajouterJours(j.date, 1);
  const duJour = DU_JOUR.includes(option);
  // Engagement du jour : la date de la journée en cours (lever passé), pas la date civile.
  const date = duJour ? j.date : demain;
  const listes = { demain: statut.engagements_demain ?? [], aujourdhui: statut.engagements_du_jour ?? [] };
  const engagements = engagementsPour(option, listes, maintenant);

  const [engagement, setEngagement] = useState(() => (engagements.length === 1 ? (engagements[0]?.id ?? '') : ''));
  const [heure, setHeure] = useState('');
  const [ajout, setAjout] = useState<ChampsAjoutType>({ date: demain, libelle: '', heure: '', preparationMin: PREPARATION_DEFAUT, facultatif: false });
  const [raison, setRaison] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<ErreurFocus | null>(null);

  let demande: DemandeException | null = null;
  if (estRetrait(option) && engagement) demande = { type: 'retire', date, engagement };
  if (estDecalage(option) && engagement && heure) demande = { type: 'decale', date, engagement, heure };
  if (option === 'coucher' && heure) demande = { type: 'coucher', nuit: j.date, heure };
  if (option === 'ajoute') demande = demandeAjout(ajout);

  const apercu = useApercuPrix(demande ? JSON.stringify(demande) : null, () => demande);
  const prix = apercu.prix;
  const choisi = engagements.find((e) => e.id === engagement);
  // L'API reste juge (prix.friction) ; en décision de nuit, desserrer un engagement obligatoire
  // demande la raison d'emblée. Un facultatif se retire ou se repousse librement.
  const libre = option === 'ajoute' || choisi?.obligatoire === false;
  const exigee: PrixException['friction'] =
    prix?.friction === 'raison' ? 'raison' : decisionDeNuit && !libre && prix?.resserre !== true ? 'raison' : 'aucune';
  const friction = validerFriction(raison);
  // L'aperçu est calculé sans la raison : un refus qui ne porte que sur elle reste recevable.
  const recevable = prix !== null && (prix.admissible || prix.frictionManquante === true);
  const afficherFriction = exigee !== 'aucune' && (prix === null || recevable);
  const peutValider = demande !== null && recevable && !apercu.calcul && !envoi && (exigee === 'aucune' || friction.valide);

  async function valider() {
    if (!demande) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const fournie = exigee === 'aucune' ? undefined : { raison: raison.trim() };
      await api.enregistrerException({ demande, friction: fournie });
      toast.success('Changement enregistré', { description: OPTIONS.find((o) => o.option === option)?.titre });
      await rafraichir();
      surTermine();
    } catch (e) {
      setErreur(versErreurFocus(e));
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (peutValider) void valider();
      }}
    >
      <fieldset disabled={envoi} className="grid gap-4">
        {estRetrait(option) || estDecalage(option) ? (
          <ChoixEngagement
            engagements={engagements}
            valeur={engagement}
            surChoix={setEngagement}
            fuseau={j.fuseau}
            legende={duJour ? "Engagement d'aujourd'hui" : 'Engagement de demain'}
          />
        ) : null}
        {estDecalage(option) && choisi ? (
          <Champ
            id="decaler-heure"
            libelle={choisi.sans_heure ? 'Donner une heure' : "Nouvelle heure de l'engagement"}
            aide={aideDecalage(choisi, j.fuseau, duJour)}
          >
            <Input id="decaler-heure" type="time" value={heure} onChange={(e) => setHeure(e.target.value)} className="tabular-nums" />
          </Champ>
        ) : null}
        {option === 'coucher' ? <ChampCoucher valeur={heure} surChangement={setHeure} statut={statut} /> : null}
        {option === 'ajoute' ? <ChampsAjout champs={ajout} modifier={(p) => setAjout((c) => ({ ...c, ...p }))} demain={demain} /> : null}
      </fieldset>

      <ApercuPrix prix={prix} calcul={apercu.calcul} fuseau={j.fuseau} maintenantMs={maintenant} frictionValide={friction.valide} />
      <ErreurAffichee erreur={apercu.erreur} />

      {afficherFriction ? (
        <FrictionNuit raison={raison} onRaison={setRaison} desactive={envoi} />
      ) : null}

      <ErreurAffichee erreur={erreur} />
      <Button type="submit" size="lg" disabled={!peutValider}>
        {envoi ? <Loader2 className="animate-spin" /> : null}
        Valider
      </Button>
    </form>
  );
}

/**
 * « Décaler le coucher » : l'état vient de l'API (`phase`, `actions.decaler_coucher.mode`).
 * La nuit, le verrou est posé : l'API rend l'action indisponible (02/12).
 */
export function DecalerCoucher({ ouverte, surChangement }: { ouverte: boolean; surChangement: (ouverte: boolean) => void }) {
  const statut = useStatut();
  const maintenant = useHeureServeur();
  const action = statut.actions?.decaler_coucher;
  const nuit = statut.phase === 'nuit';
  const [choisie, setChoisie] = useState<OptionDecalage | null>(null);
  const option = nuit ? 'coucher' : choisie;
  const decision = action?.mode === 'decision_de_nuit';

  const fermer = (o: boolean) => {
    if (!o) setChoisie(null);
    surChangement(o);
  };

  const titre = nuit ? 'Décision de nuit' : option ? (OPTIONS.find((o) => o.option === option)?.titre ?? '') : 'Décaler le coucher';
  const description = nuit
    ? "Choisir une autre heure de coucher pour cette nuit."
    : option
      ? 'Le prix se met à jour pendant la saisie.'
      : 'Choisissez ce qui change. Le prix s’affiche avant de valider.';

  return (
    <FenetreAdaptative ouverte={ouverte} surChangement={fermer} titre={titre} description={description}>
      {!action || action.mode === 'indisponible' ? (
        <Alert>
          <ShieldAlert />
          <AlertTitle>Indisponible</AlertTitle>
          <AlertDescription>{action?.motif ? `${phrase(action.motif)}.` : "L'API n'indique pas si le coucher peut être décalé."}</AlertDescription>
        </Alert>
      ) : (
        <>
          {decision ? <BandeauDecision motif={action.motif} /> : null}
          {action.mode === 'raison' && option === null ? (
            <p className="text-muted-foreground text-sm">
              Coucher plus tard ou réveil repoussé : une raison d'au moins 50 caractères est demandée. Se coucher plus tôt reste libre.
            </p>
          ) : null}
          {option === null ? (
            <MenuOptions
              listes={{ demain: statut.engagements_demain ?? [], aujourdhui: statut.engagements_du_jour ?? [] }}
              maintenantMs={maintenant}
              choisir={setChoisie}
            />
          ) : (
            <>
              {nuit ? null : (
                <Button variant="ghost" size="sm" className="-ml-2 justify-self-start" onClick={() => setChoisie(null)}>
                  <ArrowLeft /> Autres options
                </Button>
              )}
              <FormulaireOption key={option} option={option} decisionDeNuit={decision} surTermine={() => fermer(false)} />
            </>
          )}
        </>
      )}
    </FenetreAdaptative>
  );
}
