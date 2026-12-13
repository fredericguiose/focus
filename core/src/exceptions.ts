// Prix d'une exception (docs/conception.md §3.4). Resserrer est toujours permis ; desserrer
// exige une raison, et le plafond de sommeil descend au plancher de nuit une fois la soirée
// ouverte. Resserrer ou desserrer se juge sur l'EFFET : chaque nuit touchée (de la nuit courante
// à la nuit de l'exception, plus la fenêtre de régularité) est comparée avant / après.
// 02/12 : le coucher se repousse autant de fois que voulu, raison à chaque fois, jusqu'au verrou ;
// une nuit commencée ne se rouvre plus.
// 12/12 : si `sommeil.nuit` le prévoit, le coucher recule encore après le verrou (petits pas,
// friction plus forte que la raison), et on peut renoncer au coucher de la nuit (mode « sous le
// plancher », dit « −6 h ») après avoir vu ce qu'on peut retirer le lendemain pour dormir plus.

import type { Contexte, DateLocale, DemandeException, Exception, FrictionFournie, FrictionForte, Journee, PrixException, ReportDuCoucher, RetraitPropose } from './types';
import { avancement } from './conditions';
import { coucherApplique, engagementsDuJour, engagementsPrevus, exceptionsTriees, journee, journeeCourante, nuitDe, reveilLibre, routineDuJour } from './journee';
import { ajouterJours, dateCourte, ecartJours, ecrireInstant, estDate, estHeure, instantLocal, jourSemaine, lireInstant, local, minutesDe, MINUTE } from './temps';

export const RAISON_MIN_CARACTERES = 50;
/** Préparation maximale d'un engagement ajouté ou décalé (4 h). */
export const PREPARATION_MAX_MIN = 240;
/** Nuits comparées après la nuit de l'exception : la fenêtre de régularité des levers (§3.1). */
const NUITS_DE_REGULARITE = 7;
/** Au-delà, seules la semaine qui suit maintenant et celle autour de l'exception sont comparées. */
const NUITS_COMPAREES_MAX = 60;

function duree(minutes: number): string {
  const m = Math.round(minutes);
  const signe = m < 0 ? '-' : '';
  const a = Math.abs(m);
  return `${signe}${Math.floor(a / 60)}h${String(a % 60).padStart(2, '0')}`;
}

const TYPES = ['ajoute', 'retire', 'decale', 'arrete', 'coucher', 'avancer_coucher', 'sous_plancher'];

/** Une demande sans type connu ou sans date valide n'a pas de nuit : c'est une erreur d'appel. */
function verifierForme(d: DemandeException): void {
  if (!TYPES.includes(d?.type)) throw new Error(`type d'exception inconnu « ${String(d?.type)} »`);
  const date: unknown = 'nuit' in d ? d.nuit : d.date;
  if (typeof date !== 'string' || !estDate(date)) throw new Error(`date invalide « ${String(date)} » (attendu AAAA-MM-JJ)`);
}

const PREPARATION_INVALIDE = `préparation invalide : attendu un nombre entier de minutes, de 0 à ${PREPARATION_MAX_MIN}`;
const preparationValide = (m: number) => Number.isInteger(m) && m >= 0 && m <= PREPARATION_MAX_MIN;

/** Motif de refus si la demande est mal formée ou vise un engagement impossible. */
function motifInvalide(contexte: Contexte, d: DemandeException): string | undefined {
  switch (d.type) {
    case 'ajoute':
      if (!d.libelle.trim()) return 'libellé vide';
      if ((d.heure !== undefined && !estHeure(d.heure)) || (d.reveil !== undefined && !estHeure(d.reveil))) {
        return 'heure invalide : attendu "HH:MM"';
      }
      if (d.preparationMin !== undefined && !preparationValide(d.preparationMin)) return PREPARATION_INVALIDE;
      // Un engagement par nom et par jour (12/12) : le rajouter ferait deux lignes pour le même.
      if (engagementsDuJour(contexte, d.date).some((e) => e.id === d.libelle)) {
        return `« ${d.libelle.charAt(0).toUpperCase()}${d.libelle.slice(1)} » est déjà prévu le ${dateCourte(d.date)}`;
      }
      if (d.repete) {
        // La date de l'ajout est son premier jour dû : c'est elle que le prix juge.
        if (d.repete.jours.length === 0) return 'répétition sans jour de la semaine';
        if (!d.repete.jours.includes(jourSemaine(d.date))) return `le ${dateCourte(d.date)} ne fait pas partie des jours de la répétition`;
        if (d.repete.jusqu !== undefined && (!estDate(d.repete.jusqu) || d.repete.jusqu < d.date)) return 'la répétition finit avant de commencer';
      }
      return undefined;
    case 'arrete':
      // Jugé par `prixArret` (comme le retrait de la première occurrence), jamais ici.
      return undefined;
    case 'coucher':
      return estHeure(d.heure) ? undefined : 'heure invalide : attendu "HH:MM"';
    case 'avancer_coucher':
      return Number.isNaN(Date.parse(d.a)) ? 'instant invalide : attendu ISO 8601 UTC' : undefined;
    case 'sous_plancher':
      return undefined;
    case 'retire':
    case 'decale': {
      if (d.type === 'decale' && !estHeure(d.heure)) return 'heure invalide : attendu "HH:MM"';
      const present = engagementsDuJour(contexte, d.date).find((e) => e.id === d.engagement);
      const nom = `« ${d.engagement.charAt(0).toUpperCase()}${d.engagement.slice(1)} »`;
      if (!present) return `pas d'engagement ${nom} le ${dateCourte(d.date)}`;
      if (d.type === 'decale' && d.preparationMin !== undefined && !preparationValide(d.preparationMin)) return PREPARATION_INVALIDE;
      return undefined;
    }
  }
}

/** « Je vais dormir » ne peut qu'avancer le coucher : à partir du coucher appliqué, la nuit a commencé. */
function nuitCommencee(d: DemandeException, avant: Journee): string | undefined {
  if (d.type !== 'avancer_coucher' || lireInstant(d.a) < lireInstant(avant.coucherApplique)) return undefined;
  return `la nuit a déjà commencé à ${local(lireInstant(avant.coucherApplique), avant.fuseau).heure}`;
}

/**
 * Un engagement ajouté ou décalé ne réveille jamais avant `lever_plancher` (ni la veille au soir :
 * une préparation qui passe minuit donne un réveil négatif). Sinon, un engagement « 00:00 + 10 h »
 * ferait du lever un instant passé et finirait la nuit en cours.
 */
function reveilSousLePlancher(contexte: Contexte, d: DemandeException, apres: Contexte): string | undefined {
  if (d.type !== 'ajoute' && d.type !== 'decale') return undefined;
  const id = d.type === 'ajoute' ? d.libelle : d.engagement;
  const reveils = engagementsDuJour(apres, d.date)
    .filter((e) => e.id === id && e.origine === (d.type === 'ajoute' ? 'exception' : e.origine))
    .map((e) => e.reveilMin)
    .filter((r): r is number => r !== undefined);
  const plancher = minutesDe(contexte.config.sommeil.leverPlancher);
  const reveil = Math.min(...reveils);
  if (!(reveil < plancher)) return undefined;
  return `réveil à ${heureDe(reveil)}, avant le lever plancher de ${contexte.config.sommeil.leverPlancher}`;
}

function heureDe(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  const veille = minutes < 0 ? ' (la veille)' : '';
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}${veille}`;
}

/** Desserrer par nature : renoncer à un engagement, ou le repousser. */
function desserreParNature(contexte: Contexte, d: DemandeException): boolean {
  if (d.type === 'retire') return true;
  if (d.type !== 'decale') return false;
  // Sans heure, il ne fixait aucun réveil : lui en donner un ne peut qu'avancer le lever.
  const e = engagementsDuJour(contexte, d.date).find((x) => x.id === d.engagement)!;
  const reference = e.heureMin ?? e.reveilMin;
  return reference !== undefined && minutesDe(d.heure) > reference;
}

/**
 * 12/12 (Frédéric : « quand une raison est exiger il le faut pour le décalage d'heure et le
 * retrait ») : changer l'heure d'un engagement obligatoire demande une raison dans les deux sens,
 * plus tôt comme plus tard, et aussi pour donner une heure à un engagement qui n'en avait pas.
 * Plus tôt reste un resserrement (rien d'autre n'est jugé) : seule la raison s'ajoute.
 */
function decaleUnObligatoire(contexte: Contexte, d: DemandeException): boolean {
  if (d.type !== 'decale') return false;
  const e = engagementsDuJour(contexte, d.date).find((x) => x.id === d.engagement);
  if (!e || !e.obligatoire) return false;
  const reference = e.heureMin ?? e.reveilMin;
  return reference === undefined || minutesDe(d.heure) !== reference;
}

/** Les nuits dont l'exception peut changer le coucher ou le lever, à partir de la nuit courante. */
function nuitsTouchees(courante: DateLocale, nuit: DateLocale): DateLocale[] {
  const derniere = ajouterJours(nuit, NUITS_DE_REGULARITE);
  const n = ecartJours(courante, derniere);
  if (n < 0) return [];
  if (n <= NUITS_COMPAREES_MAX) return Array.from({ length: n + 1 }, (_, i) => ajouterJours(courante, i));
  // Exception lointaine : la régularité ne porte pas au-delà des blocs calculés (§3.1).
  const proches = Array.from({ length: NUITS_DE_REGULARITE + 1 }, (_, i) => ajouterJours(courante, i));
  const autour = Array.from({ length: 2 * NUITS_DE_REGULARITE + 1 }, (_, i) => ajouterJours(nuit, i - NUITS_DE_REGULARITE));
  return [...new Set([...proches, ...autour])].sort();
}

interface NuitComparee {
  nuit: DateLocale;
  avant: Journee;
  apres: Journee;
  /** Coucher plus tard, ou nuit en cours qui finit plus tôt. */
  desserree: boolean;
}

/**
 * Compare chaque nuit touchée. Une nuit est desserrée si son coucher recule, ou si elle a
 * commencé et que son lever avance (la nuit en cours finirait plus tôt). Refus net si un lever
 * à venir devient un instant passé : la journée en cours changerait sous les pieds.
 */
function comparerLesNuits(contexte: Contexte, apres: Contexte, nuits: DateLocale[]): { nuits: NuitComparee[]; leverPasse?: string } {
  const t = lireInstant(contexte.maintenant);
  const comparees: NuitComparee[] = [];
  for (const nuit of nuits) {
    const avant = journee(contexte, nuit);
    const ensuite = journee(apres, nuit);
    const leverAvant = lireInstant(avant.leverSuivant);
    const leverApres = lireInstant(ensuite.leverSuivant);
    if (leverApres <= t && t < leverAvant) {
      const heure = local(leverApres, ensuite.fuseau).heure;
      return { nuits: comparees, leverPasse: `le lever du ${dateCourte(ajouterJours(nuit, 1))} passerait à ${heure}, déjà passé` };
    }
    const commencee = t >= lireInstant(avant.coucherApplique);
    const desserree = lireInstant(ensuite.coucherApplique) > lireInstant(avant.coucherApplique) || (commencee && leverApres < leverAvant);
    comparees.push({ nuit, avant, apres: ensuite, desserree });
  }
  return { nuits: comparees };
}

/** Retirer ou repousser un engagement facultatif est libre : seul le plafond de sommeil compte. */
function facultatif(contexte: Contexte, d: DemandeException): boolean {
  if (d.type !== 'retire' && d.type !== 'decale') return false;
  return engagementsDuJour(contexte, d.date).find((e) => e.id === d.engagement)?.obligatoire === false;
}

function raisonManquante(friction: FrictionFournie | undefined, minimum = RAISON_MIN_CARACTERES): string | undefined {
  const raison = friction?.raison?.trim() ?? '';
  if (raison.length >= minimum) return undefined;
  return `raison d'au moins ${minimum} caractères exigée (${raison.length} fournis)`;
}

/** Une phrase sans casse, accents, ponctuation ni espaces : ce que la comparaison regarde. */
const nue = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Deux phrases sont les mêmes sans tenir compte de la casse, des accents, de la ponctuation ni des espaces. */
export function memePhrase(a: string, b: string): boolean {
  return nue(a) === nue(b);
}

/** La saisie en cours est-elle le début de la phrase attendue ? (Pour ne signaler qu'une vraie faute de frappe.) */
export function debutDePhrase(saisie: string, attendue: string): boolean {
  return nue(attendue).startsWith(nue(saisie));
}

/** Friction forte (12/12) : la raison d'abord, à sa longueur, puis la phrase recopiée. */
function frictionForteManquante(friction: FrictionFournie | undefined, regle: FrictionForte, phrase: string): string | undefined {
  const manque = raisonManquante(friction, Math.max(regle.raisonMin, RAISON_MIN_CARACTERES));
  if (manque) return manque;
  if (regle.phrase && !memePhrase(friction?.phrase ?? '', phrase)) return 'la phrase recopiée ne correspond pas à la phrase demandée';
  return undefined;
}

/**
 * 12/12 (Frédéric : « proposer de retirer les engagements du lendemain qui peuvent l'être ») : avant
 * de descendre sous le plancher, ce qu'on gagnerait à retirer un engagement du lendemain. Proposés :
 * les facultatifs et ceux de `sommeil.nuit.retirables`, quand le lever recule vraiment.
 */
function retraitsProposes(contexte: Contexte, nuit: DateLocale): RetraitPropose[] {
  const date = ajouterJours(nuit, 1);
  const permis = contexte.config.sommeil.nuit?.retirables ?? [];
  return engagementsPrevus(contexte, date)
    .filter((e) => e.reveil !== null && (!e.obligatoire || permis.includes(e.id)))
    .flatMap((e): RetraitPropose[] => {
      const prix = prixException(contexte, { type: 'retire', date, engagement: e.id });
      if (!prix.admissible && !prix.frictionManquante) return [];
      const gainMin = Math.round((lireInstant(prix.leverApres) - lireInstant(prix.leverAvant)) / MINUTE);
      return gainMin > 0 ? [{ date, engagement: e.id, nom: e.nom, leverApres: prix.leverApres, gainMin, raisonExigee: prix.friction !== 'aucune' }] : [];
    })
    .sort((a, b) => b.gainMin - a.gainMin);
}

/**
 * Lever visé par un engagement décalé ou retiré, sans les plafonds (04/11) : le plus tôt des
 * réveils du jour après l'exception, à défaut le reveil_libre. Rogné si le lever obtenu est plus
 * tôt ; la cause est le reveil_libre si le lever obtenu l'atteint, sinon la régularité.
 */
function leverPlafonne(ctxApres: Contexte, d: DemandeException, leverApres: number): PrixException['leverPlafonne'] {
  if (d.type !== 'decale' && d.type !== 'retire') return undefined;
  const { routine } = routineDuJour(ctxApres.config, d.date);
  const plafond = reveilLibre(ctxApres.config, routine);
  const reveils = engagementsDuJour(ctxApres, d.date).map((e) => e.reveilMin).filter((r): r is number => r !== undefined);
  const vouluMin = reveils.length > 0 ? Math.min(...reveils) : plafond;
  const voulu = instantLocal(d.date, vouluMin, routine.fuseau);
  if (leverApres >= voulu - 60_000) return undefined;
  const cause = vouluMin > plafond && leverApres >= instantLocal(d.date, plafond, routine.fuseau) - 60_000 ? 'reveil_libre' : 'regularite';
  return { voulu: ecrireInstant(voulu), cause };
}

/**
 * 02/12 : la nuit en cours a commencé (verrou posé) et un engagement ajouté, retiré ou décalé
 * reculerait son coucher : elle garde son coucher (le verrou ne se rouvre pas), seul le lever
 * peut changer. Renvoie la nuit et l'instant à figer, ou undefined.
 */
function coucherAFiger(contexte: Contexte, ctxApres: Contexte, d: DemandeException): { nuit: DateLocale; a: string } | undefined {
  if (d.type !== 'ajoute' && d.type !== 'retire' && d.type !== 'decale') return undefined;
  const courante = journeeCourante(contexte);
  const coucher = lireInstant(courante.coucherApplique);
  if (lireInstant(contexte.maintenant) < coucher || coucherApplique(ctxApres, courante.date) <= coucher) return undefined;
  return { nuit: courante.date, a: courante.coucherApplique };
}

/**
 * Changer un engagement le jour même (02/12, CDC §17) : une fois le jour D commencé (lever passé),
 * ajouter, retirer ou décaler un engagement de D est possible tant que son heure n'est pas passée
 * (sans heure : jusqu'au coucher de D) ; heure passée = refus, l'engagement est manqué. Le lever
 * de D est passé : le changement ne touche ni au lever ni au coucher (`engagementsDuJour` au
 * lever ignore ces exceptions) ; il ne sert qu'au suivi (retiré = « sauté déclaré »). Friction :
 * raison pour retirer ou repousser un obligatoire, rien sinon. Undefined : pas le jour même.
 */
function prixMemeJour(contexte: Contexte, d: DemandeException, friction: FrictionFournie | undefined): PrixException | undefined {
  if (d.type !== 'ajoute' && d.type !== 'retire' && d.type !== 'decale') return undefined;
  const t = lireInstant(contexte.maintenant);
  const jour = journee(contexte, d.date);
  if (t < lireInstant(jour.lever)) return undefined;
  const simulee: Exception = { id: '(aperçu)', demande: d, creeeLe: contexte.maintenant, pendantNuit: false };
  const ctxApres: Contexte = { ...contexte, exceptions: [...contexte.exceptions, simulee] };
  const invalide = motifInvalide(contexte, d) ?? reveilSousLePlancher(contexte, d, ctxApres);
  const apres = invalide ? jour : journee(ctxApres, d.date);
  const parNature = !invalide && desserreParNature(contexte, d);
  const bilan = {
    resserre: !invalide && !parNature && d.type !== 'retire',
    coucherAvant: jour.coucherApplique,
    coucherApres: apres.coucherApplique,
    leverAvant: jour.leverSuivant,
    leverApres: apres.leverSuivant,
    detteAvantMin: jour.detteNuitMin,
    detteApresMin: apres.detteNuitMin,
  };
  const refuse = (motif: string, f: PrixException['friction'] = 'aucune', manquante = false): PrixException => ({
    admissible: false,
    motifRefus: motif,
    friction: f,
    ...(manquante ? { frictionManquante: true } : {}),
    ...bilan,
  });
  const accepte = (f: PrixException['friction']): PrixException => ({ admissible: true, friction: f, ...bilan });

  if (t >= lireInstant(jour.leverSuivant)) return refuse(`le ${dateCourte(d.date)} est passé`);
  if (invalide) return refuse(invalide);
  const heure = (minutes: number) => instantLocal(d.date, minutes, jour.fuseau);
  if (d.type !== 'ajoute') {
    const e = engagementsDuJour(contexte, d.date).find((x) => x.id === d.engagement)!;
    const nom = `« ${d.engagement.charAt(0).toUpperCase()}${d.engagement.slice(1)} »`;
    const prevu = e.heureMin ?? e.reveilMin;
    if (prevu !== undefined && t >= heure(prevu)) {
      return refuse(`${nom} était à ${local(heure(prevu), jour.fuseau).heure} : heure passée, engagement manqué`);
    }
    if (prevu === undefined && t >= lireInstant(jour.coucherApplique)) {
      return refuse(`${nom} n'avait pas d'heure et la journée du ${dateCourte(d.date)} est finie : engagement manqué`);
    }
  }
  const nouvelle = d.type === 'retire' ? undefined : d.type === 'decale' ? d.heure : (d.heure ?? d.reveil);
  if (nouvelle !== undefined && heure(minutesDe(nouvelle)) <= t) return refuse(`${nouvelle} est déjà passé`);
  // Garde-fou : la journée en cours ne change jamais sous les pieds.
  if (apres.lever !== jour.lever || apres.coucherApplique !== jour.coucherApplique) {
    return refuse('ce changement déplacerait le lever ou le coucher du jour, déjà fixés');
  }
  const raisonDue = (parNature && !facultatif(contexte, d)) || decaleUnObligatoire(contexte, d);
  if (!raisonDue) return accepte('aucune');
  const manque = raisonManquante(friction);
  return manque ? refuse(manque, 'raison', true) : accepte('raison');
}

/**
 * Arrêter une répétition (12/12) se juge comme retirer sa première occurrence à partir de la date
 * demandée : même raison si l'engagement est obligatoire, même prix sur la nuit qui la précède. Les
 * occurrences suivantes disparaissent de la même façon ; elles ne sont pas jugées une à une.
 * Refusé si l'engagement ne se répète pas (ou plus) dans les 7 jours qui suivent la date.
 */
function prixArret(contexte: Contexte, d: Extract<DemandeException, { type: 'arrete' }>, friction: FrictionFournie | undefined): PrixException {
  const jours = Array.from({ length: 7 }, (_, i) => ajouterJours(d.date, i));
  const premier = jours.find((jour) => engagementsDuJour(contexte, jour).some((e) => e.id === d.engagement && e.repete));
  const prix = prixException(contexte, { type: 'retire', date: premier ?? d.date, engagement: d.engagement }, friction);
  if (premier) return prix;
  const { frictionManquante: _sans, ...reste } = prix;
  return { ...reste, admissible: false, friction: 'aucune', motifRefus: `« ${d.engagement.charAt(0).toUpperCase()}${d.engagement.slice(1)} » ne se répète pas à partir du ${dateCourte(d.date)}` };
}

/**
 * Les contrôles sont ordonnés : si le motif de refus porte sur la friction, tout le reste est
 * admissible. Desserrer exige une raison (friction 'raison'), avant comme après l'ouverture ;
 * après, le plafond de sommeil descend au plancher de nuit. Un coucher repoussé après l'ouverture
 * est une décision de nuit : à enregistrer avec `pendantNuit: true` et `nuitDecision` (la nuit
 * qu'il desserre), sans limite de nombre (02/12). Une nuit commencée ne se repousse plus ; un
 * engagement changé pendant la nuit garde son coucher (`coucherFige`, à enregistrer aussi).
 * Lève une erreur si la demande n'a pas de nuit.
 */
export function prixException(contexte: Contexte, demande: DemandeException, friction?: FrictionFournie): PrixException {
  const { sommeil } = contexte.config;
  const t = lireInstant(contexte.maintenant);
  verifierForme(demande);
  if (demande.type === 'arrete') return prixArret(contexte, demande, friction);
  const memeJour = prixMemeJour(contexte, demande, friction);
  if (memeJour) return memeJour;
  const nuit = nuitDe(demande);
  const avant = journee(contexte, nuit);
  const simulee: Exception = { id: '(aperçu)', demande, creeeLe: contexte.maintenant, pendantNuit: false };
  let ctxApres: Contexte = { ...contexte, exceptions: [...contexte.exceptions, simulee] };
  const invalide = motifInvalide(contexte, demande) ?? nuitCommencee(demande, avant) ?? reveilSousLePlancher(contexte, demande, ctxApres);
  const passee = t >= lireInstant(avant.leverSuivant);
  const fige = invalide || passee ? undefined : coucherAFiger(contexte, ctxApres, demande);
  if (fige) {
    const verrou: Exception = { id: '(verrou)', demande: { type: 'avancer_coucher', nuit: fige.nuit, a: fige.a }, creeeLe: contexte.maintenant, pendantNuit: false };
    ctxApres = { ...ctxApres, exceptions: [...ctxApres.exceptions, verrou] };
  }
  const apres = invalide ? avant : journee(ctxApres, nuit);

  const comparaison: { nuits: NuitComparee[]; leverPasse?: string } = invalide || passee ? { nuits: [] } : comparerLesNuits(contexte, ctxApres, nuitsTouchees(journeeCourante(contexte).date, nuit));
  const desserrees = comparaison.nuits.filter((n) => n.desserree);
  const parNature = !invalide && desserreParNature(contexte, demande);

  const bilan = {
    resserre: !invalide && !comparaison.leverPasse && !parNature && desserrees.length === 0,
    coucherAvant: avant.coucherApplique,
    coucherApres: apres.coucherApplique,
    leverAvant: avant.leverSuivant,
    leverApres: apres.leverSuivant,
    detteAvantMin: avant.detteNuitMin,
    detteApresMin: apres.detteNuitMin,
    ...(() => {
      const rogne = invalide ? undefined : leverPlafonne(ctxApres, demande, lireInstant(apres.leverSuivant));
      return rogne ? { leverPlafonne: rogne } : {};
    })(),
  };
  // 12/12 : ce que la nuit ajoute au prix (friction forte, propositions), lu par `accepte` et `refuse`.
  let extras: Partial<PrixException> = {};
  const accepte = (f: PrixException['friction'], nuitDecision?: DateLocale): PrixException => ({
    admissible: true,
    friction: f,
    ...(nuitDecision !== undefined ? { nuitDecision } : {}),
    ...(fige ? { coucherFige: fige } : {}),
    ...bilan,
    ...extras,
  });
  const refuse = (motif: string, f: PrixException['friction'] = 'aucune', manquante = false): PrixException => ({
    admissible: false,
    motifRefus: motif,
    friction: f,
    ...(manquante ? { frictionManquante: true } : {}),
    ...bilan,
    ...extras,
  });

  if (invalide) return refuse(invalide);
  if (passee) return refuse(`la nuit du ${dateCourte(nuit)} est passée`);
  if (comparaison.leverPasse) return refuse(comparaison.leverPasse);

  const regles = sommeil.nuit;
  const courante = journeeCourante(contexte).date;
  const proposer = (n: DateLocale): Partial<PrixException> => {
    const retirables = retraitsProposes(contexte, n);
    return retirables.length > 0 ? { retirables } : {};
  };
  if (demande.type === 'sous_plancher') {
    // 12/12 : plus de coucher cette nuit. Se décide la nuit même, une fois la soirée ouverte, avec
    // la friction la plus forte, après avoir vu ce qu'on peut retirer demain pour dormir plus.
    const regle = regles?.sousPlancher;
    if (!regle) return refuse("renoncer au coucher n'est pas prévu par la configuration (sommeil.nuit.sous_plancher)");
    if (nuit !== courante) return refuse('on ne renonce qu\'au coucher de la nuit en cours');
    if (avant.sousPlancherDepuis !== undefined) return refuse('le coucher de cette nuit est déjà levé');
    if (t < lireInstant(avant.ouverture)) {
      return refuse(`on ne renonce au coucher qu'une fois la soirée ouverte, à ${local(lireInstant(avant.ouverture), avant.fuseau).heure}`);
    }
    const phrase = `Je renonce à mon coucher de cette nuit. Je me lève à ${local(lireInstant(avant.leverSuivant), avant.fuseau).heure} et chaque minute passée debout est du sommeil perdu.`;
    extras = { raisonMin: Math.max(regle.raisonMin, RAISON_MIN_CARACTERES), ...(regle.phrase ? { phraseAttendue: phrase } : {}), ...proposer(nuit) };
    const manque = frictionForteManquante(friction, regle, phrase);
    return manque ? refuse(manque, 'sous_plancher', true) : accepte('sous_plancher', nuit);
  }
  if (bilan.resserre) {
    // Plus strict : toujours permis. Seule exception (12/12) : l'heure d'un engagement obligatoire
    // ne change pas sans raison, même vers plus tôt.
    if (!decaleUnObligatoire(contexte, demande)) return accepte('aucune');
    const manque = raisonManquante(friction);
    return manque ? refuse(manque, 'raison', true) : accepte('raison');
  }

  // Nuits à juger : celles que l'effet desserre ; à défaut (renoncer sans effet), celle de l'exception.
  const ciblees: NuitComparee[] = desserrees.length > 0 ? desserrees : [{ nuit, avant, apres, desserree: true }];
  const ouverte = (n: NuitComparee) => t >= lireInstant(n.avant.ouverture);
  // Sommeil prévu, compté depuis l'endormissement (coucher + délai d'endormissement).
  const sommeilDe = (n: NuitComparee) => sommeil.cibleMin - n.apres.detteNuitMin;
  // 02/12 (Frédéric : « si j'ai fait aucune tâche ok sinon non ») : le plancher de nuit n'est
  // ouvert qu'après l'ouverture ET si au moins une P1/P2 du jour est faite ; sinon le minimum tient.
  const uneFaite = (n: NuitComparee) =>
    avancement(contexte.config, contexte.faits, n.nuit, lireInstant(n.avant.lever), 'prioritaires').faites > 0;
  const sousLePlafond = (facultatif: boolean): PrixException | undefined => {
    for (const n of ciblees) {
      // 12/12 : une nuit sans coucher (mode sous le plancher) n'a plus de plancher à tenir.
      if (n.apres.sousPlancherDepuis !== undefined) continue;
      const plancher = ouverte(n) && uneFaite(n);
      const [plafond, nom] = plancher
        ? [sommeil.plancherNuitMin, 'le plancher de nuit']
        : [sommeil.minimumMin, ouverte(n) ? 'le minimum (aucune tâche P1/P2 faite : pas de plancher de nuit)' : 'le minimum'];
      const prevu = sommeilDe(n);
      if (prevu < plafond) {
        const quelle = n.nuit === nuit ? '' : ` la nuit du ${dateCourte(n.nuit)}`;
        // 12/12 : avant de descendre plus bas, ce qu'on peut retirer demain ; puis, s'il est prévu,
        // renoncer au coucher (à partir de l'ouverture de la soirée).
        if (demande.type === 'coucher' && n.nuit === courante) {
          extras = { ...extras, ...proposer(n.nuit), ...(regles?.sousPlancher && ouverte(n) ? { sousPlancherPossible: true } : {}) };
        }
        return refuse(`sommeil prévu${quelle} ${duree(prevu)}, sous ${nom} de ${duree(plafond)}`, facultatif ? 'aucune' : 'raison');
      }
    }
    return undefined;
  };

  if (facultatif(contexte, demande)) return sousLePlafond(true) ?? accepte('aucune');

  // La nuit la plus chère : la première desserrée (les suivantes ouvrent plus tard).
  const premiere = ciblees[0]!;
  // 02/12 : verrou posé = plus de réouverture. 12/12 : sauf si `sommeil.nuit.apres_verrou` le
  // prévoit : le coucher recule alors par petits pas, chacun payé d'une friction plus forte.
  // Une soirée rouverte par un premier report d'après le verrou reste sous ces règles jusqu'au lever.
  const apresVerrou =
    demande.type === 'coucher' &&
    (t >= lireInstant(premiere.avant.coucherApplique) || (regles?.apresVerrou !== undefined && verrouDejaPose(contexte, premiere.nuit)));
  const regle = apresVerrou ? regles?.apresVerrou : undefined;
  if (apresVerrou) {
    const { fuseau } = premiere.avant;
    if (!regle) {
      const heure = local(lireInstant(premiere.avant.coucherApplique), fuseau).heure;
      return refuse(`la nuit a commencé à ${heure} : le verrou est posé, le coucher ne recule plus`);
    }
    const voulu = lireInstant(premiere.apres.coucherApplique);
    if (voulu <= t) return refuse(`${local(voulu, fuseau).heure} est déjà passé`);
    const auPlusTard = t + regle.pasMaxMin * MINUTE;
    extras = { coucherAuPlusTard: ecrireInstant(auPlusTard) };
    if (voulu > auPlusTard) {
      return refuse(`après le verrou, le coucher recule de ${duree(regle.pasMaxMin)} au plus à la fois : ${local(auPlusTard, fuseau).heure} au plus tard`);
    }
  }
  const refus = sousLePlafond(false);
  if (refus) return refus;
  if (regle) {
    const heure = local(lireInstant(premiere.apres.coucherApplique), premiere.apres.fuseau).heure;
    const phrase = `Je repousse mon coucher à ${heure} et je dormirai ${duree(sommeilDe(premiere))} au lieu de ${duree(sommeil.cibleMin)}.`;
    extras = { ...extras, raisonMin: Math.max(regle.raisonMin, RAISON_MIN_CARACTERES), ...(regle.phrase ? { phraseAttendue: phrase } : {}) };
    const manque = frictionForteManquante(friction, regle, phrase);
    return manque ? refuse(manque, 'verrou', true) : accepte('verrou', premiere.nuit);
  }
  const manque = raisonManquante(friction);
  if (manque) return refuse(manque, 'raison', true);
  // Après l'ouverture, repousser le coucher (ou raccourcir la nuit en cours) est une décision de
  // nuit, journalisée, sans limite de nombre (02/12). Décaler ou retirer un engagement n'en est
  // jamais une (04/11 : une raison suffit).
  const decision = ouverte(premiere) && demande.type !== 'decale' && demande.type !== 'retire';
  return accepte('raison', decision ? premiere.nuit : undefined);
}

/**
 * 12/12 : le verrou de cette nuit a-t-il déjà été posé une fois ? Vrai si une exception de coucher
 * de la nuit a été créée alors que la nuit avait commencé (coucher reculé après le verrou, coucher
 * levé après le verrou). La soirée ainsi rouverte reste sous les règles d'après le verrou : sinon
 * un premier petit pas, payé cher, ouvrirait la porte à des reports ordinaires.
 */
export function verrouDejaPose(contexte: Contexte, nuit: DateLocale): boolean {
  const triees = exceptionsTriees(contexte.exceptions);
  return triees.some((e, i) => {
    const d = e.demande;
    if ((d.type !== 'coucher' && d.type !== 'sous_plancher') || d.nuit !== nuit) return false;
    return lireInstant(e.creeeLe) >= coucherApplique({ ...contexte, exceptions: triees.slice(0, i) }, nuit);
  });
}

/**
 * Couchers repoussés des nuits de `du` à `au` (02/12) : chaque exception `coucher` dont le
 * coucher appliqué recule par rapport à celui que donnaient les exceptions créées avant elle.
 * 13/12 (« Retirer un engagement ou le décaler reporte techniquement le coucher ») : un engagement
 * du jour D retiré ou décalé recule le lever de D, donc le coucher de la nuit D − 1 ; il compte
 * de la même façon, avec le nom de l'engagement.
 */
export function reportsDuCoucher(contexte: Contexte, du: DateLocale, au: DateLocale): ReportDuCoucher[] {
  const triees = exceptionsTriees(contexte.exceptions);
  const reports: ReportDuCoucher[] = [];
  triees.forEach((e, i) => {
    const d = e.demande;
    // 12/12 : renoncer au coucher (mode sous le plancher) est aussi un report, jusqu'au lever.
    const geste = d.type === 'retire' || d.type === 'decale' ? d.type : undefined;
    if (d.type !== 'coucher' && d.type !== 'sous_plancher' && !geste) return;
    const nuit = 'nuit' in d ? d.nuit : ajouterJours(d.date, -1);
    if (nuit < du || nuit > au) return;
    const avant = coucherApplique({ ...contexte, exceptions: triees.slice(0, i) }, nuit);
    const apres = coucherApplique({ ...contexte, exceptions: triees.slice(0, i + 1) }, nuit);
    if (apres <= avant) return;
    reports.push({
      nuit,
      ...(geste && 'engagement' in d ? { engagement: d.engagement, geste } : {}),
      exception: e.id,
      le: e.creeeLe,
      avant: ecrireInstant(avant),
      apres: ecrireInstant(apres),
      raison: e.raison ?? null,
      ...(d.type === 'sous_plancher' ? { sansCoucher: true as const } : {}),
    });
  });
  return reports;
}
