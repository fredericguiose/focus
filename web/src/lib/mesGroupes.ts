// Groupes d'apps de l'utilisateur à l'ouverture d'une session (12/12). Un groupe est un raccourci :
// la sélection porte toujours sur des identifiants d'apps, et seulement sur celles que le mode
// bloque en ce moment (une session ne débloque rien d'autre).
import type { GroupeApps } from '@/api/contrat';

/** Une app que le mode bloque : seul son identifiant compte ici. */
type AppBloquee = { id: string };

/** Les apps du groupe que le mode bloque en ce moment : ce que le groupe peut cocher. */
export function appsDisponibles(groupe: GroupeApps, bloquees: AppBloquee[]): string[] {
  const ids = new Set(bloquees.map((a) => a.id));
  return groupe.apps.filter((a) => ids.has(a));
}

export type EtatMonGroupe = 'coche' | 'partiel' | 'vide' | 'indisponible';

export function etatMonGroupe(groupe: GroupeApps, bloquees: AppBloquee[], choisies: string[]): EtatMonGroupe {
  const possibles = appsDisponibles(groupe, bloquees);
  if (possibles.length === 0) return 'indisponible';
  const n = possibles.filter((a) => choisies.includes(a)).length;
  return n === 0 ? 'vide' : n === possibles.length ? 'coche' : 'partiel';
}

/** Toucher le groupe coche toutes ses apps disponibles ; déjà toutes cochées, il les retire. */
export function basculerMonGroupe(groupe: GroupeApps, bloquees: AppBloquee[], choisies: string[]): string[] {
  const possibles = appsDisponibles(groupe, bloquees);
  if (etatMonGroupe(groupe, bloquees, choisies) === 'coche') return choisies.filter((a) => !possibles.includes(a));
  return [...choisies, ...possibles.filter((a) => !choisies.includes(a))];
}

/** Ce qui est coché d'office à l'ouverture de la fenêtre : les apps des groupes en présélection. */
export function preselection(groupes: GroupeApps[], bloquees: AppBloquee[]): string[] {
  return [...new Set(groupes.filter((g) => g.preselection).flatMap((g) => appsDisponibles(g, bloquees)))];
}

/** Le choix en cours est-il déjà un groupe ? (Sinon on propose de le garder.) */
export function groupeDuChoix(groupes: GroupeApps[], choisies: string[]): GroupeApps | undefined {
  const voulu = [...choisies].sort().join('|');
  return groupes.find((g) => [...g.apps].sort().join('|') === voulu);
}
