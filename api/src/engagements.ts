// GET /v1/engagements?mois=AAAA-MM : les engagements d'un mois, jour par jour, pour la page
// Engagements (refonte du 12/12). Les semaines sont servies entières (du lundi qui précède le 1er
// au dimanche qui suit le dernier jour) : le calendrier affiche des semaines complètes et un
// engagement peut passer d'un mois à l'autre.
import { lundiDe } from '../../core/src/dette';
import { routineDuJour } from '../../core/src/journee';
import { JOURS_SEMAINE } from '../../core/src/temps';
import type { Contexte, DateLocale, JourSemaine, StatutEngagement, Verification } from '../../core/src/types';
import { repetesDuJour, retraitsDuJour } from '../../core/src/verification';
import { lireMesuresDesEngagements, lireSuiviDesMesures } from './coches';
import { chargerContexte, exceptionsEntre } from './contexte';
import type { Dependances, JetonAuthentifie } from './env';
import { requeteInvalide } from './erreurs';
import { lireIcones } from './preferences';
import { ajouterJours, dateLocale, debutJourLocal, versInstant } from './temps';

/**
 * État d'un engagement un jour donné. Vérifiable (preuve mesurée) : les statuts du moteur. Sans
 * preuve (ex. cours) : `prevu` à venir, `passe` ensuite, `retire` s'il a été retiré.
 */
export type EtatEngagement = StatutEngagement | 'prevu' | 'passe' | 'retire';

export interface EngagementAuCalendrier {
  id: string;
  nom: string;
  heure: string | null;
  obligatoire: boolean;
  origine: 'routine' | 'exception';
  verifiable: boolean;
  etat: EtatEngagement;
  /** Arrivé ce jour-là par un déplacement : son jour d'origine. */
  deplace_de: DateLocale | null;
  /** Retiré ce jour-là (13/12) : la raison donnée au retrait, en ses mots ; null sans raison (facultatif) ou s'il n'est pas retiré. */
  raison_retrait: string | null;
  /** Engagement répété créé hors de la configuration (12/12) : sa règle. Lui seul s'arrête depuis la page. */
  repete: { depuis: DateLocale; jours: JourSemaine[]; jusqu: DateLocale | null } | null;
  /** Sa preuve (12/12) : `coche` avec l'étiquette Todoist, ou la mesure d'un connecteur ; null s'il n'est pas suivi. */
  suivi: { mesure: Verification['mesure']; etiquette: string | null } | null;
  /** Icône choisie dans l'interface pour cet engagement (12/12) ; null : celle par défaut. */
  icone: string | null;
}

const vueSuivi = (v: Verification | undefined): EngagementAuCalendrier['suivi'] => (v ? { mesure: v.mesure, etiquette: v.etiquette ?? null } : null);

const MOIS = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Dernier jour du mois « AAAA-MM ». */
function finDuMois(mois: string): DateLocale {
  const [annee, numero] = mois.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(annee, numero, 0)).toISOString().slice(0, 10);
}

export async function moisDesEngagements(deps: Dependances, db: D1Database, jeton: JetonAuthentifie, demande: string | undefined) {
  if (demande !== undefined && !MOIS.test(demande)) throw requeteInvalide('mois invalide : attendu "AAAA-MM"');
  const maintenant = deps.maintenant();
  const charge = await chargerContexte(db, jeton.utilisateur, maintenant);
  const fuseau = deps.moteur.journeeCourante(charge.contexte).fuseau;
  const aujourdhui = dateLocale(maintenant, fuseau);
  const { routine } = routineDuJour(charge.contexte.config, aujourdhui);
  const mois = demande ?? aujourdhui.slice(0, 7);
  const debut = lundiDe(`${mois}-01`);
  const fin = ajouterJours(lundiDe(finDuMois(mois)), 6);
  // Le contexte ne garde que les exceptions récentes : celles de la période demandée sont relues.
  const [exceptions, mesures, icones, suivi] = await Promise.all([
    exceptionsEntre(db, jeton.utilisateur, debut, fin),
    lireMesuresDesEngagements(db, jeton.utilisateur, versInstant(debutJourLocal(ajouterJours(debut, -1), fuseau))),
    lireIcones(db, jeton.utilisateur),
    lireSuiviDesMesures(db, jeton.utilisateur),
  ]);
  const contexte: Contexte = { ...charge.contexte, exceptions };
  const { config } = contexte;
  // Déclaré dans la configuration : nom avec une majuscule. Créé hors d'elle : tel qu'il a été saisi.
  const nomDe = (id: string) => (Object.hasOwn(config.engagements, id) ? id.charAt(0).toUpperCase() + id.slice(1) : id);
  // Un jour que la source ne mesurait pas encore n'est pas jugé : il s'affiche « passé », non mesuré.
  const verifies = new Map(deps.moteur.verifierEngagements(contexte, mesures, debut, fin, suivi).map((v) => [`${v.date}|${v.engagement}`, v.statut]));

  const jours = [];
  for (let date = debut; date <= fin; date = ajouterJours(date, 1)) {
    const passe = date < aujourdhui;
    const prevus = deps.moteur.engagementsPrevus(contexte, date);
    // Engagements arrivés ce jour-là par un déplacement : leur jour d'origine (le dernier ajout fait foi).
    const arrivees = new Map<string, DateLocale>();
    for (const { demande: d } of exceptions) {
      if (d.type !== 'ajoute' || d.date !== date) continue;
      if (d.de) arrivees.set(d.libelle, d.de);
      else arrivees.delete(d.libelle);
    }
    const engagements: EngagementAuCalendrier[] = prevus.map((e) => {
      // La preuve : celle de la configuration, sinon celle que l'engagement porte lui-même.
      const suivi = vueSuivi(config.engagements[e.id]?.verification ?? e.verification);
      return {
        id: e.id,
        nom: e.nom,
        heure: e.heure,
        obligatoire: e.obligatoire,
        origine: e.origine,
        verifiable: suivi !== null,
        etat: verifies.get(`${date}|${e.id}`) ?? (passe ? 'passe' : 'prevu'),
        deplace_de: arrivees.get(e.id) ?? null,
        raison_retrait: null,
        repete: e.repete ? { depuis: e.repete.depuis, jours: e.repete.jours, jusqu: e.repete.jusqu ?? null } : null,
        suivi,
        icone: icones[e.id] ?? null,
      };
    });
    // Un engagement prévu (routine ou répétition) puis retiré reste affiché ce jour-là (« retiré »).
    // Déplacé, il ne l'est plus : il est à son jour d'arrivée (sauf s'il a quand même été fait ici).
    const repetes = repetesDuJour(contexte, date);
    for (const [id, vers] of retraitsDuJour(contexte, date)) {
      const statut = verifies.get(`${date}|${id}`);
      if (prevus.some((e) => e.id === id) || (vers !== null && statut === undefined)) continue;
      const regle = repetes.get(id);
      const suivi = vueSuivi(config.engagements[id]?.verification ?? regle?.verification);
      engagements.push({
        id,
        nom: nomDe(id),
        heure: null,
        obligatoire: regle?.obligatoire ?? true,
        origine: regle ? 'exception' : 'routine',
        verifiable: suivi !== null,
        etat: statut ?? 'retire',
        deplace_de: null,
        // Le dernier retrait de cet engagement ce jour-là fait foi, comme pour l'état.
        raison_retrait: exceptions.findLast((x) => x.demande.type === 'retire' && x.demande.date === date && x.demande.engagement === id)?.raison ?? null,
        repete: regle?.repete ? { depuis: regle.date, jours: regle.repete.jours, jusqu: regle.repete.jusqu ?? null } : null,
        suivi,
        icone: icones[id] ?? null,
      });
    }
    jours.push({ date, modifiable: !passe, engagements });
  }
  return {
    mois,
    aujourdhui,
    jours,
    /**
     * Les engagements déclarés dans la configuration : ce qu'on peut ajouter un jour où ils ne sont
     * pas prévus. `jours` : les jours de la semaine où la routine en vigueur aujourd'hui les prévoit.
     */
    catalogue: Object.entries(config.engagements).map(([id, e]) => ({
      id,
      nom: nomDe(id),
      verifiable: e.verification !== undefined,
      heure: e.heure ?? null,
      preparation_min: e.preparationMin ?? null,
      jours: JOURS_SEMAINE.filter((j) => (routine.jours[j]?.engagements ?? []).includes(id)),
      suivi: vueSuivi(e.verification),
      icone: icones[id] ?? null,
    })),
  };
}
