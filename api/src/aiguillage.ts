// GET /v1/aiguillage : extrait du statut pour le hook de démarrage de Claude Code (CDC §17).
// L'agenda n'y est pas : Claude le lit avec le MCP Google Workspace local (02/12).
const CHAMPS = [
  'heure_serveur',
  'journee',
  'phase',
  'aujourdhui',
  'engagements_verifies',
  'engagements_du_jour',
  'engagements_demain',
  'sessions',
  'sessions_du_jour',
  'taches_bloquantes',
  'dette_semaine',
  'reports_coucher_semaine',
  'arrets_semaine',
  'soiree',
] as const;

export function aiguillage(statut: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(CHAMPS.filter((c) => c in statut).map((c) => [c, statut[c]]));
}
