import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import type { DemandeException } from '@/api/contrat';
import { type ErreurFocus, versErreurFocus } from '@/api/erreur';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ApercuPrix } from '@/composants/ApercuPrix';
import { ErreurAffichee } from '@/composants/ErreurAffichee';
import { FenetreAdaptative } from '@/composants/FenetreAdaptative';
import { Champ } from '@/composants/formulaire';
import { FrictionNuit, frictionRemplie } from '@/composants/FrictionNuit';
import { RetraitsProposes } from '@/composants/sommeil/RetraitsProposes';
import { useApercuPrix } from '@/hooks/useApercuPrix';
import { useFocus, useHeureServeur, useStatut } from '@/hooks/useFocus';
import { RAISON_MIN } from '@/lib/decisionNuit';
import { heuresProposees, nomDuMode } from '@/lib/nuit';
import { formaterHeure } from '@/lib/temps';

function Formulaire({ surTermine, surRenoncer }: { surTermine: () => void; surRenoncer: () => void }) {
  const { api, rafraichir } = useFocus();
  const statut = useStatut();
  const maintenant = useHeureServeur();
  const j = statut.journee;
  const action = statut.actions?.decaler_coucher;
  const verrou = action?.mode === 'verrou';
  // Après le verrou, un report se compte à partir de maintenant ; avant, à partir du coucher en cours.
  const [depuis] = useState(() => (verrou ? maintenant : Date.parse(j.coucherApplique)));
  const pas = verrou ? [10, 20, 30].filter((m) => m <= (action?.pas_max_min ?? 30)) : [15, 30, 60];
  const limite = verrou ? depuis + (action?.pas_max_min ?? 30) * 60_000 : undefined;
  const choix = heuresProposees(depuis, pas, j.fuseau, limite);

  const [heure, setHeure] = useState(() => (verrou ? (choix.at(-1)?.heure ?? '') : ''));
  const [raison, setRaison] = useState('');
  const [phrase, setPhrase] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<ErreurFocus | null>(null);

  const demande: DemandeException | null = heure ? { type: 'coucher', nuit: j.date, heure } : null;
  const apercu = useApercuPrix(demande ? JSON.stringify(demande) : null, () => demande);
  const prix = apercu.prix;
  // L'API reste juge : c'est son prix qui dit la friction, sa longueur et la phrase à recopier.
  const exigee = prix !== null && prix.friction !== 'aucune';
  const minimum = prix?.raisonMin ?? RAISON_MIN;
  const attendue = prix?.phraseAttendue;
  const recevable = prix !== null && (prix.admissible || prix.frictionManquante === true);
  const remplie = !exigee || frictionRemplie(raison, minimum, attendue ? { attendue, saisie: phrase } : undefined);
  const peutValider = demande !== null && recevable && !apercu.calcul && !envoi && remplie;

  async function valider() {
    if (!demande) return;
    setEnvoi(true);
    setErreur(null);
    try {
      await api.enregistrerException({
        demande,
        friction: exigee ? { raison: raison.trim(), ...(attendue ? { phrase: phrase.trim() } : {}) } : undefined,
      });
      toast.success(`Coucher à ${heure}`, { description: verrou ? 'La soirée est rouverte jusque-là.' : undefined });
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
        <Champ
          id="coucher-heure"
          libelle="Nouvelle heure de coucher"
          aide={verrou && limite !== undefined ? `Au plus tard ${formaterHeure(new Date(limite).toISOString(), j.fuseau)} : un report à la fois.` : `En cours : ${formaterHeure(j.coucherApplique, j.fuseau)}`}
        >
          <Input id="coucher-heure" type="time" value={heure} onChange={(e) => setHeure(e.target.value)} className="tabular-nums" />
          <div className="flex flex-wrap gap-2">
            {choix.map((c) => (
              <Button key={c.minutes} type="button" variant={heure === c.heure ? 'secondary' : 'outline'} size="sm" onClick={() => setHeure(c.heure)}>
                +{c.minutes === 60 ? '1 h' : `${c.minutes} min`}
              </Button>
            ))}
          </div>
        </Champ>
      </fieldset>

      <ApercuPrix prix={prix} calcul={apercu.calcul} fuseau={j.fuseau} vide="L’effet sur la nuit s’affiche dès que l’heure est choisie." />
      <ErreurAffichee erreur={apercu.erreur} />

      {prix?.retirables ? <RetraitsProposes retraits={prix.retirables} fuseau={j.fuseau} surRetire={apercu.recalculer} /> : null}
      {prix?.sousPlancherPossible ? (
        <div className="grid gap-1.5 rounded-lg border border-dashed p-3">
          <p className="text-muted-foreground text-sm">Aller plus loin, c'est renoncer au coucher de cette nuit.</p>
          <Button type="button" variant="outline" size="sm" className="justify-self-start" onClick={surRenoncer}>
            {nomDuMode(statut.actions?.sous_plancher?.plancher_min)}…
          </Button>
        </div>
      ) : null}

      {exigee && recevable ? (
        <FrictionNuit
          raison={raison}
          onRaison={setRaison}
          desactive={envoi}
          minimum={minimum}
          phrase={attendue ? { attendue, saisie: phrase, surSaisie: setPhrase } : undefined}
        />
      ) : null}

      <ErreurAffichee erreur={erreur} />
      <Button type="submit" size="lg" disabled={!peutValider}>
        {envoi ? <Loader2 className="animate-spin" /> : null}
        {verrou ? 'Reculer le coucher' : "Changer l'heure"}
      </Button>
    </form>
  );
}

/**
 * Changer l'heure du coucher (page Sommeil, spec §3). L'état vient de l'API : avant l'ouverture et
 * pendant la soirée, une raison ; après le verrou (12/12, si la configuration le prévoit), un report
 * court à la fois, avec une raison plus longue et une phrase à recopier.
 */
export function ChangerCoucher({ ouverte, surChangement, surRenoncer }: { ouverte: boolean; surChangement: (ouverte: boolean) => void; surRenoncer: () => void }) {
  const statut = useStatut();
  const action = statut.actions?.decaler_coucher;
  const verrou = action?.mode === 'verrou';
  return (
    <FenetreAdaptative
      ouverte={ouverte}
      surChangement={surChangement}
      titre={verrou ? 'Reculer le coucher' : "Changer l'heure du coucher"}
      description={
        verrou
          ? 'Le verrou est posé. Le coucher recule encore, un petit pas à la fois, et chaque pas se paie.'
          : action?.mode === 'decision_de_nuit'
            ? 'La soirée est ouverte : une raison à chaque report, autant de fois que nécessaire.'
            : 'Se coucher plus tôt est libre ; plus tard demande une raison.'
      }
    >
      {ouverte ? (
        <Formulaire
          surTermine={() => surChangement(false)}
          surRenoncer={() => {
            surChangement(false);
            surRenoncer();
          }}
        />
      ) : null}
    </FenetreAdaptative>
  );
}
