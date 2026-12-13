// Réglages d'affichage choisis dans l'interface (migration 0009). Le moteur ne les lit pas : ils
// ne changent aucune règle. Première clé : l'icône de chaque engagement (12/12).
import { chargerConfigActive, nouvelIdentifiant } from './contexte';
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

// ── Groupes d'apps des sessions (12/12) ───────────────────────────────────────
// « créer des groupes moi même au lieu de groupe imposée. Et faire des préselections » : un groupe
// est un ensemble d'apps nommé par l'utilisateur, qu'on coche d'un geste à l'ouverture d'une
// session ; `preselection` : coché d'office quand la fenêtre s'ouvre. Réglage d'affichage : le
// moteur ne le lit pas, une session ne débloque toujours que des apps bloquées par le mode.

const CLE_GROUPES = 'groupes_apps';
export const GROUPES_MAX = 12;
const NOM_GROUPE_MAX = 40;
const APPS_PAR_GROUPE_MAX = 40;
const ID_GROUPE = /^g_[A-Za-z0-9_-]{4,40}$/;

export interface GroupeApps {
  id: string;
  nom: string;
  apps: string[];
  preselection: boolean;
}

function estGroupe(v: unknown): v is GroupeApps {
  if (typeof v !== 'object' || v === null) return false;
  const g = v as Record<string, unknown>;
  return typeof g.id === 'string' && typeof g.nom === 'string' && Array.isArray(g.apps) && g.apps.every((a) => typeof a === 'string') && typeof g.preselection === 'boolean';
}

export async function lireGroupes(db: D1Database, utilisateur: string): Promise<GroupeApps[]> {
  const ligne = await db.prepare(`SELECT valeur FROM preferences WHERE utilisateur = ? AND cle = ?`).bind(utilisateur, CLE_GROUPES).first<{ valeur: string }>();
  if (!ligne) return [];
  try {
    const v: unknown = JSON.parse(ligne.valeur);
    return Array.isArray(v) ? v.filter(estGroupe) : [];
  } catch {
    return [];
  }
}

/**
 * GET /v1/sessions/groupes : les groupes de l'utilisateur et le catalogue des apps de la
 * configuration active (pour en composer un). Une app retirée de la configuration sort des groupes
 * à la lecture ; un groupe ainsi vidé n'est pas renvoyé.
 */
export async function groupesApps(db: D1Database, jeton: JetonAuthentifie) {
  const actif = await chargerConfigActive(db, jeton.utilisateur);
  const apps = actif?.config.apps ?? {};
  const groupes = (await lireGroupes(db, jeton.utilisateur))
    .map((g) => ({ ...g, apps: g.apps.filter((a) => Object.hasOwn(apps, a)) }))
    .filter((g) => g.apps.length > 0);
  const catalogue = Object.entries(apps)
    .map(([id, a]) => ({ id, nom: a.nom }))
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  return { groupes, catalogue };
}

/** PUT /v1/sessions/groupes `{ groupes: [{ id?, nom, apps, preselection? }] }` : remplace toute la liste, dans l'ordre donné. */
export async function enregistrerGroupes(deps: Dependances, db: D1Database, jeton: JetonAuthentifie, corps: Corps) {
  const liste = corps.groupes;
  if (!Array.isArray(liste)) throw requeteInvalide('Champ « groupes » : liste attendue.', { champ: 'groupes' });
  if (liste.length > GROUPES_MAX) throw requeteInvalide(`Au plus ${GROUPES_MAX} groupes.`, { champ: 'groupes' });
  const actif = await chargerConfigActive(db, jeton.utilisateur);
  const connues = actif?.config.apps ?? {};
  const noms = new Set<string>();
  const ids = new Set<string>();
  const groupes: GroupeApps[] = liste.map((brut, i) => {
    const refus = (message: string) => requeteInvalide(`Groupe ${i + 1} : ${message}`, { champ: 'groupes', index: i });
    if (typeof brut !== 'object' || brut === null) throw refus('objet attendu.');
    const g = brut as Record<string, unknown>;
    const nom = typeof g.nom === 'string' ? g.nom.trim() : '';
    if (nom === '' || nom.length > NOM_GROUPE_MAX) throw refus(`nom de 1 à ${NOM_GROUPE_MAX} caractères attendu.`);
    if (noms.has(nom.toLocaleLowerCase('fr'))) throw refus(`un autre groupe s'appelle déjà « ${nom} ».`);
    noms.add(nom.toLocaleLowerCase('fr'));
    if (!Array.isArray(g.apps) || g.apps.length === 0 || g.apps.length > APPS_PAR_GROUPE_MAX || !g.apps.every((a) => typeof a === 'string')) {
      throw refus(`de 1 à ${APPS_PAR_GROUPE_MAX} apps attendues.`);
    }
    const apps = [...new Set(g.apps as string[])];
    const inconnue = apps.find((a) => !Object.hasOwn(connues, a));
    if (inconnue !== undefined) throw refus(`app inconnue « ${inconnue} ».`);
    if (g.preselection !== undefined && typeof g.preselection !== 'boolean') throw refus('preselection : vrai ou faux attendu.');
    // L'identifiant donné est gardé (le groupe est le même, renommé ou recomposé) ; sinon un nouveau.
    const id = typeof g.id === 'string' && ID_GROUPE.test(g.id) && !ids.has(g.id) ? g.id : nouvelIdentifiant('g');
    ids.add(id);
    return { id, nom, apps, preselection: g.preselection === true };
  });
  await db
    .prepare(
      `INSERT INTO preferences (utilisateur, cle, valeur, maj_le) VALUES (?, ?, ?, ?)
       ON CONFLICT (utilisateur, cle) DO UPDATE SET valeur = excluded.valeur, maj_le = excluded.maj_le`,
    )
    .bind(jeton.utilisateur, CLE_GROUPES, JSON.stringify(groupes), versInstant(deps.maintenant()))
    .run();
  return groupesApps(db, jeton);
}
