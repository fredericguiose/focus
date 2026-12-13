import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';

import type { GroupeApps, GroupeAppsSaisi, ReponseGroupes } from '@/api/contrat';
import { type ErreurFocus, versErreurFocus } from '@/api/erreur';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { ErreurAffichee } from '@/composants/ErreurAffichee';
import { FenetreAdaptative } from '@/composants/FenetreAdaptative';
import { useFocus } from '@/hooks/useFocus';

/** Nouveau groupe, ou groupe existant à recomposer : son nom et ses apps, choisies dans le catalogue. */
function Composer({
  depart,
  catalogue,
  envoi,
  surValider,
}: {
  depart: GroupeAppsSaisi;
  catalogue: ReponseGroupes['catalogue'];
  envoi: boolean;
  surValider: (g: GroupeAppsSaisi) => void;
}) {
  const [nom, setNom] = useState(depart.nom);
  const [apps, setApps] = useState<string[]>(depart.apps);
  const pret = nom.trim() !== '' && apps.length > 0;
  return (
    <form
      className="grid gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (pret && !envoi) surValider({ ...depart, nom: nom.trim(), apps });
      }}
    >
      <div className="grid gap-2">
        <Label htmlFor="groupe-nom">Nom</Label>
        <Input id="groupe-nom" value={nom} maxLength={40} onChange={(e) => setNom(e.target.value)} placeholder="Ex. Vidéo" />
      </div>
      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Apps du groupe</legend>
        <div className="grid max-h-72 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3">
          {catalogue.map((a) => {
            const id = `groupe-app-${a.id}`;
            return (
              <div key={a.id} className="flex items-center gap-2">
                <Checkbox
                  id={id}
                  checked={apps.includes(a.id)}
                  onCheckedChange={(c) => setApps((liste) => (c === true ? [...liste, a.id] : liste.filter((x) => x !== a.id)))}
                />
                <Label htmlFor={id} className="min-w-0 cursor-pointer truncate font-normal">
                  {a.nom}
                </Label>
              </div>
            );
          })}
        </div>
      </fieldset>
      <Button type="submit" size="lg" disabled={!pret || envoi}>
        {envoi ? <Loader2 className="animate-spin" /> : null}
        Enregistrer
      </Button>
    </form>
  );
}

/**
 * Page Réglages (spec des écrans §5) : les groupes d'apps de la page Sessions. Chaque geste
 * enregistre : renommer ou recomposer, mettre en présélection, supprimer.
 */
export function ReglageGroupes() {
  const { api } = useFocus();
  const [donnees, setDonnees] = useState<ReponseGroupes | null>(null);
  const [erreur, setErreur] = useState<ErreurFocus | null>(null);
  const [envoi, setEnvoi] = useState(false);
  /** Groupe en cours de composition : un groupe existant, ou un nouveau (sans identifiant). */
  const [compose, setCompose] = useState<GroupeAppsSaisi | null>(null);

  const lire = useCallback(async () => {
    try {
      setDonnees(await api.groupesApps());
      setErreur(null);
    } catch (e) {
      setErreur(versErreurFocus(e));
    }
  }, [api]);
  useEffect(() => {
    void lire();
  }, [lire]);

  async function enregistrer(groupes: GroupeAppsSaisi[], message: string): Promise<boolean> {
    setEnvoi(true);
    try {
      setDonnees(await api.enregistrerGroupesApps(groupes));
      setErreur(null);
      toast.success(message);
      return true;
    } catch (e) {
      setErreur(versErreurFocus(e));
      return false;
    } finally {
      setEnvoi(false);
    }
  }

  const groupes = donnees?.groupes ?? [];
  const nomsDesApps = (g: GroupeApps) => g.apps.map((id) => donnees?.catalogue.find((a) => a.id === id)?.nom ?? id).join(', ');

  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle>Groupes d'apps</CardTitle>
        <CardDescription>Vos raccourcis à l'ouverture d'une session. Un groupe en présélection est coché d'office.</CardDescription>
        <CardAction>
          <Button variant="outline" size="sm" disabled={!donnees || envoi} onClick={() => setCompose({ nom: '', apps: [], preselection: false })}>
            <Plus /> Nouveau groupe
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="grid gap-3">
        <ErreurAffichee erreur={erreur} />
        {!donnees && !erreur ? <Skeleton className="h-16" /> : null}
        {donnees && groupes.length === 0 ? (
          <p className="text-muted-foreground text-sm">Aucun groupe. Créez-en un ici, ou gardez un choix depuis « Ouvrir une session ».</p>
        ) : null}
        <ul className="divide-y">
          {groupes.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
              <div className="grid min-w-0 flex-1 gap-0.5">
                <span className="font-medium">{g.nom}</span>
                <span className="text-muted-foreground truncate text-xs">{nomsDesApps(g)}</span>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  id={`preselection-${g.id}`}
                  checked={g.preselection}
                  disabled={envoi}
                  onCheckedChange={(c) =>
                    void enregistrer(
                      groupes.map((x) => (x.id === g.id ? { ...x, preselection: c } : x)),
                      c ? `« ${g.nom} » sera coché d'office` : `« ${g.nom} » ne sera plus coché d'office`,
                    )
                  }
                />
                <Label htmlFor={`preselection-${g.id}`} className="text-muted-foreground cursor-pointer text-xs font-normal">
                  Présélection
                </Label>
              </div>
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="icon" aria-label={`Modifier ${g.nom}`} disabled={envoi} onClick={() => setCompose(g)}>
                  <Pencil />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Supprimer ${g.nom}`}
                  disabled={envoi}
                  onClick={() => void enregistrer(groupes.filter((x) => x.id !== g.id), `Groupe « ${g.nom} » supprimé`)}
                >
                  <Trash2 />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
      <FenetreAdaptative
        ouverte={compose !== null}
        surChangement={(o) => (o ? undefined : setCompose(null))}
        titre={compose?.id ? 'Modifier le groupe' : 'Nouveau groupe'}
        description="Un groupe ne débloque que celles de ses apps que le mode bloque au moment de la session."
      >
        {compose && donnees ? (
          <Composer
            depart={compose}
            catalogue={donnees.catalogue}
            envoi={envoi}
            surValider={async (g) => {
              const suite = g.id ? groupes.map((x) => (x.id === g.id ? g : x)) : [...groupes, g];
              if (await enregistrer(suite, g.id ? `Groupe « ${g.nom} » modifié` : `Groupe « ${g.nom} » créé`)) setCompose(null);
            }}
          />
        ) : null}
      </FenetreAdaptative>
    </Card>
  );
}
