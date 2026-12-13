import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { DateLocale, EngagementAuCatalogue, PrixException } from '@/api/contrat';
import { versErreurFocus } from '@/api/erreur';
import { ApercuPrix } from '@/composants/ApercuPrix';
import { FenetreAdaptative } from '@/composants/FenetreAdaptative';
import { FrictionNuit } from '@/composants/FrictionNuit';
import { ChampsCreation } from './ChampsCreation';
import { useFocus } from '@/hooks/useFocus';
import { validerFriction } from '@/lib/decisionNuit';
import {
  type Action,
  actionDuGeste,
  avecHeure,
  choixDeLaPortee,
  confirmationDuGeste,
  type Geste,
  heureFacultative,
  heureInitiale,
  joursDuGeste,
  manqueALaCreation,
  resumeDeLaCreation,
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
      const prix =
        a.type === 'deplacement'
          ? api.prixDeplacement(a.corps).then((p) => [p.retrait, p.ajout])
          : a.type === 'suite'
            ? api.prixDecalageSuite(a.corps).then((p) => [p])
            : api.prixException({ demande: a.demande }).then((p) => [p]);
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

function Contenu({
  geste,
  catalogue,
  fuseau,
  aujourdhui,
  surTermine,
}: {
  geste: Geste;
  catalogue: EngagementAuCatalogue[];
  fuseau: string;
  aujourdhui: DateLocale;
  surTermine: (fait: boolean) => void;
}) {
  const { api, rafraichir } = useFocus();
  const [saisie, setSaisie] = useState(() => saisieInitiale(geste, catalogue, fuseau));
  const modifier = (partie: Partial<Saisie>) => setSaisie((s) => ({ ...s, ...partie }));
  const [raison, setRaison] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  // Changer l'heure pour la même heure ne change rien : rien à valider.
  const inchangee = geste.type === 'changer_heure' && saisie.heure === heureInitiale(geste, catalogue, fuseau);
  const action = inchangee ? null : actionDuGeste(geste, saisie, catalogue);
  // Création incomplète : la fenêtre dit ce qui manque à la place de l'effet sur la nuit.
  const manque = geste.type === 'creer' ? manqueALaCreation(saisie) : null;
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
      else if (action.type === 'suite') await api.decalerSuite({ ...action.corps, friction: fournie });
      else await api.enregistrerException({ demande: action.demande, friction: fournie });
      // L'icône est un réglage d'affichage à part : son échec n'annule pas l'engagement créé.
      if (geste.type === 'creer' && saisie.icone && action.type === 'exception' && action.demande.type === 'ajoute') {
        await api.choisirIcone(action.demande.libelle, saisie.icone).catch(() => toast.error('Icône non enregistrée'));
      }
      toast.success(confirmationDuGeste(geste, saisie), { description: geste.type === 'creer' ? resumeDeLaCreation(saisie) : joursDuGeste(geste) });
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
        <ChampsCreation saisie={saisie} modifier={modifier} catalogue={catalogue} aujourdhui={aujourdhui} desactive={envoi} />
      ) : avecHeure(geste) ? (
        <>
          {choixDeLaPortee(geste) ? (
            <ToggleGroup
              type="single"
              variant="outline"
              aria-label="Jours concernés"
              value={saisie.portee}
              onValueChange={(v) => (v ? modifier({ portee: v as Saisie['portee'] }) : undefined)}
              disabled={envoi}
              className="grid w-full grid-cols-2"
            >
              <ToggleGroupItem value="jour">Ce jour-là</ToggleGroupItem>
              <ToggleGroupItem value="suite">Ce jour et les suivants</ToggleGroupItem>
            </ToggleGroup>
          ) : null}
          <div className="flex items-center justify-between gap-4">
            <div className="grid gap-0.5">
              <Label htmlFor="geste-heure">Heure</Label>
              {heureFacultative(geste) || saisie.portee === 'suite' ? <span className="text-muted-foreground text-xs">Vide : sans heure, il ne fixe pas le réveil.</span> : null}
              {geste.type === 'changer_heure' && geste.engagement.obligatoire ? <span className="text-muted-foreground text-xs">Obligatoire : une raison est demandée.</span> : null}
            </div>
            <Input id="geste-heure" type="time" value={saisie.heure} onChange={(e) => modifier({ heure: e.target.value })} disabled={envoi} className="w-28 shrink-0 tabular-nums" />
          </div>
        </>
      ) : null}
      {erreurPrix ? null : <ApercuPrix prix={prix ?? dernier} calcul={calcul} fuseau={fuseau} vide={inchangee ? 'Choisissez une autre heure.' : manque ?? undefined} />}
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
export function FenetreGeste({
  geste,
  catalogue,
  fuseau,
  aujourdhui,
  surTermine,
}: {
  geste: Geste | null;
  catalogue: EngagementAuCatalogue[];
  fuseau: string;
  /** Premier jour qu'on peut choisir pour un nouvel engagement. */
  aujourdhui: DateLocale;
  surTermine: (fait: boolean) => void;
}) {
  return (
    <FenetreAdaptative etroite ouverte={geste !== null} surChangement={(o) => !o && surTermine(false)} titre={geste ? titreDuGeste(geste) : ''} description={geste ? joursDuGeste(geste) : undefined}>
      {geste ? <Contenu key={JSON.stringify(geste)} geste={geste} catalogue={catalogue} fuseau={fuseau} aujourdhui={aujourdhui} surTermine={surTermine} /> : null}
    </FenetreAdaptative>
  );
}
