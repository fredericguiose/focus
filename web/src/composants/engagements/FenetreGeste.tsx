import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { EngagementAuCatalogue, PrixException } from '@/api/contrat';
import { versErreurFocus } from '@/api/erreur';
import { ApercuPrix } from '@/composants/ApercuPrix';
import { FenetreAdaptative } from '@/composants/FenetreAdaptative';
import { FrictionNuit } from '@/composants/FrictionNuit';
import { useFocus } from '@/hooks/useFocus';
import { validerFriction } from '@/lib/decisionNuit';
import { type Action, actionDuGeste, avecHeure, confirmationDuGeste, type Geste, heureInitiale, joursDuGeste, titreDuGeste, verbeDuGeste } from '@/lib/gestesEngagements';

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
  const [heure, setHeure] = useState(() => heureInitiale(geste, catalogue, fuseau));
  const [raison, setRaison] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const action = actionDuGeste(geste, heure, catalogue);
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
      toast.success(confirmationDuGeste(geste), { description: joursDuGeste(geste) });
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
      {avecHeure(geste) ? (
        <div className="flex items-center justify-between gap-4">
          <div className="grid gap-0.5">
            <Label htmlFor="geste-heure">Heure</Label>
            {geste.type === 'changer_heure' ? null : <span className="text-muted-foreground text-xs">Vide : sans heure, il ne fixe pas le réveil.</span>}
          </div>
          <Input id="geste-heure" type="time" value={heure} onChange={(e) => setHeure(e.target.value)} disabled={envoi} className="w-28 shrink-0 tabular-nums" />
        </div>
      ) : null}
      {erreurPrix ? null : <ApercuPrix prix={prix ?? dernier} calcul={calcul} fuseau={fuseau} />}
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

/** Confirmation d'un geste de la page Engagements : heure, effet sur la nuit, raison si elle est exigée. */
export function FenetreGeste({ geste, catalogue, fuseau, surTermine }: { geste: Geste | null; catalogue: EngagementAuCatalogue[]; fuseau: string; surTermine: (fait: boolean) => void }) {
  return (
    <FenetreAdaptative etroite ouverte={geste !== null} surChangement={(o) => !o && surTermine(false)} titre={geste ? titreDuGeste(geste) : ''} description={geste ? joursDuGeste(geste) : undefined}>
      {geste ? <Contenu key={JSON.stringify(geste)} geste={geste} catalogue={catalogue} fuseau={fuseau} surTermine={surTermine} /> : null}
    </FenetreAdaptative>
  );
}
