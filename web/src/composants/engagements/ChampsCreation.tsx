import { SmilePlus } from 'lucide-react';
import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { DateLocale, EngagementAuCatalogue, JourSemaine } from '@/api/contrat';
import { useFocus } from '@/hooks/useFocus';
import { PREPARATIONS_MIN, reveilDe } from '@/lib/engagement';
import { type ChoixDeSuivi, engagementConnu, LIBELLE_MAX, premierJourDu, resumeDesJours, resumeDuSuivi, type Saisie } from '@/lib/gestesEngagements';
import { formaterDateCourte } from '@/lib/temps';
import { IconeEngagement } from './IconeEngagement';
import { SelecteurIcone } from './SelecteurIcone';

/**
 * 13/12 : les étiquettes du compte Todoist, lues quand le suivi par tâche est choisi, pour en
 * choisir une au lieu de la taper de mémoire. null : pas encore lues, ou Todoist injoignable (le
 * champ reste alors une saisie libre).
 */
function useEtiquettesTodoist(actif: boolean): string[] | null {
  const { api } = useFocus();
  const [etiquettes, setEtiquettes] = useState<string[] | null>(null);
  useEffect(() => {
    if (!actif) return;
    let perimee = false;
    api.etiquettesTodoist().then(
      (r) => {
        if (!perimee && r.connecte) setEtiquettes(r.etiquettes);
      },
      () => undefined,
    );
    return () => {
      perimee = true;
    };
  }, [api, actif]);
  return etiquettes;
}

const JOURS: [JourSemaine, string, string][] = [
  ['lun', 'L', 'lundi'],
  ['mar', 'M', 'mardi'],
  ['mer', 'M', 'mercredi'],
  ['jeu', 'J', 'jeudi'],
  ['ven', 'V', 'vendredi'],
  ['sam', 'S', 'samedi'],
  ['dim', 'D', 'dimanche'],
];
const SUIVIS: [ChoixDeSuivi, string][] = [
  ['aucun', 'Aucun'],
  ['coche', 'Tâche Todoist'],
];

/**
 * Ce qui définit un engagement créé ici. Seul le nom est obligatoire : sans heure il est dû dans la
 * journée, sans jour coché il ne vaut que ce jour-là, sans suivi il n'est pas mesuré. Chaque
 * réglage dit son effet à droite de son intitulé plutôt que dans une phrase d'aide.
 */
export function ChampsCreation({
  saisie,
  modifier,
  catalogue,
  aujourdhui,
  desactive,
}: {
  saisie: Saisie;
  modifier: (partie: Partial<Saisie>) => void;
  catalogue: EngagementAuCatalogue[];
  aujourdhui: DateLocale;
  desactive: boolean;
}) {
  const reveil = reveilDe(saisie.heure, saisie.preparationMin);
  const repete = saisie.jours.length > 0;
  // Le jour choisi n'est pas un jour de la règle : la répétition commence au premier qui en fait partie.
  const premier = repete && saisie.date ? premierJourDu(saisie.date, saisie.jours) : saisie.date;
  // Le nom d'un engagement de la configuration : c'est lui qu'on ajoute, avec sa preuve à lui.
  const connu = engagementConnu(saisie.libelle, catalogue);
  const etiquettes = useEtiquettesTodoist(saisie.suivi === 'coche' && !connu);
  const saisieEtiquette = saisie.etiquette.trim();
  const inconnue = etiquettes && saisieEtiquette && !etiquettes.includes(saisieEtiquette) ? saisieEtiquette : null;
  return (
    <>
      <div className="grid gap-2">
        <Label htmlFor="geste-nom">Nom</Label>
        <div className="flex gap-2">
          <Popover>
            <PopoverTrigger asChild>
              <Button type="button" variant="outline" size="icon" aria-label={saisie.icone ? 'Changer l’icône' : 'Choisir une icône'} disabled={desactive} className="shrink-0">
                <IconeEngagement nom={saisie.icone} className="size-4" secours={<SmilePlus className="text-muted-foreground size-4" aria-hidden />} />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 p-2">
              <SelecteurIcone valeur={saisie.icone} surChoix={(icone) => modifier({ icone })} />
            </PopoverContent>
          </Popover>
          <Input id="geste-nom" value={saisie.libelle} onChange={(e) => modifier({ libelle: e.target.value })} placeholder="ex. Lecture, Dentiste" maxLength={LIBELLE_MAX} autoComplete="off" disabled={desactive} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-2">
          <Label htmlFor="geste-jour">{repete ? 'À partir du' : 'Jour'}</Label>
          <Input id="geste-jour" type="date" min={aujourdhui} value={saisie.date} onChange={(e) => modifier({ date: e.target.value })} disabled={desactive} className="tabular-nums" />
        </div>
        <div className="grid gap-2">
          <div className="flex items-baseline justify-between gap-2">
            <Label htmlFor="geste-heure">Heure</Label>
            <span className="text-muted-foreground text-xs">{saisie.heure ? '' : 'sans heure'}</span>
          </div>
          <Input id="geste-heure" type="time" value={saisie.heure} onChange={(e) => modifier({ heure: e.target.value })} disabled={desactive} className="tabular-nums" />
        </div>
      </div>

      {/* Sans heure, il n'y a pas de réveil à régler : la préparation n'a pas lieu d'être. */}
      {saisie.heure ? (
        <div className="grid gap-2">
          <div className="flex items-baseline justify-between gap-3">
            <Label id="geste-preparation">Préparation</Label>
            <span className="text-muted-foreground text-xs tabular-nums" aria-live="polite">
              {reveil ? `Réveil à ${reveil.reveil}${reveil.veille ? ' (la veille)' : ''}` : ''}
            </span>
          </div>
          <ToggleGroup
            type="single"
            variant="outline"
            aria-labelledby="geste-preparation"
            value={String(saisie.preparationMin)}
            onValueChange={(v) => (v ? modifier({ preparationMin: Number(v) }) : undefined)}
            disabled={desactive}
            className="grid w-full grid-cols-6"
          >
            <ToggleGroupItem value="0" aria-label="Aucune préparation" className="text-xs">
              Aucune
            </ToggleGroupItem>
            {PREPARATIONS_MIN.map((m) => (
              <ToggleGroupItem key={m} value={String(m)} aria-label={`${m} minutes`} className="gap-1 tabular-nums">
                {m}
                <span className="text-muted-foreground text-xs">min</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      ) : null}

      <div className="grid gap-2">
        <div className="flex items-baseline justify-between gap-3">
          <Label id="geste-repeter">Répéter</Label>
          <span className="text-muted-foreground text-xs" aria-live="polite">
            {repete ? `${resumeDesJours(saisie.jours)}${premier !== saisie.date ? `, dès ${formaterDateCourte(premier)}` : ''}` : 'Ce jour-là seulement'}
          </span>
        </div>
        <ToggleGroup
          type="multiple"
          variant="outline"
          aria-labelledby="geste-repeter"
          value={saisie.jours}
          onValueChange={(jours) => modifier({ jours: jours as JourSemaine[] })}
          disabled={desactive}
          className="grid w-full grid-cols-7"
        >
          {JOURS.map(([jour, lettre, nom]) => (
            <ToggleGroupItem key={jour} value={jour} aria-label={nom}>
              {lettre}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {repete ? (
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="geste-jusqu" className="text-muted-foreground font-normal">
              Jusqu’au <span className="text-xs">(vide : sans fin)</span>
            </Label>
            <Input id="geste-jusqu" type="date" min={saisie.date || aujourdhui} value={saisie.jusqu} onChange={(e) => modifier({ jusqu: e.target.value })} disabled={desactive} className="w-40 shrink-0 tabular-nums" />
          </div>
        ) : null}
      </div>

      <div className="grid gap-2">
        <div className="flex items-baseline justify-between gap-3">
          <Label id="geste-suivi">Suivi</Label>
          {connu ? null : <span className="text-muted-foreground text-xs">{saisie.suivi === 'aucun' ? 'Il ne sera pas mesuré' : 'Fait quand la tâche est cochée'}</span>}
        </div>
        {connu ? (
          <p className="text-muted-foreground text-sm">
            « {connu.nom} » est un engagement de la configuration. {connu.suivi ? `${resumeDuSuivi(connu.suivi)}.` : 'Il n’est pas mesuré.'}
          </p>
        ) : (
          <>
            <ToggleGroup
              type="single"
              variant="outline"
              aria-labelledby="geste-suivi"
              value={saisie.suivi}
              onValueChange={(v) => (v ? modifier({ suivi: v as ChoixDeSuivi }) : undefined)}
              disabled={desactive}
              className="grid w-full grid-cols-2"
            >
              {SUIVIS.map(([valeur, libelle]) => (
                <ToggleGroupItem key={valeur} value={valeur} className="text-xs sm:text-sm">
                  {libelle}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            {saisie.suivi === 'coche' ? (
              <Input
                aria-label="Étiquette Todoist"
                value={saisie.etiquette}
                onChange={(e) => modifier({ etiquette: e.target.value })}
                placeholder="Étiquette Todoist de la tâche, ex. lecture"
                maxLength={100}
                autoComplete="off"
                list="etiquettes-todoist"
                disabled={desactive}
              />
            ) : null}
            {saisie.suivi === 'coche' && etiquettes ? (
              <>
                <datalist id="etiquettes-todoist">
                  {etiquettes.map((e) => (
                    <option key={e} value={e} />
                  ))}
                </datalist>
                {inconnue ? (
                  <p className="text-avertissement text-xs" data-testid="etiquette-inconnue">
                    Aucune étiquette « {inconnue} » dans Todoist : elle existera dès qu'une tâche la portera.
                  </p>
                ) : null}
              </>
            ) : null}
          </>
        )}
      </div>

      <div className="flex items-center justify-between gap-4">
        <div className="grid gap-0.5">
          <Label htmlFor="geste-facultatif">Facultatif</Label>
          <span id="geste-facultatif-aide" className="text-muted-foreground text-xs">
            Y renoncer ne demandera pas de raison.
          </span>
        </div>
        <Switch id="geste-facultatif" aria-describedby="geste-facultatif-aide" checked={saisie.facultatif} onCheckedChange={(facultatif) => modifier({ facultatif })} disabled={desactive} />
      </div>
    </>
  );
}
