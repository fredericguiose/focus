import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import type { DemandeException } from '@/api/contrat';
import { type ErreurFocus, versErreurFocus } from '@/api/erreur';
import { Button } from '@/components/ui/button';
import { ErreurAffichee } from '@/composants/ErreurAffichee';
import { FenetreAdaptative } from '@/composants/FenetreAdaptative';
import { FrictionNuit, frictionRemplie } from '@/composants/FrictionNuit';
import { RetraitsProposes } from '@/composants/sommeil/RetraitsProposes';
import { useApercuPrix } from '@/hooks/useApercuPrix';
import { useFocus, useStatut } from '@/hooks/useFocus';
import { RAISON_MIN } from '@/lib/decisionNuit';
import { nomDuMode } from '@/lib/nuit';
import { formaterHeure } from '@/lib/temps';
import { phrase as enPhrase } from '@/lib/texte';

/** Ce que le mode change, en toutes lettres : rien n'est découvert après coup. */
function Consequences() {
  const statut = useStatut();
  const j = statut.journee;
  const effets = statut.actions?.sous_plancher?.effets;
  const lignes = [
    `Plus de coucher cette nuit : rien ne se verrouille avant le lever, à ${formaterHeure(j.leverSuivant, j.fuseau)}.`,
    'La nuit compte pour une nuit entière de dette, jusqu’à « Je vais dormir ».',
    ...(effets?.noir_et_blanc ? ['L’écran du PC passe en noir et blanc tant que le mode dure.'] : []),
    ...(effets && effets.ferme.length > 0 ? [`${effets.ferme.join(', ')} : fermé sur le PC tant que le mode dure.`] : []),
    'L’entrée dans le mode est notée, avec votre raison, et comptée au bilan de la semaine.',
  ];
  return (
    <ul className="grid gap-1.5 text-sm">
      {lignes.map((l) => (
        <li key={l} className="flex gap-2">
          <span aria-hidden className="bg-avertissement mt-2 size-1.5 shrink-0 rounded-full" />
          <span className="text-pretty">{l}</span>
        </li>
      ))}
    </ul>
  );
}

function Formulaire({ surTermine }: { surTermine: () => void }) {
  const { api, rafraichir } = useFocus();
  const statut = useStatut();
  const j = statut.journee;
  const [raison, setRaison] = useState('');
  const [phrase, setPhrase] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<ErreurFocus | null>(null);

  const demande: DemandeException = { type: 'sous_plancher', nuit: j.date };
  const apercu = useApercuPrix(JSON.stringify(demande), () => demande);
  const prix = apercu.prix;
  const minimum = prix?.raisonMin ?? RAISON_MIN;
  const attendue = prix?.phraseAttendue;
  const recevable = prix !== null && (prix.admissible || prix.frictionManquante === true);
  const peutValider = recevable && !apercu.calcul && !envoi && frictionRemplie(raison, minimum, attendue ? { attendue, saisie: phrase } : undefined);
  const nom = nomDuMode(statut.actions?.sous_plancher?.plancher_min);

  async function valider() {
    setEnvoi(true);
    setErreur(null);
    try {
      await api.enregistrerException({ demande, friction: { raison: raison.trim(), ...(attendue ? { phrase: phrase.trim() } : {}) } });
      toast.success(`${nom} : plus de coucher cette nuit`, { description: '« Je vais dormir » y met fin.' });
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
      <Consequences />
      {prix?.retirables ? <RetraitsProposes retraits={prix.retirables} fuseau={j.fuseau} surRetire={apercu.recalculer} /> : null}
      <ErreurAffichee erreur={apercu.erreur} />
      {prix && !recevable && prix.motifRefus ? <p className="text-destructive text-sm">{enPhrase(prix.motifRefus)}.</p> : null}
      {recevable ? (
        <FrictionNuit
          raison={raison}
          onRaison={setRaison}
          desactive={envoi}
          minimum={minimum}
          phrase={attendue ? { attendue, saisie: phrase, surSaisie: setPhrase } : undefined}
        />
      ) : null}
      <ErreurAffichee erreur={erreur} />
      <Button type="submit" size="lg" variant="destructive" disabled={!peutValider}>
        {envoi || apercu.calcul ? <Loader2 className="animate-spin" /> : null}
        Renoncer au coucher
      </Button>
    </form>
  );
}

/**
 * 12/12, mode « −6 h » : renoncer au coucher de la nuit. La friction la plus forte ; avant elle,
 * ce qu'on peut retirer demain pour dormir plus, et ce que le mode change tant qu'il dure.
 */
export function RenoncerCoucher({ ouverte, surChangement }: { ouverte: boolean; surChangement: (ouverte: boolean) => void }) {
  const statut = useStatut();
  return (
    <FenetreAdaptative
      ouverte={ouverte}
      surChangement={surChangement}
      titre={nomDuMode(statut.actions?.sous_plancher?.plancher_min)}
      description="Renoncer au coucher de cette nuit. On en sort par « Je vais dormir », au plus tard au lever."
    >
      {ouverte ? <Formulaire surTermine={() => surChangement(false)} /> : null}
    </FenetreAdaptative>
  );
}
