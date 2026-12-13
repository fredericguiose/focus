import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { EngagementAuCatalogue, PrixException } from '@/api/contrat';
import { versErreurFocus } from '@/api/erreur';
import { ApercuPrix } from '@/composants/ApercuPrix';
import { FenetreAdaptative } from '@/composants/FenetreAdaptative';
import { FrictionNuit } from '@/composants/FrictionNuit';
import { useFocus } from '@/hooks/useFocus';
import { validerFriction } from '@/lib/decisionNuit';
import { PREPARATIONS_MIN, reveilDe } from '@/lib/engagement';
import {
  type Action,
  actionDuGeste,
  avecHeure,
  confirmationDuGeste,
  type Geste,
  heureFacultative,
  heureInitiale,
  joursDuGeste,
  LIBELLE_MAX,
  type Saisie,
  saisieInitiale,
  titreDuGeste,
  verbeDuGeste,
} from '@/lib/gestesEngagements';

const DELAI_APERCU_MS = 350;

/**
 * Le prix du geste : une nuit, ou deux pour un déplacement (celle du jour quitté, celle du jour
 * d'arrivée). `dernier` est le dernier prix reçu, même s'il répond à une saisie précédente : il
 * reste affiché, estompé, pendant que le nouveau se calcule.
 */
function usePrix(action: Action | null) {
  const { api } = useFocus();
  const cle = action ? JSON.stringify(action) : null;
  const [etat, setEtat] = useState<{ cle: string | null; prix: PrixException[] | null; erreur: string | null }>({ cle: null, prix: null, erreur: null });
  useEffect(() => {
    if (cle === null) return;
    let annule = false;
    const id = setTimeout(() => {
      const a = JSON.parse(cle) as Action;
      const prix = a.type === 'deplacement' ? api.prixDeplacement(a.corps).then((p) => [p.retrait, p.ajout]) : api.prixException({ demande: a.demande }).then((p) => [p]);
      prix.then(
        (p) => {
          if (!annule) setEtat({ cle, prix: p, erreur: null });
        },
        (e: unknown) => {
          if (!annule) setEtat({ cle, prix: null, erreur: versErreurFocus(e).message });
        },
      );
    }, DELAI_APERCU_MS);
    return () => {
      annule = true;
      clearTimeout(id);
    };
  }, [api, cle]);
  const aJour = etat.cle === cle;
  const calcul = cle !== null && !aJour;
  return { prix: aJour ? etat.prix : null, dernier: calcul ? etat.prix : null, erreur: aJour ? etat.erreur : null, calcul };
}

function Contenu({ geste, catalogue, fuseau, surTermine }: { geste: Geste; catalogue: EngagementAuCatalogue[]; fuseau: string; surTermine: (fait: boolean) => void }) {
  const { api, rafraichir } = useFocus();
  const [saisie, setSaisie] = useState(() => saisieInitiale(geste, catalogue, fuseau));
  const modifier = (partie: Partial<Saisie>) => setSaisie((s) => ({ ...s, ...partie }));
  const [raison, setRaison] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  // Changer l'heure pour la même heure ne change rien : rien à valider.
  const inchangee = geste.type === 'changer_heure' && saisie.heure === heureInitiale(geste, catalogue, fuseau);
  const action = inchangee ? null : actionDuGeste(geste, saisie, catalogue);
  const reveil = geste.type === 'creer' ? reveilDe(saisie.heure, saisie.preparationMin) : null;
  const { prix, dernier, erreur: erreurPrix, calcul } = usePrix(action);
  const raisonExigee = prix?.some((p) => p.friction === 'raison') ?? false;
  const friction = validerFriction(raison);
  const recevable = prix !== null && prix.every((p) => p.admissible || p.frictionManquante === true);
  const peutValider = action !== null && recevable && !envoi && (!raisonExigee || friction.valide);

  async function valider() {
    if (!action) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const fournie = raisonExigee ? { raison: raison.trim() } : undefined;
      // Un déplacement est écrit en une seule opération par l'API : tout, ou rien.
      if (action.type === 'deplacement') await api.deplacer({ ...action.corps, friction: fournie });
      else await api.enregistrerException({ demande: action.demande, friction: fournie });
      toast.success(confirmationDuGeste(geste, saisie), { description: joursDuGeste(geste) });
      await rafraichir();
      surTermine(true);
    } catch (e) {
      setErreur(versErreurFocus(e).message);
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (peutValider) void valider();
      }}
    >
      {geste.type === 'creer' ? (
        <div className="grid gap-2">
          <Label htmlFor="geste-nom">Nom</Label>
          <Input id="geste-nom" value={saisie.libelle} onChange={(e) => modifier({ libelle: e.target.value })} placeholder="ex. Dentiste" maxLength={LIBELLE_MAX} autoComplete="off" disabled={envoi} />
        </div>
      ) : null}
      {avecHeure(geste) ? (
        <div className="flex items-center justify-between gap-4">
          <div className="grid gap-0.5">
            <Label htmlFor="geste-heure">Heure</Label>
            {heureFacultative(geste) ? <span className="text-muted-foreground text-xs">Vide : sans heure, il ne fixe pas le réveil.</span> : null}
            {geste.type === 'changer_heure' && geste.engagement.obligatoire ? <span className="text-muted-foreground text-xs">Obligatoire : une raison est demandée.</span> : null}
          </div>
          <Input id="geste-heure" type="time" value={saisie.heure} onChange={(e) => modifier({ heure: e.target.value })} disabled={envoi} className="w-28 shrink-0 tabular-nums" />
        </div>
      ) : null}
      {geste.type === 'creer' ? (
        <>
          <div className="grid gap-2">
            <div className="flex items-baseline justify-between gap-3">
              <Label id="geste-preparation">Préparation</Label>
              {/* Ce que la préparation règle, dit par son résultat. */}
              <span className="text-muted-foreground text-xs tabular-nums" aria-live="polite">
                {reveil ? `Réveil à ${reveil.reveil}${reveil.veille ? ' (la veille)' : ''}` : 'Temps entre le réveil et l’heure'}
              </span>
            </div>
            <ToggleGroup
              type="single"
              variant="outline"
              aria-labelledby="geste-preparation"
              value={String(saisie.preparationMin)}
              onValueChange={(v) => (v ? modifier({ preparationMin: Number(v) }) : undefined)}
              disabled={envoi}
              className="grid w-full grid-cols-5"
            >
              {PREPARATIONS_MIN.map((m) => (
                <ToggleGroupItem key={m} value={String(m)} aria-label={`${m} minutes`} className="tabular-nums">
                  {m}
                  <span className="text-muted-foreground text-xs">min</span>
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
          <div className="flex items-center justify-between gap-4">
            <div className="grid gap-0.5">
              <Label htmlFor="geste-facultatif">Facultatif</Label>
              <span id="geste-facultatif-aide" className="text-muted-foreground text-xs">
                Y renoncer ne demandera pas de raison.
              </span>
            </div>
            <Switch id="geste-facultatif" aria-describedby="geste-facultatif-aide" checked={saisie.facultatif} onCheckedChange={(facultatif) => modifier({ facultatif })} disabled={envoi} />
          </div>
        </>
      ) : null}
      {erreurPrix ? null : <ApercuPrix prix={prix ?? dernier} calcul={calcul} fuseau={fuseau} vide={inchangee ? 'Choisissez une autre heure.' : undefined} />}
      {raisonExigee ? <FrictionNuit raison={raison} onRaison={setRaison} desactive={envoi} /> : null}
      {erreur || erreurPrix ? (
        <Alert variant="destructive">
          <AlertDescription>{erreur ?? erreurPrix}</AlertDescription>
        </Alert>
      ) : null}
      {/* Le bouton dit ce qu'il fait ; au téléphone il vient en premier, sur toute la largeur. */}
      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={() => surTermine(false)} disabled={envoi}>
          Annuler
        </Button>
        <Button type="submit" variant={geste.type === 'retirer' ? 'destructive' : 'default'} disabled={!peutValider}>
          {envoi ? 'Enregistrement…' : verbeDuGeste(geste)}
        </Button>
      </div>
    </form>
  );
}

/** Confirmation d'un geste de la page Engagements : saisie (heure ; nom et préparation pour un nouvel engagement), effet sur la nuit, raison si elle est exigée. */
export function FenetreGeste({ geste, catalogue, fuseau, surTermine }: { geste: Geste | null; catalogue: EngagementAuCatalogue[]; fuseau: string; surTermine: (fait: boolean) => void }) {
  return (
    <FenetreAdaptative etroite ouverte={geste !== null} surChangement={(o) => !o && surTermine(false)} titre={geste ? titreDuGeste(geste) : ''} description={geste ? joursDuGeste(geste) : undefined}>
      {geste ? <Contenu key={JSON.stringify(geste)} geste={geste} catalogue={catalogue} fuseau={fuseau} surTermine={surTermine} /> : null}
    </FenetreAdaptative>
  );
}
