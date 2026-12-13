// Tâches cochées dans Todoist, rangées dans `mesures` (type `coche`) pour vérifier les engagements
// déclarés `verification: { mesure: coche, etiquette: … }` (12/12 : maths, planning). Même rôle que
// hevy.ts pour les séances : l'adaptateur remplit `mesures`, le moteur ne connaît que la règle.

import type { Mesure } from '../../core/src/types';
import type { Coche } from './todoist';
import { versInstant } from './temps';

/**
 * Enregistre les coches qui portent une étiquette suivie. Idempotent : la clé est la tâche et
 * l'instant de la coche (une récurrente se coche plusieurs fois). Rend vrai si une ligne a été écrite.
 */
export async function enregistrerCoches(db: D1Database, utilisateur: string, coches: Coche[], suivies: string[], maintenant: Date): Promise<boolean> {
  const retenues = coches
    .map((c) => ({ ...c, etiquettes: c.etiquettes.filter((e) => suivies.includes(e)) }))
    .filter((c) => c.etiquettes.length > 0);
  if (retenues.length === 0) return false;
  const recuLe = versInstant(maintenant);
  const resultats = await db.batch(
    retenues.map((c) =>
      db
        .prepare(
          `INSERT INTO mesures (utilisateur, type, source, cle, debut, fin, valeur, details, recu_le)
           VALUES (?, 'coche', 'todoist', ?, ?, NULL, NULL, ?, ?)
           ON CONFLICT (utilisateur, type, source, cle) DO NOTHING`,
        )
        .bind(utilisateur, `${c.tacheId}@${c.le}`, c.le, JSON.stringify({ etiquettes: c.etiquettes }), recuLe),
    ),
  );
  return resultats.some((r) => (r.meta.changes ?? 0) > 0);
}

/** Séances et coches commencées depuis `depuis` : ce que la vérification des engagements regarde. */
export async function lireMesuresDesEngagements(db: D1Database, utilisateur: string, depuis: string): Promise<Mesure[]> {
  const { results } = await db
    .prepare(`SELECT type, debut, fin, details FROM mesures WHERE utilisateur = ? AND type IN ('seance', 'coche') AND debut >= ? ORDER BY debut`)
    .bind(utilisateur, depuis)
    .all<{ type: 'seance' | 'coche'; debut: string; fin: string | null; details: string | null }>();
  return results.map((l) => {
    if (l.type === 'seance') return { type: l.type, debut: l.debut, fin: l.fin };
    let etiquettes: string[] = [];
    try {
      const d = JSON.parse(l.details ?? '{}') as { etiquettes?: unknown };
      if (Array.isArray(d.etiquettes)) etiquettes = d.etiquettes.filter((x): x is string => typeof x === 'string');
    } catch {
      // Détails illisibles : la coche ne vérifie rien.
    }
    return { type: l.type, debut: l.debut, fin: l.fin, etiquettes };
  });
}
