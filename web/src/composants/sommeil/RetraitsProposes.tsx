import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import type { PrixException } from '@/api/contrat';
import { type ErreurFocus, versErreurFocus } from '@/api/erreur';
import { Button } from '@/components/ui/button';
import { ErreurAffichee } from '@/composants/ErreurAffichee';
import { FrictionNuit, frictionRemplie } from '@/composants/FrictionNuit';
import { useFocus } from '@/hooks/useFocus';
import { RAISON_MIN } from '@/lib/decisionNuit';
import { formaterDuree, formaterHeure } from '@/lib/temps';

type Retrait = NonNullable<PrixException['retirables']>[number];

/**
 * 12/12 (« proposer de retirer les engagements du lendemain qui peuvent l'être ») : avant de
 * descendre sous le plancher, ce que chaque retrait rend en sommeil. Le retrait se fait ici, avec
 * sa raison s'il en faut une ; `surRetire` relance le prix de la demande en cours.
 */
export function RetraitsProposes({ retraits, fuseau, surRetire }: { retraits: Retrait[]; fuseau: string; surRetire: () => void }) {
  const { api, rafraichir } = useFocus();
  const [choisi, setChoisi] = useState<string | null>(null);
  const [raison, setRaison] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<ErreurFocus | null>(null);
  if (retraits.length === 0) return null;

  async function retirer(r: Retrait) {
    setEnvoi(true);
    setErreur(null);
    try {
      await api.enregistrerException({
        demande: { type: 'retire', date: r.date, engagement: r.engagement },
        friction: r.raisonExigee ? { raison: raison.trim() } : undefined,
      });
      toast.success(`${r.nom} retiré demain`, { description: `Lever à ${formaterHeure(r.leverApres, fuseau)}` });
      setChoisi(null);
      setRaison('');
      await rafraichir();
      surRetire();
    } catch (e) {
      setErreur(versErreurFocus(e));
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <section aria-label="Dormir plus en retirant un engagement" className="grid gap-2 rounded-lg border p-3">
      <h3 className="text-sm font-medium">Pour dormir plus, sans descendre plus bas</h3>
      <ul className="grid gap-3">
        {retraits.map((r) => (
          <li key={r.engagement} className="grid gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm">
                Retirer <span className="font-medium">{r.nom}</span> demain :{' '}
                <span className="text-succes font-medium whitespace-nowrap">{formaterDuree(r.gainMin)} de sommeil en plus</span>
                <span className="text-muted-foreground whitespace-nowrap"> · lever à {formaterHeure(r.leverApres, fuseau)}</span>
              </p>
              {choisi !== r.engagement ? (
                <Button type="button" size="sm" variant="outline" disabled={envoi} onClick={() => (r.raisonExigee ? setChoisi(r.engagement) : void retirer(r))}>
                  Retirer {r.nom}
                </Button>
              ) : null}
            </div>
            {choisi === r.engagement ? (
              <div className="grid gap-3">
                <FrictionNuit raison={raison} onRaison={setRaison} desactive={envoi} />
                <div className="flex flex-wrap justify-end gap-2">
                  <Button type="button" size="sm" variant="ghost" disabled={envoi} onClick={() => setChoisi(null)}>
                    Annuler
                  </Button>
                  <Button type="button" size="sm" disabled={envoi || !frictionRemplie(raison, RAISON_MIN)} onClick={() => void retirer(r)}>
                    {envoi ? <Loader2 className="animate-spin" /> : null}
                    Retirer {r.nom}
                  </Button>
                </div>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      <ErreurAffichee erreur={erreur} />
    </section>
  );
}
