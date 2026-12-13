// POST /v1/actualiser (bouton « actualiser » de la web app) : synchro Todoist forcée, avec le code
// du cron (src/planifie.ts), puis statut recalculé.
import { instructionMarquerAgenda, reglagesGooglePour, synchroniserAgenda } from './agenda';
import { reglagesHevy, synchroniserSeances } from './hevy';
import { reglagesXiaomi, synchroniserSommeil } from './sommeil';
import { instructionsInvalider, invaliderCache, prendreVerrou } from './cache';
import { chargerContexte } from './contexte';
import type { Dependances, JetonAuthentifie, Liaisons } from './env';
import { ErreurApi } from './erreurs';
import { jetonTodoist, noterSynchroTodoist, rafraichirTodoist } from './planifie';
import { statut } from './planning';
import { versInstant } from './temps';

/** Anti-abus de POST /v1/actualiser : au plus une synchro Todoist forcée par utilisateur dans cet intervalle. */
export const INTERVALLE_SYNCHRO_FORCEE_S = 15;

/**
 * Bouton « actualiser » de la web app (POST /v1/actualiser) : synchro Todoist immédiate de
 * l'utilisateur, avec le code du cron (`rafraichirTodoist`), puis cache des calculs effacé (statut
 * et plannings) et statut recalculé. Au plus une synchro forcée toutes les 15 s (verrou à
 * échéance, jamais rendu) : au-delà, ou sans Todoist pour cet utilisateur, le cache est seulement
 * effacé. La synchro compte pour la cadence du cron, qui ne la refait pas aussitôt. Si l'agenda
 * Google est configuré pour l'utilisateur, il est signalé « à resynchroniser » (prochain passage).
 */
export async function actualiser(env: Liaisons, deps: Dependances, jeton: JetonAuthentifie) {
  const utilisateur = jeton.utilisateur;
  const maintenant = deps.maintenant();
  const jetonTd = jetonTodoist(env, utilisateur);
  if (jetonTd && (await prendreVerrou(env.DB, `synchro_forcee:${utilisateur}`, maintenant, INTERVALLE_SYNCHRO_FORCEE_S))) {
    const charge = await chargerContexte(env.DB, utilisateur, maintenant);
    await noterSynchroTodoist(env.DB, utilisateur, maintenant, null);
    try {
      await rafraichirTodoist(env.DB, deps, jetonTd, utilisateur, charge, maintenant);
      await noterSynchroTodoist(env.DB, utilisateur, maintenant, true);
    } catch (e) {
      await noterSynchroTodoist(env.DB, utilisateur, maintenant, false);
      console.error(`Actualisation (${utilisateur}) : synchro Todoist en échec :`, e);
      await invaliderCache(env.DB, utilisateur);
      throw new ErreurApi(502, 'todoist_indisponible', 'Todoist ne répond pas : tâches non synchronisées.');
    }
  }
  // Le bloc « Dormir » de Google Agenda est revu au prochain passage de la tâche planifiée.
  const agenda = (await reglagesGooglePour(env, utilisateur)) ? [instructionMarquerAgenda(env.DB, utilisateur, versInstant(maintenant))] : [];
  await env.DB.batch([...instructionsInvalider(env.DB, utilisateur), ...agenda]);
  return statut(deps, env.DB, jeton);
}

/** Sources que le bouton « actualiser » relit en plus de Todoist, chacune dans sa propre requête. */
export const SOURCES_FORCEES = ['hevy', 'xiaomi', 'agenda'] as const;
export type SourceForcee = (typeof SOURCES_FORCEES)[number];
/** Anti-abus : au plus une relecture forcée par source et par utilisateur dans cet intervalle. */
export const INTERVALLE_SOURCE_FORCEE_S = 30;

/**
 * POST /v1/synchroniser/:source (13/12 : « tous les trucs de data se sync direct quand on clique sur
 * le bouton reload »). Relit tout de suite une source (séances Hevy, sommeil Xiaomi, bloc de
 * l'agenda), avec le code du cron. Une source par requête : chacune a son propre budget de calcul,
 * là où tout faire d'un coup dépasserait celui d'une seule requête. La relecture compte pour la
 * cadence du cron. `fait` faux, avec son motif, si la source n'est pas configurée, vient d'être
 * relue, ou ne répond pas ; ce n'est jamais une erreur pour l'écran, qui garde ce qu'il a.
 */
export async function synchroniserSource(env: Liaisons, deps: Dependances, jeton: JetonAuthentifie, source: string) {
  if (!(SOURCES_FORCEES as readonly string[]).includes(source)) throw new ErreurApi(404, 'introuvable', 'Source inconnue.');
  const utilisateur = jeton.utilisateur;
  const maintenant = deps.maintenant();
  const refus = (motif: 'non_configuree' | 'trop_tot' | 'indisponible') => ({ source, fait: false, motif });
  const hevy = source === 'hevy' ? reglagesHevy(env) : null;
  const xiaomi = source === 'xiaomi' ? reglagesXiaomi(env) : null;
  const google = source === 'agenda' && deps.agenda ? await reglagesGooglePour(env, utilisateur) : null;
  const configuree =
    (source === 'hevy' && !!hevy && !!deps.hevy && hevy.utilisateur === utilisateur) ||
    (source === 'xiaomi' && !!xiaomi && !!deps.xiaomi && xiaomi.utilisateur === utilisateur) ||
    (source === 'agenda' && google !== null);
  if (!configuree) return refus('non_configuree');
  if (!(await prendreVerrou(env.DB, `source_forcee:${source}:${utilisateur}`, maintenant, INTERVALLE_SOURCE_FORCEE_S))) return refus('trop_tot');
  try {
    if (source === 'hevy') await synchroniserSeances(env.DB, deps.hevy!, hevy!, maintenant, true);
    else if (source === 'xiaomi') await synchroniserSommeil(env.DB, deps.xiaomi!, xiaomi!, maintenant, true);
    else {
      const charge = await chargerContexte(env.DB, utilisateur, maintenant);
      await synchroniserAgenda(env.DB, deps.agenda!, google!, deps.moteur, charge.contexte, maintenant);
    }
  } catch (e) {
    console.error(`Relecture forcée de ${source} (${utilisateur}) :`, e);
    return refus('indisponible');
  }
  return { source, fait: true };
}
