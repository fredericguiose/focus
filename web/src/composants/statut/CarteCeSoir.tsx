import { BedDouble, ChevronRight, Eye } from 'lucide-react';
import { useState } from 'react';

import type { ReponseStatut } from '@/api/contrat';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { JeVaisDormir } from '@/composants/actions/JeVaisDormir';
import { nomDuMode } from '@/lib/nuit';
import { formaterEcart, formaterHeure } from '@/lib/temps';
import { phrase } from '@/lib/texte';

/**
 * Tableau de bord (spec §1) : le coucher de ce soir, cliquable vers la page Sommeil, et le seul
 * geste qu'on y fait, « Je vais dormir ». Changer l'heure du coucher se fait sur la page Sommeil.
 */
export function CarteCeSoir({ statut, maintenant }: { statut: ReponseStatut; maintenant: number }) {
  const [dormir, setDormir] = useState(false);
  const j = statut.journee;
  const actions = statut.actions;
  const phase = statut.phase;
  const sansCoucher = phase === 'sans_coucher';
  const coucherMs = Date.parse(j.coucherApplique);
  const titre = phase === 'nuit' || sansCoucher ? 'Cette nuit' : 'Ce soir';

  return (
    <Card className="gap-4">
      <CardHeader>
        <CardTitle>{titre}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        <a
          href="#sommeil"
          aria-label={`${titre} : ouvrir la page Sommeil`}
          className="group hover:bg-accent/60 focus-visible:ring-ring/50 -mx-2 grid gap-0.5 rounded-lg px-2 py-1.5 outline-none focus-visible:ring-[3px]"
        >
          <span className="text-muted-foreground flex items-center justify-between text-xs font-medium">
            Coucher
            <ChevronRight className="size-4 opacity-60 transition-transform group-hover:translate-x-0.5" />
          </span>
          {sansCoucher ? (
            <span className="text-destructive flex items-center gap-2 text-2xl font-semibold tracking-tight">
              <Eye className="size-5" /> Aucun
            </span>
          ) : (
            <span className="text-3xl font-semibold tracking-tight tabular-nums">{formaterHeure(j.coucherApplique, j.fuseau)}</span>
          )}
          <span className="text-muted-foreground text-xs">
            {sansCoucher
              ? `${nomDuMode(actions?.sous_plancher?.plancher_min)} · lever à ${formaterHeure(j.leverSuivant, j.fuseau)}`
              : `${coucherMs > maintenant ? formaterEcart(coucherMs - maintenant) : 'nuit en cours'} · lever à ${formaterHeure(j.leverSuivant, j.fuseau)}`}
          </span>
        </a>

        {actions?.je_vais_dormir.disponible ? (
          <Button size="lg" className="bg-mode-nuit hover:bg-mode-nuit/90 h-14 justify-start gap-3 text-base text-white" onClick={() => setDormir(true)}>
            <BedDouble className="size-5" />
            Je vais dormir
          </Button>
        ) : actions?.je_vais_dormir.motif ? (
          <p className="text-muted-foreground text-xs">{phrase(actions.je_vais_dormir.motif)}.</p>
        ) : null}
        {!actions ? <p className="text-muted-foreground rounded-lg border border-dashed p-3 text-sm">Actions indisponibles : l'API doit être mise à jour.</p> : null}
      </CardContent>
      <JeVaisDormir ouverte={dormir} surChangement={setDormir} />
    </Card>
  );
}
