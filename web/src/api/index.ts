import type { ApiFocus, Phase } from './contrat';
import { creerApiHttp } from './http';
import { creerApiSimulee } from './simule';

export const API_SIMULEE = import.meta.env.VITE_API_SIMULEE === '1';

const PHASES: Phase[] = ['journee', 'soiree', 'nuit', 'sans_coucher'];

/** Mode simulé seulement : `?phase=nuit` place l'horloge fictive dans cette phase. */
function phaseDemandee(): Phase | undefined {
  const valeur = new URLSearchParams(window.location.search).get('phase');
  return PHASES.find((p) => p === valeur);
}

/** Mode simulé seulement : `?scenario=dette` ouvre la soirée avec la proposition de rattraper le sommeil. */
function scenarioDemande(): 'dette' | undefined {
  return new URLSearchParams(window.location.search).get('scenario') === 'dette' ? 'dette' : undefined;
}

/** Mode simulé seulement : `?etiquettes_manquantes=planning,recap` affiche l'alerte des étiquettes Todoist. */
function etiquettesManquantesDemandees(): string[] | undefined {
  const valeur = new URLSearchParams(window.location.search).get('etiquettes_manquantes');
  return valeur ? valeur.split(',').filter(Boolean) : undefined;
}

/** Mode simulé seulement : `?arrets=1` affiche l'alerte des arrêts de Focus de la semaine. */
function arretsDemandes(): boolean {
  return new URLSearchParams(window.location.search).has('arrets');
}

/** `jeton` null : sans jeton (identité donnée par Cloudflare Access en ligne, ou utilisateur local). */
export function creerApi(jeton: string | null): ApiFocus {
  return API_SIMULEE
    ? creerApiSimulee({
        phase: phaseDemandee(),
        scenario: scenarioDemande(),
        etiquettesManquantes: etiquettesManquantesDemandees(),
        arrets: arretsDemandes(),
        zone: new URLSearchParams(window.location.search).has('zone'),
        retards: new URLSearchParams(window.location.search).has('retards'),
        // Règles de nuit du 12/12 : montrées dans la démonstration, sauf `?nuit=0` (règles du 02/12).
        nuit: new URLSearchParams(window.location.search).get('nuit') !== '0',
        // Recherche rapide (12/12) : montrée dans la démonstration, avec le quota de 20 min.
        rechercheRapide: true,
      })
    : creerApiHttp(jeton);
}
