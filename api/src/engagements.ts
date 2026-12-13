// GET /v1/engagements?mois=AAAA-MM : les engagements d'un mois, jour par jour, pour la page
// Engagements (refonte du 12/12). Les semaines sont servies entières (du lundi qui précède le 1er
// au dimanche qui suit le dernier jour) : le calendrier affiche des semaines complètes et un
// engagement peut passer d'un mois à l'autre.
import { lundiDe } from '../../core/src/dette';
import type { Contexte, DateLocale, StatutEngagement } from '../../core/src/types';
import { retraitsDuJour } from '../../core/src/verification';
import { lireMesuresDesEngagements } from './coches';
import { chargerContexte, exceptionsEntre } from './contexte';
import type { Dependances, JetonAuthentifie } from './env';
import { requeteInvalide } from './erreurs';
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
}

const MOIS = /^\d{4}-(0[1-9]|1[0-2])$/;
const nomDe = (id: string) => id.charAt(0).toUpperCase() + id.slice(1);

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
  const mois = demande ?? aujourdhui.slice(0, 7);
  const debut = lundiDe(`${mois}-01`);
  const fin = ajouterJours(lundiDe(finDuMois(mois)), 6);
  // Le contexte ne garde que les exceptions récentes : celles de la période demandée sont relues.
  const [exceptions, mesures] = await Promise.all([
    exceptionsEntre(db, jeton.utilisateur, debut, fin),
    lireMesuresDesEngagements(db, jeton.utilisateur, versInstant(debutJourLocal(ajouterJours(debut, -1), fuseau))),
  ]);
  const contexte: Contexte = { ...charge.contexte, exceptions };
  const { config } = contexte;
  const verifiable = (id: string) => config.engagements[id]?.verification !== undefined;
  const verifies = new Map(deps.moteur.verifierEngagements(contexte, mesures, debut, fin).map((v) => [`${v.date}|${v.engagement}`, v.statut]));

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
    const engagements: EngagementAuCalendrier[] = prevus.map((e) => ({
      id: e.id,
      nom: e.nom,
      heure: e.heure,
      obligatoire: e.obligatoire,
      origine: e.origine,
      verifiable: verifiable(e.id),
      etat: verifies.get(`${date}|${e.id}`) ?? (passe ? 'passe' : 'prevu'),
      deplace_de: arrivees.get(e.id) ?? null,
    }));
    // Un engagement de la routine retiré reste affiché ce jour-là (« retiré »). Déplacé, il ne l'est
    // plus : il est à son jour d'arrivée (sauf s'il a quand même été fait ici).
    for (const [id, vers] of retraitsDuJour(contexte, date)) {
      const statut = verifies.get(`${date}|${id}`);
      if (prevus.some((e) => e.id === id) || (vers !== null && statut === undefined)) continue;
      engagements.push({ id, nom: nomDe(id), heure: null, obligatoire: true, origine: 'routine', verifiable: verifiable(id), etat: statut ?? 'retire', deplace_de: null });
    }
    jours.push({ date, modifiable: !passe, engagements });
  }
  return {
    mois,
    aujourdhui,
    jours,
    /** Ce qu'on peut ajouter un jour : les engagements déclarés dans la configuration. */
    catalogue: Object.entries(config.engagements).map(([id, e]) => ({
      id,
      nom: nomDe(id),
      verifiable: e.verification !== undefined,
      heure: e.heure ?? null,
      preparation_min: e.preparationMin ?? null,
    })),
  };
}
