// Vérification des engagements (docs/conception.md §3.8). Le moteur ne connaît aucune source :
// un engagement déclare un type de mesure, une mesure de ce type le jour même le rend « fait ».

import type { Contexte, DateLocale, DemandeException, EngagementVerifie, Exception, Mesure, StatutEngagement, SuiviDesMesures } from './types';
import { concerne, engagementEffectif, engagementsDuJour, exceptionsTriees, routineDuJour } from './journee';
import { ajouterJours, dateLocale, instantLocal, jourSemaine, lireInstant, local } from './temps';

type Ajout = Extract<DemandeException, { type: 'ajoute' }>;

/**
 * Engagements répétés (12/12) dus par défaut le jour D : les ajouts à répétition dont la règle
 * couvre D et qu'aucun arrêt n'a fermés, sans regarder ce qui a été retiré ce jour-là. Comme pour
 * la routine, c'est ce qui dit qu'un engagement « était prévu » quand on le retire.
 */
export function repetesDuJour(contexte: Contexte, date: DateLocale): Map<string, Ajout> {
  const actifs = new Map<string, Ajout>();
  for (const { demande: d } of exceptionsTriees(contexte.exceptions)) {
    if (!concerne(d, date)) continue;
    if (d.type === 'ajoute' && d.repete && !actifs.has(d.libelle)) actifs.set(d.libelle, d);
    else if (d.type === 'arrete') actifs.delete(d.engagement);
  }
  return actifs;
}

/**
 * Engagements prévus (routine ou répétition) absents ce jour-là parce qu'une exception les a
 * retirés. La valeur est le jour où l'engagement a été déplacé, ou null s'il a simplement été
 * retiré. Un engagement retiré puis rajouté le même jour n'y figure pas : il est de nouveau dû.
 * Une répétition arrêtée n'y figure pas non plus : elle n'est plus due du tout.
 */
export function retraitsDuJour(contexte: Contexte, date: DateLocale): Map<string, DateLocale | null> {
  const { routine } = routineDuJour(contexte.config, date);
  const prevus = new Set([...(routine.jours[jourSemaine(date)]?.engagements ?? []), ...repetesDuJour(contexte, date).keys()]);
  const retraits = new Map<string, DateLocale | null>();
  for (const { demande: d } of exceptionsTriees(contexte.exceptions)) {
    if (!concerne(d, date)) continue;
    if (d.type === 'retire' && prevus.has(d.engagement)) retraits.set(d.engagement, d.vers ?? null);
    else if (d.type === 'ajoute') retraits.delete(d.libelle);
  }
  return retraits;
}

/**
 * Étiquettes Todoist dont une coche vérifie un engagement (l'API ne garde que ces coches) : celles
 * de la configuration et celles des engagements créés hors d'elle (12/12).
 */
export function etiquettesVerifiees(config: Contexte['config'], exceptions: Exception[] = []): string[] {
  const liste = [
    ...Object.values(config.engagements).map((e) => e.verification?.etiquette),
    ...exceptions.map((e) => (e.demande.type === 'ajoute' ? e.demande.verification?.etiquette : undefined)),
  ].filter((etiquette): etiquette is string => etiquette !== undefined);
  return [...new Set(liste)].sort();
}

/**
 * Pour chaque jour de `du` à `au` et chaque engagement vérifiable prévu par la routine (ou
 * retiré ce jour-là) : `fait` si une mesure du type déclaré commence ce jour local ; sinon
 * `saute_declare` s'il a été retiré ; sinon `saute_non_declare` si le jour est passé ; sinon `a_faire`.
 * Un engagement facultatif ce jour-là, retiré ou passé sans être fait : `facultatif_non_fait`.
 *
 * `suivi` (12/12) : ce qu'on sait des sources. Un jour passé sans mesure n'est pas jugé si la
 * source ne mesurait encore rien ce jour-là (il n'apparaît pas dans le résultat) ; il est
 * `connecteur_inactif` si elle n'a pas synchronisé depuis la fin de ce jour. Sans `suivi`, tout
 * jour passé sans mesure est jugé comme avant.
 */
export function verifierEngagements(contexte: Contexte, mesures: Mesure[], du: DateLocale, au: DateLocale, suivi?: SuiviDesMesures): EngagementVerifie[] {
  const { config } = contexte;
  const maintenant = lireInstant(contexte.maintenant);
  const resultat: EngagementVerifie[] = [];
  for (let date = du; date <= au; date = ajouterJours(date, 1)) {
    const { routine } = routineDuJour(config, date);
    const presents = engagementsDuJour(contexte, date);
    const retraits = retraitsDuJour(contexte, date);
    const repetes = repetesDuJour(contexte, date);
    const ids = [...new Set([...presents.map((e) => e.id), ...retraits.keys()])];
    const passe = date < dateLocale(maintenant, routine.fuseau);
    for (const id of ids) {
      const present = presents.find((e) => e.id === id);
      // La preuve : celle de la configuration, sinon celle que l'engagement porte lui-même (12/12).
      const verification = config.engagements[id]?.verification ?? present?.verification ?? repetes.get(id)?.verification;
      if (!verification) continue;
      const { mesure: type, etiquette, avant } = verification;
      const fait = mesures.some(
        (m) =>
          m.type === type &&
          (etiquette === undefined || (m.etiquettes ?? []).includes(etiquette)) &&
          dateLocale(lireInstant(m.debut), routine.fuseau) === date &&
          // Passé l'heure limite, la mesure ne rattrape plus le jour.
          (avant === undefined || local(lireInstant(m.debut), routine.fuseau).heure < avant),
      );
      // Déplacé à un autre jour : il n'est plus dû ici (une mesure le jour même compte quand même).
      if (retraits.get(id) && !fait) continue;
      // L'engagement du jour fait foi (un facultatif déplacé le reste) ; retiré, c'est la configuration ou sa répétition.
      const obligatoire = present?.obligatoire ?? engagementEffectif(config, routine, id, jourSemaine(date))?.obligatoire ?? repetes.get(id)?.obligatoire ?? true;
      const retire = retraits.has(id);
      const source = suivi?.[type];
      if (!fait && passe && source) {
        // Rien ne mesurait encore cet engagement ce jour-là : il n'est pas jugé.
        const depuis = etiquette !== undefined && source.depuisParEtiquette ? (source.depuisParEtiquette[etiquette] ?? null) : source.depuis;
        if (depuis === null || date < dateLocale(lireInstant(depuis), routine.fuseau)) continue;
      }
      // La source n'a pas synchronisé depuis la fin de ce jour : sa mesure manque peut-être.
      const finDuJour = instantLocal(ajouterJours(date, 1), 0, routine.fuseau);
      const muette = source !== undefined && (source.synchronisee === null || lireInstant(source.synchronisee) < finDuJour);
      // 13/12 : passé l'heure limite, le jour même, il n'est plus « à faire » : il est manqué.
      const ici = local(maintenant, routine.fuseau);
      const echu = passe || (avant !== undefined && ici.date === date && ici.heure >= avant);
      let statut: StatutEngagement;
      if (fait) statut = 'fait';
      else if (passe && !retire && muette) statut = 'connecteur_inactif';
      else if (!obligatoire) statut = retire || echu ? 'facultatif_non_fait' : 'a_faire';
      else statut = retire ? 'saute_declare' : echu ? 'saute_non_declare' : 'a_faire';
      // Un engagement créé hors de la configuration garde son nom tel qu'il a été saisi.
      const nom = Object.hasOwn(config.engagements, id) ? id.charAt(0).toUpperCase() + id.slice(1) : id;
      resultat.push({ date, engagement: id, nom, statut });
    }
  }
  return resultat;
}
