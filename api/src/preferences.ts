// Réglages d'affichage choisis dans l'interface (migration 0009). Le moteur ne les lit pas : ils
// ne changent aucune règle. Première clé : l'icône de chaque engagement (12/12).
import type { Dependances, JetonAuthentifie } from './env';
import { requeteInvalide } from './erreurs';
import { versInstant } from './temps';
import { type Corps, texte } from './validation';

const CLE_ICONES = 'icones_engagements';
/** Nom d'icône de la bibliothèque de l'interface (Lucide) : minuscules, chiffres, tirets. */
const NOM_ICONE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Icône choisie pour chaque engagement, par identifiant d'engagement. */
export async function lireIcones(db: D1Database, utilisateur: string): Promise<Record<string, string>> {
  const ligne = await db.prepare(`SELECT valeur FROM preferences WHERE utilisateur = ? AND cle = ?`).bind(utilisateur, CLE_ICONES).first<{ valeur: string }>();
  if (!ligne) return {};
  try {
    const v: unknown = JSON.parse(ligne.valeur);
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string'));
  } catch {
    return {};
  }
}

/** POST /v1/engagements/icone `{ engagement, icone }` : `icone: null` rend l'icône par défaut. */
export async function choisirIcone(deps: Dependances, db: D1Database, jeton: JetonAuthentifie, corps: Corps) {
  const engagement = texte(corps, 'engagement', 100).trim();
  const icone = corps.icone;
  if (icone !== null && (typeof icone !== 'string' || icone.length > 60 || !NOM_ICONE.test(icone))) {
    throw requeteInvalide('Champ « icone » : nom d’icône (minuscules, chiffres, tirets) ou null.', { champ: 'icone' });
  }
  const icones = await lireIcones(db, jeton.utilisateur);
  if (icone === null) delete icones[engagement];
  else icones[engagement] = icone;
  await db
    .prepare(
      `INSERT INTO preferences (utilisateur, cle, valeur, maj_le) VALUES (?, ?, ?, ?)
       ON CONFLICT (utilisateur, cle) DO UPDATE SET valeur = excluded.valeur, maj_le = excluded.maj_le`,
    )
    .bind(jeton.utilisateur, CLE_ICONES, JSON.stringify(icones), versInstant(deps.maintenant()))
    .run();
  return { icones };
}
