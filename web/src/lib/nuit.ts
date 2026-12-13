// La nuit du 12/12 côté interface : nom du mode, sommeil perdu, heures qu'un report peut donner.
// Les règles sont celles de l'API ; ici, seulement de quoi les montrer.
import type { Journee } from '@/api/contrat';
import { formaterDuree, heureLocale } from '@/lib/temps';

const MINUTE = 60_000;

/** « Mode −6 h » : le nom que Frédéric lui donne, lu sur le plancher de nuit de la configuration. */
export function nomDuMode(plancherMin: number | undefined): string {
  return plancherMin === undefined ? 'Nuit sans coucher' : `Mode −${formaterDuree(plancherMin)}`;
}

/**
 * Sommeil perdu depuis le coucher prévu : s'il s'était couché à l'heure, il dormirait depuis. Borné
 * au lever (au-delà, la nuit entière est perdue) ; nul avant le coucher prévu.
 */
export function sommeilPerduMin(journee: Pick<Journee, 'coucherPrevu' | 'leverSuivant'>, maintenantMs: number): number {
  const fin = Math.min(maintenantMs, Date.parse(journee.leverSuivant));
  return Math.max(0, Math.floor((fin - Date.parse(journee.coucherPrevu)) / MINUTE));
}

/** 12/12, mots de Frédéric : « ça fait 1 minutes ou 1h ou 1h48... de sommeil que tu as perdu ». */
export function phraseSommeilPerdu(minutes: number): string {
  return `Ça fait ${formaterDuree(minutes)} de sommeil que tu as perdu.`;
}

/**
 * Heures qu'un report peut donner : `pas` minutes après `depuisMs`, arrondies à la minute d'en
 * dessous pour ne jamais dépasser la limite, sans doublon.
 */
export function heuresProposees(depuisMs: number, pas: number[], fuseau: string, auPlusTardMs?: number): { minutes: number; heure: string }[] {
  const vues = new Set<string>();
  return pas
    .map((minutes) => ({ minutes, instant: Math.floor((depuisMs + minutes * MINUTE) / MINUTE) * MINUTE }))
    .filter(({ instant }) => auPlusTardMs === undefined || instant <= auPlusTardMs)
    .map(({ minutes, instant }) => ({ minutes, heure: heureLocale(instant, fuseau) }))
    .filter(({ heure }) => (vues.has(heure) ? false : (vues.add(heure), true)));
}
