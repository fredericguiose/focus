import { CircleCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { EngagementAuCatalogue, PrixException } from '@/api/contrat';
import { versErreurFocus } from '@/api/erreur';
import { ApercuPrix } from '@/composants/ApercuPrix';
import { FenetreAdaptative } from '@/composants/FenetreAdaptative';
import { Champ } from '@/composants/formulaire';
import { FrictionNuit } from '@/composants/FrictionNuit';
import { useFocus, useHeureServeur } from '@/hooks/useFocus';
import { validerFriction } from '@/lib/decisionNuit';
import { type Action, actionDuGeste, avecHeure, confirmationDuGeste, type Geste, heureInitiale, joursDuGeste, titreDuGeste } from '@/lib/gestesEngagements';
import { formaterDate } from '@/lib/temps';

const DELAI_APERCU_MS = 350;

/** Le changement est recevable et ne touche ni au coucher ni au lever. */
const sansEffet = (p: PrixException) => (p.admissible || p.frictionManquante === true) && p.coucherAvant === p.coucherApres && p.leverAvant === p.leverApres;

/** Le prix du geste : une nuit, ou deux pour un déplacement (celle du jour quitté, celle du jour d'arrivée). */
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
  return { prix: aJour ? etat.prix : null, erreur: aJour ? etat.erreur : null, calcul: cle !== null && !aJour };
}

function Contenu({ geste, catalogue, fuseau, surTermine }: { geste: Geste; catalogue: EngagementAuCatalogue[]; fuseau: string; surTermine: (fait: boolean) => void }) {
  const { api, rafraichir } = useFocus();
  const maintenant = useHeureServeur();
  const [heure, setHeure] = useState(() => heureInitiale(geste, catalogue, fuseau));
  const [raison, setRaison] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  const action = actionDuGeste(geste, heure, catalogue);
  const { prix, erreur: erreurPrix, calcul } = usePrix(action);
  const raisonExigee = prix?.some((p) => p.friction === 'raison') ?? false;
  const friction = validerFriction(raison);
  const recevable = prix !== null && prix.every((p) => p.admissible || p.frictionManquante === true);
  const peutValider = action !== null && recevable && !envoi && (!raisonExigee || friction.valide);
  const etapes = geste.type === 'deplacer' ? [`Retirer de ${formaterDate(geste.de)}`, `Ajouter ${formaterDate(geste.vers)}`] : [null];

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
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (peutValider) void valider();
      }}
    >
      {avecHeure(geste) ? (
        <Champ id="geste-heure" libelle="Heure" aide={geste.type === 'changer_heure' ? undefined : 'Laisser vide : sans heure, il ne fixe pas le réveil.'}>
          <Input id="geste-heure" type="time" value={heure} onChange={(e) => setHeure(e.target.value)} disabled={envoi} className="w-32" />
        </Champ>
      ) : null}
      {etapes.map((etape, i) => {
        const p = prix?.[i] ?? null;
        // Sans effet sur la nuit : une ligne suffit, pas trois cases qui répètent les mêmes heures.
        if (p && sansEffet(p)) {
          return (
            <p key={etape ?? 'seule'} className="bg-muted/40 flex items-start gap-2 rounded-xl border p-3 text-sm">
              <CircleCheck className="text-succes mt-0.5 size-4 shrink-0" aria-hidden />
              <span>
                {etape ? <span className="font-medium">{etape} : </span> : null}
                {etape ? 'le' : 'Le'} coucher et le lever ne changent pas.
              </span>
            </p>
          );
        }
        return (
          <div key={etape ?? 'seule'} className="grid gap-2">
            {etape ? <p className="text-sm font-medium">{etape}</p> : null}
            <ApercuPrix prix={p} calcul={calcul} fuseau={fuseau} maintenantMs={maintenant} frictionValide={friction.valide} />
          </div>
        );
      })}
      {raisonExigee ? <FrictionNuit raison={raison} onRaison={setRaison} desactive={envoi} /> : null}
      {erreur || erreurPrix ? (
        <Alert variant="destructive">
          <AlertDescription>{erreur ?? erreurPrix}</AlertDescription>
        </Alert>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={() => surTermine(false)} disabled={envoi}>
          Annuler
        </Button>
        <Button type="submit" disabled={!peutValider}>
          {envoi ? 'Enregistrement…' : 'Valider'}
        </Button>
      </div>
    </form>
  );
}

/** Confirmation d'un geste de la page Engagements : heure, prix, raison si elle est exigée. */
export function FenetreGeste({ geste, catalogue, fuseau, surTermine }: { geste: Geste | null; catalogue: EngagementAuCatalogue[]; fuseau: string; surTermine: (fait: boolean) => void }) {
  return (
    <FenetreAdaptative ouverte={geste !== null} surChangement={(o) => !o && surTermine(false)} titre={geste ? titreDuGeste(geste) : ''} description={geste ? joursDuGeste(geste) : undefined}>
      {geste ? <Contenu key={JSON.stringify(geste)} geste={geste} catalogue={catalogue} fuseau={fuseau} surTermine={surTermine} /> : null}
    </FenetreAdaptative>
  );
}
