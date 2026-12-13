import { Check, Loader2, Plus } from 'lucide-react';
import { useState } from 'react';

import type { AppBloquee, GroupeApps } from '@/api/contrat';
import { type ErreurFocus, versErreurFocus } from '@/api/erreur';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ErreurAffichee } from '@/composants/ErreurAffichee';
import { useFocus } from '@/hooks/useFocus';
import { basculerMonGroupe, etatMonGroupe, groupeDuChoix } from '@/lib/mesGroupes';
import { cn } from '@/lib/utils';

/**
 * Ses groupes d'apps, à l'ouverture d'une session (12/12 : « créer des groupes moi même au lieu de
 * groupe imposée. Et faire des préselections »). Un toucher coche les apps du groupe ; le choix en
 * cours se garde comme nouveau groupe, sans quitter la fenêtre.
 */
export function MesGroupes({
  groupes,
  bloquees,
  choisies,
  surChoix,
  surGroupes,
}: {
  groupes: GroupeApps[];
  bloquees: AppBloquee[];
  choisies: string[];
  surChoix: (apps: string[]) => void;
  surGroupes: (groupes: GroupeApps[]) => void;
}) {
  const { api } = useFocus();
  const [saisie, setSaisie] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<ErreurFocus | null>(null);
  const aGarder = choisies.length > 0 && !groupeDuChoix(groupes, choisies);

  async function garder() {
    const nom = (saisie ?? '').trim();
    if (!nom) return;
    setEnvoi(true);
    setErreur(null);
    try {
      const reponse = await api.enregistrerGroupesApps([...groupes, { nom, apps: choisies, preselection: false }]);
      surGroupes(reponse.groupes);
      setSaisie(null);
    } catch (e) {
      setErreur(versErreurFocus(e));
    } finally {
      setEnvoi(false);
    }
  }

  if (groupes.length === 0 && !aGarder) return null;
  return (
    <div className="grid gap-2">
      {groupes.length > 0 ? (
        <div role="group" aria-label="Mes groupes" className="flex flex-wrap gap-2">
          {groupes.map((g) => {
            const etat = etatMonGroupe(g, bloquees, choisies);
            return (
              <Button
                key={g.id}
                type="button"
                size="sm"
                variant={etat === 'coche' ? 'default' : 'outline'}
                aria-pressed={etat === 'coche' ? true : etat === 'partiel' ? 'mixed' : false}
                disabled={etat === 'indisponible'}
                title={etat === 'indisponible' ? 'Aucune de ses apps n’est bloquée en ce moment' : undefined}
                className={cn('rounded-full', etat === 'partiel' && 'border-primary')}
                onClick={() => surChoix(basculerMonGroupe(g, bloquees, choisies))}
              >
                {etat === 'coche' ? <Check /> : null}
                {g.nom}
              </Button>
            );
          })}
        </div>
      ) : null}
      {aGarder && saisie === null ? (
        <Button type="button" variant="ghost" size="sm" className="text-muted-foreground justify-self-start" onClick={() => setSaisie('')}>
          <Plus /> Garder ce choix comme groupe
        </Button>
      ) : null}
      {saisie !== null ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            void garder();
          }}
        >
          <Input
            autoFocus
            aria-label="Nom du groupe"
            placeholder="Nom du groupe"
            maxLength={40}
            value={saisie}
            onChange={(e) => setSaisie(e.target.value)}
            className="h-9 w-48"
          />
          <Button type="submit" size="sm" disabled={envoi || saisie.trim() === ''}>
            {envoi ? <Loader2 className="animate-spin" /> : null}
            Enregistrer
          </Button>
          <Button type="button" size="sm" variant="ghost" disabled={envoi} onClick={() => setSaisie(null)}>
            Annuler
          </Button>
        </form>
      ) : null}
      <ErreurAffichee erreur={erreur} />
    </div>
  );
}
