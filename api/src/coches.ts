// Tâches cochées dans Todoist, rangées dans `mesures` (type `coche`) pour vérifier les engagements
// déclarés `verification: { mesure: coche, etiquette: … }` (12/12 : maths, planning). Même rôle que
// hevy.ts pour les séances : l'adaptateur remplit `mesures`, le moteur ne connaît que la règle.

import type { Mesure, SuiviDesMesures } from '../../core/src/types';
import { CLES_CACHE, lireCaches } from './contexte';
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

/**
 * Ce que les sources ont pu mesurer (12/12) : la première mesure connue de chaque type (rien n'est
 * jugé avant) et la dernière synchronisation réussie de sa source (au-delà, « connecteur inactif »
 * et non « sauté »). Séances : Hevy ; coches : Todoist.
 */
export async function lireSuiviDesMesures(db: D1Database, utilisateur: string): Promise<SuiviDesMesures> {
  const [premieres, etats, parEtiquette] = await Promise.all([
    db
      .prepare(`SELECT type, MIN(debut) AS depuis FROM mesures WHERE utilisateur = ? AND type IN ('seance', 'coche') GROUP BY type`)
      .bind(utilisateur)
      .all<{ type: 'seance' | 'coche'; depuis: string | null }>(),
    lireCaches(db, utilisateur, [CLES_CACHE.synchroHevy, CLES_CACHE.synchroTodoist]),
    // 13/12 : chaque étiquette a son propre début de suivi : sa première coche, ou une ligne de
    // correction qui le déclare (`details.suivi_depuis`) sans compter pour une coche. Elle sert quand
    // les premiers jours suivis n'ont pas été tenus : sans elle, ils resteraient « non jugés ».
    db
      .prepare(
        `SELECT etiquette, MIN(debut) AS depuis FROM (
           SELECT j.value AS etiquette, m.debut FROM mesures m, json_each(m.details, '$.etiquettes') j
            WHERE m.utilisateur = ?1 AND m.type = 'coche' AND json_valid(m.details)
           UNION ALL
           SELECT j.value AS etiquette, m.debut FROM mesures m, json_each(m.details, '$.suivi_depuis') j
            WHERE m.utilisateur = ?1 AND m.type = 'coche' AND json_valid(m.details)
         ) GROUP BY etiquette`,
      )
      .bind(utilisateur)
      .all<{ etiquette: string; depuis: string }>(),
  ]);
  const depuis = (type: 'seance' | 'coche') => premieres.results.find((l) => l.type === type)?.depuis ?? null;
  const reussie = (cle: string) => (etats[cle] as { reussie_le?: string | null } | undefined)?.reussie_le ?? null;
  return {
    seance: { depuis: depuis('seance'), synchronisee: reussie(CLES_CACHE.synchroHevy) },
    coche: {
      depuis: depuis('coche'),
      synchronisee: reussie(CLES_CACHE.synchroTodoist),
      depuisParEtiquette: Object.fromEntries(parEtiquette.results.map((l) => [l.etiquette, l.depuis])),
    },
  };
}
