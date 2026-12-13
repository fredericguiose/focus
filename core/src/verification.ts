// Vérification des engagements (docs/conception.md §3.8). Le moteur ne connaît aucune source :
// un engagement déclare un type de mesure, une mesure de ce type le jour même le rend « fait ».

import type { Contexte, DateLocale, EngagementVerifie, Mesure, StatutEngagement } from './types';
import { engagementEffectif, engagementsDuJour, exceptionsTriees, routineDuJour } from './journee';
import { ajouterJours, dateLocale, jourSemaine, lireInstant } from './temps';

/**
 * Engagements de la routine absents ce jour-là parce qu'une exception les a retirés. La valeur est
 * le jour où l'engagement a été déplacé, ou null s'il a simplement été retiré. Un engagement
 * retiré puis rajouté le même jour n'y figure pas : il est de nouveau dû.
 */
export function retraitsDuJour(contexte: Contexte, date: DateLocale): Map<string, DateLocale | null> {
  const { routine } = routineDuJour(contexte.config, date);
  const prevus = new Set(routine.jours[jourSemaine(date)]?.engagements ?? []);
  const retraits = new Map<string, DateLocale | null>();
  for (const { demande: d } of exceptionsTriees(contexte.exceptions)) {
    if (!('date' in d) || d.date !== date) continue;
    if (d.type === 'retire' && prevus.has(d.engagement)) retraits.set(d.engagement, d.vers ?? null);
    else if (d.type === 'ajoute') retraits.delete(d.libelle);
  }
  return retraits;
}

/** Étiquettes Todoist dont une coche vérifie un engagement (l'API ne garde que ces coches). */
export function etiquettesVerifiees(config: Contexte['config']): string[] {
  const liste = Object.values(config.engagements).flatMap((e) => (e.verification?.etiquette ? [e.verification.etiquette] : []));
  return [...new Set(liste)].sort();
}

/**
 * Pour chaque jour de `du` à `au` et chaque engagement vérifiable prévu par la routine (ou
 * retiré ce jour-là) : `fait` si une mesure du type déclaré commence ce jour local ; sinon
 * `saute_declare` s'il a été retiré ; sinon `saute_non_declare` si le jour est passé ; sinon `a_faire`.
 * Un engagement facultatif ce jour-là, retiré ou passé sans être fait : `facultatif_non_fait`.
 */
export function verifierEngagements(contexte: Contexte, mesures: Mesure[], du: DateLocale, au: DateLocale): EngagementVerifie[] {
  const { config } = contexte;
  const maintenant = lireInstant(contexte.maintenant);
  const resultat: EngagementVerifie[] = [];
  for (let date = du; date <= au; date = ajouterJours(date, 1)) {
    const { routine } = routineDuJour(config, date);
    const presents = engagementsDuJour(contexte, date);
    const retraits = retraitsDuJour(contexte, date);
    const ids = [...new Set([...presents.map((e) => e.id), ...retraits.keys()])];
    const passe = date < dateLocale(maintenant, routine.fuseau);
    for (const id of ids) {
      const verification = config.engagements[id]?.verification;
      if (!verification) continue;
      const { mesure: type, etiquette } = verification;
      const fait = mesures.some(
        (m) =>
          m.type === type &&
          (etiquette === undefined || (m.etiquettes ?? []).includes(etiquette)) &&
          dateLocale(lireInstant(m.debut), routine.fuseau) === date,
      );
      // Déplacé à un autre jour : il n'est plus dû ici (une mesure le jour même compte quand même).
      if (retraits.get(id) && !fait) continue;
      // L'engagement du jour fait foi (un facultatif déplacé le reste) ; retiré, c'est la configuration.
      const obligatoire = presents.find((e) => e.id === id)?.obligatoire ?? engagementEffectif(config, routine, id, jourSemaine(date))?.obligatoire ?? true;
      const retire = retraits.has(id);
      let statut: StatutEngagement;
      if (fait) statut = 'fait';
      else if (!obligatoire) statut = retire || passe ? 'facultatif_non_fait' : 'a_faire';
      else statut = retire ? 'saute_declare' : passe ? 'saute_non_declare' : 'a_faire';
      resultat.push({ date, engagement: id, nom: id.charAt(0).toUpperCase() + id.slice(1), statut });
    }
  }
  return resultat;
}
