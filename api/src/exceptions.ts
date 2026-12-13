// Exceptions (conception §3.4) : l'aperçu et l'enregistrement passent par le même calcul du
// moteur ; seul l'enregistrement écrit. Aucune règle de friction n'est recodée ici.
import { type Contexte, type DemandeException, type FrictionFournie, type JourSemaine, type Moteur, type PrixException, type Repetition, TYPES_DE_MESURE, type TypeMesure, type Verification } from '../../core/src/types';
import { PREPARATION_MAX_MIN } from '../../core/src/exceptions';
import { ajouterJours, dateCourte, JOURS_SEMAINE, jourSemaine } from '../../core/src/temps';
import { instructionMarquerAgenda } from './agenda';
import { instructionsInvalider } from './cache';
import { chargerContexte, nouvelIdentifiant } from './contexte';
import type { Dependances, JetonAuthentifie } from './env';
import { ErreurApi, requeteInvalide } from './erreurs';
import { estDateLocale } from './temps';
import { booleenFacultatif, type Corps, dateLocale, entierFacultatif, heureLocale, texte, texteFacultatif } from './validation';

const TYPES = ['ajoute', 'retire', 'decale', 'deplace', 'arrete', 'decale_suite', 'coucher', 'avancer_coucher', 'sous_plancher'] as const;

const estObjet = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * `repete` (12/12) : `{ jours: ["lun", "mer"], jusqu?: "AAAA-MM-JJ" }`. L'engagement revient chaque
 * semaine ces jours-là.
 */
function lireRepetition(corps: Corps): Repetition | undefined {
  const v = corps.repete;
  if (v === undefined || v === null) return undefined;
  const attendu = `Champ « repete » : { jours: [${JOURS_SEMAINE.join(', ')}], jusqu?: "AAAA-MM-JJ" } attendu.`;
  if (!estObjet(v) || !Array.isArray(v.jours) || v.jours.length === 0) throw requeteInvalide(attendu, { champ: 'repete' });
  const jours = [...new Set(v.jours)];
  if (jours.some((j) => !(JOURS_SEMAINE as unknown[]).includes(j))) throw requeteInvalide(attendu, { champ: 'repete' });
  if (v.jusqu !== undefined && v.jusqu !== null && !estDateLocale(v.jusqu)) throw requeteInvalide(attendu, { champ: 'repete' });
  // Dans l'ordre de la semaine, quelle que soit la saisie.
  return { jours: JOURS_SEMAINE.filter((j) => jours.includes(j)), ...(estDateLocale(v.jusqu) ? { jusqu: v.jusqu } : {}) };
}

/**
 * `verification` (12/12) : la preuve d'un engagement créé hors de la configuration, sous la même
 * forme qu'elle (`{ mesure, etiquette? }`) : une tâche Todoist cochée qui porte l'étiquette
 * (`coche`), ou une mesure d'un connecteur (`seance`).
 */
function lireVerification(corps: Corps): Verification | undefined {
  const v = corps.verification;
  if (v === undefined || v === null) return undefined;
  const attendu = `Champ « verification » : { mesure: ${TYPES_DE_MESURE.join(' | ')}, etiquette? } attendu ; etiquette va avec mesure: coche, et seulement avec elle.`;
  if (!estObjet(v) || !(TYPES_DE_MESURE as readonly unknown[]).includes(v.mesure)) throw requeteInvalide(attendu, { champ: 'verification' });
  const etiquette = typeof v.etiquette === 'string' ? v.etiquette.trim() : undefined;
  if ((v.etiquette !== undefined && v.etiquette !== null && !etiquette) || (etiquette ?? '').length > 100) throw requeteInvalide(attendu, { champ: 'verification' });
  if ((v.mesure === 'coche') !== (etiquette !== undefined)) throw requeteInvalide(attendu, { champ: 'verification' });
  return { mesure: v.mesure as TypeMesure, ...(etiquette ? { etiquette } : {}) };
}

/** Premier jour dû d'une répétition à partir de `date` : le premier jour de la règle, dans la semaine qui suit. */
function premierJour(date: string, jours: JourSemaine[]): string {
  for (let i = 0; i < 7; i++) {
    const jour = ajouterJours(date, i);
    if (jours.includes(jourSemaine(jour))) return jour;
  }
  return date;
}

function lireDemande(corps: Corps, contexte: Contexte, moteur: Moteur): DemandeException {
  const type = corps.type;
  switch (type) {
    case 'ajoute': {
      const heure = corps.heure === undefined ? undefined : heureLocale(corps, 'heure');
      const reveil = corps.reveil === undefined ? undefined : heureLocale(corps, 'reveil');
      const libelle = texte(corps, 'libelle', 100).trim();
      // Sans heure (12/12), un engagement ne fixe pas le réveil : il est dû dans la journée. C'est
      // sa preuve, celle de la configuration ou la sienne (`verification`), qui dit s'il est fait.
      const preparationMin = entierFacultatif(corps, 'preparation_min', 0, PREPARATION_MAX_MIN);
      const obligatoire = booleenFacultatif(corps, 'obligatoire');
      const repete = lireRepetition(corps);
      const verification = lireVerification(corps);
      if (verification && Object.hasOwn(contexte.config.engagements, libelle)) {
        throw requeteInvalide('Cet engagement est déclaré dans la configuration : sa preuve est celle de la configuration.', { champ: 'verification' });
      }
      const date = dateLocale(corps, 'date');
      return {
        type,
        // Répété : sa date est son premier jour dû, celui que le prix juge.
        date: repete ? premierJour(date, repete.jours) : date,
        libelle,
        ...(heure ? { heure } : {}),
        ...(preparationMin !== undefined ? { preparationMin } : {}),
        ...(reveil ? { reveil } : {}),
        ...(obligatoire !== undefined ? { obligatoire } : {}),
        ...(repete ? { repete } : {}),
        ...(verification ? { verification } : {}),
      };
    }
    case 'arrete':
      return { type, date: dateLocale(corps, 'date'), engagement: texte(corps, 'engagement', 100) };
    case 'retire':
      return { type, date: dateLocale(corps, 'date'), engagement: texte(corps, 'engagement', 100) };
    case 'decale': {
      const preparationMin = entierFacultatif(corps, 'preparation_min', 0, PREPARATION_MAX_MIN);
      return {
        type,
        date: dateLocale(corps, 'date'),
        engagement: texte(corps, 'engagement', 100),
        heure: heureLocale(corps, 'heure'),
        ...(preparationMin !== undefined ? { preparationMin } : {}),
      };
    }
    case 'coucher':
      return { type, nuit: dateLocale(corps, 'nuit'), heure: heureLocale(corps, 'heure') };
    case 'avancer_coucher':
      // « Je vais dormir » : l'heure est celle du serveur, jamais celle que le client annonce.
      return {
        type,
        nuit: corps.nuit === undefined ? moteur.journeeCourante(contexte).date : dateLocale(corps, 'nuit'),
        a: contexte.maintenant,
      };
    case 'sous_plancher':
      // 12/12 : renoncer au coucher de la nuit en cours (mode « −6 h »).
      return { type, nuit: corps.nuit === undefined ? moteur.journeeCourante(contexte).date : dateLocale(corps, 'nuit') };
    default:
      throw requeteInvalide(`Champ « type » : un parmi ${TYPES.join(', ')}.`, { champ: 'type' });
  }
}

/**
 * Déplacement (12/12) : l'engagement quitte un jour pour un autre. Le moteur reçoit deux exceptions
 * liées (retrait marqué `vers`, ajout marqué `de`), jugées l'une après l'autre et écrites ensemble
 * ou pas du tout : un engagement déplacé n'est pas un engagement sauté, à condition qu'il soit
 * vraiment dû ailleurs.
 */
function lireDeplacement(corps: Corps, contexte: Contexte, moteur: Moteur): [DemandeException, DemandeException] {
  const date = dateLocale(corps, 'date');
  const vers = dateLocale(corps, 'vers');
  const engagement = texte(corps, 'engagement', 100);
  if (vers === date) throw requeteInvalide('Un déplacement demande deux jours différents.', { champ: 'vers' });
  const actuel = moteur.engagementsPrevus(contexte, date).find((e) => e.id === engagement);
  if (moteur.engagementsPrevus(contexte, vers).some((e) => e.id === engagement)) {
    throw requeteInvalide(`« ${actuel?.nom ?? engagement} » est déjà prévu le ${dateCourte(vers)}`, { champ: 'vers' });
  }
  const heure = corps.heure === undefined ? undefined : heureLocale(corps, 'heure');
  const declare = contexte.config.engagements[engagement];
  // La préparation suit l'engagement : celle qu'il a ce jour-là, à défaut celle de la configuration.
  const preparationDuJour = actuel?.heure && actuel.reveil ? Math.round((Date.parse(actuel.heure) - Date.parse(actuel.reveil)) / 60000) : undefined;
  const preparationMin = preparationDuJour ?? declare?.preparationMin;
  return [
    { type: 'retire', date, engagement, vers },
    {
      type: 'ajoute',
      date: vers,
      libelle: engagement,
      de: date,
      ...(heure ? { heure, ...(preparationMin !== undefined ? { preparationMin } : {}) } : {}),
      // Un engagement facultatif le reste une fois déplacé.
      ...(actuel?.obligatoire === false ? { obligatoire: false } : {}),
      // Un engagement créé hors de la configuration emporte sa preuve.
      ...(!declare && actuel?.verification ? { verification: actuel.verification } : {}),
    },
  ];
}

/**
 * Changer l'heure d'un engagement répété pour ce jour et tous les suivants (12/12). Ce n'est pas un
 * type du moteur : la répétition s'arrête ce jour-là et reprend le même jour avec la nouvelle heure,
 * deux exceptions jugées l'une après l'autre et écrites ensemble ou pas du tout. Les jours d'avant
 * gardent l'ancienne heure. `heure` absente : la suite est sans heure.
 */
function lireDecalageDeLaSuite(corps: Corps, contexte: Contexte, moteur: Moteur): [DemandeException, DemandeException] {
  const date = dateLocale(corps, 'date');
  const engagement = texte(corps, 'engagement', 100);
  const heure = corps.heure === undefined || corps.heure === null ? undefined : heureLocale(corps, 'heure');
  const actuel = moteur.engagementsPrevus(contexte, date).find((e) => e.id === engagement);
  if (!actuel?.repete) {
    throw requeteInvalide(`« ${actuel?.nom ?? engagement} » ne se répète pas le ${dateCourte(date)} : seul un engagement répété créé hors de la configuration change pour la suite.`, { champ: 'engagement' });
  }
  // La préparation suit l'engagement, sauf si la demande en donne une autre.
  const preparationDuJour = actuel.heure && actuel.reveil ? Math.round((Date.parse(actuel.heure) - Date.parse(actuel.reveil)) / 60000) : undefined;
  const preparationMin = entierFacultatif(corps, 'preparation_min', 0, PREPARATION_MAX_MIN) ?? preparationDuJour;
  return [
    { type: 'arrete', date, engagement },
    {
      type: 'ajoute',
      date,
      libelle: engagement,
      ...(heure ? { heure, ...(preparationMin !== undefined ? { preparationMin } : {}) } : {}),
      ...(actuel.obligatoire === false ? { obligatoire: false } : {}),
      repete: { jours: actuel.repete.jours, ...(actuel.repete.jusqu ? { jusqu: actuel.repete.jusqu } : {}) },
      ...(actuel.verification ? { verification: actuel.verification } : {}),
    },
  ];
}

function vueDemande(d: DemandeException): Record<string, unknown> {
  if (d.type === 'ajoute' || d.type === 'decale') {
    const { preparationMin, ...reste } = d;
    return { ...reste, ...(preparationMin !== undefined ? { preparation_min: preparationMin } : {}) };
  }
  return { ...d };
}

function vuePrix(p: PrixException) {
  return {
    admissible: p.admissible,
    motif_refus: p.motifRefus ?? null,
    friction: p.friction,
    friction_manquante: p.frictionManquante === true,
    resserre: p.resserre,
    coucher_avant: p.coucherAvant,
    coucher_apres: p.coucherApres,
    lever_avant: p.leverAvant,
    lever_apres: p.leverApres,
    dette_avant_min: p.detteAvantMin,
    dette_apres_min: p.detteApresMin,
    nuit_decision: p.nuitDecision ?? null,
    lever_plafonne: p.leverPlafonne ?? null,
    coucher_fige: p.coucherFige ?? null,
    // 12/12 (nuit) : présents seulement quand le moteur les donne.
    ...(p.raisonMin !== undefined ? { raison_min: p.raisonMin } : {}),
    ...(p.phraseAttendue !== undefined ? { phrase_attendue: p.phraseAttendue } : {}),
    ...(p.coucherAuPlusTard !== undefined ? { coucher_au_plus_tard: p.coucherAuPlusTard } : {}),
    ...(p.retirables
      ? {
          retirables: p.retirables.map((r) => ({
            date: r.date,
            engagement: r.engagement,
            nom: r.nom,
            lever_apres: r.leverApres,
            gain_min: r.gainMin,
            raison_exigee: r.raisonExigee,
          })),
        }
      : {}),
    ...(p.sousPlancherPossible ? { sous_plancher_possible: true } : {}),
  };
}

/** Une exception du moteur et son prix. Un déplacement en compte deux, toutes les autres demandes une. */
interface Etape {
  demande: DemandeException;
  prix: PrixException;
}

async function calculer(deps: Dependances, db: D1Database, jeton: JetonAuthentifie, corps: Corps) {
  const { contexte, version } = await chargerContexte(db, jeton.utilisateur, deps.maintenant());
  const raison = texteFacultatif(corps, 'raison', 2000);
  // 02/12 : plus de phrase à recopier avant le verrou ; un ancien client qui l'envoie encore n'est
  // pas refusé. 12/12 : la phrase sert de nouveau, après le verrou et pour renoncer au coucher.
  const phrase = texteFacultatif(corps, 'phrase', 500);
  const friction: FrictionFournie = { ...(raison !== undefined ? { raison } : {}), ...(phrase !== undefined ? { phrase } : {}) };
  let etapes: [Etape, ...Etape[]];
  if (corps.type === 'deplace' || corps.type === 'decale_suite') {
    // Deux exceptions liées : un déplacement (retrait puis ajout ailleurs), ou une répétition qui
    // change d'heure (arrêt puis reprise). La seconde est jugée une fois la première appliquée :
    // c'est l'état dans lequel elle sera enregistrée.
    const [premiere, seconde] = corps.type === 'deplace' ? lireDeplacement(corps, contexte, deps.moteur) : lireDecalageDeLaSuite(corps, contexte, deps.moteur);
    const apres: Contexte = { ...contexte, exceptions: [...contexte.exceptions, { id: 'premiere', demande: premiere, creeeLe: contexte.maintenant, pendantNuit: false }] };
    etapes = [
      { demande: premiere, prix: deps.moteur.prixException(contexte, premiere, friction) },
      { demande: seconde, prix: deps.moteur.prixException(apres, seconde, friction) },
    ];
  } else {
    const demande = lireDemande(corps, contexte, deps.moteur);
    etapes = [{ demande, prix: deps.moteur.prixException(contexte, demande, friction) }];
  }
  return { contexte, version, friction, etapes };
}

/** `prix_ajout` et `demande_ajout` : seulement pour une demande en deux exceptions (déplacement : le jour d'arrivée ; `decale_suite` : la reprise). */
function vueEtapes([premiere, seconde]: Etape[]) {
  return {
    demande: vueDemande(premiere!.demande),
    prix: vuePrix(premiere!.prix),
    ...(seconde ? { demande_ajout: vueDemande(seconde.demande), prix_ajout: vuePrix(seconde.prix) } : {}),
  };
}

export async function apercuException(deps: Dependances, db: D1Database, jeton: JetonAuthentifie, corps: Corps) {
  return vueEtapes((await calculer(deps, db, jeton, corps)).etapes);
}

export async function enregistrerException(deps: Dependances, db: D1Database, jeton: JetonAuthentifie, corps: Corps) {
  const { contexte, version, friction, etapes } = await calculer(deps, db, jeton, corps);
  for (const { prix } of etapes) {
    if (!prix.admissible) {
      throw new ErreurApi(422, 'exception_refusee', prix.motifRefus ?? 'Exception refusée.', vueEtapes(etapes));
    }
    // Garde-fou : le moteur vérifie le contenu de la friction ; on refuse au moins son absence.
    if (prix.friction !== 'aucune' && !friction.raison) {
      throw new ErreurApi(422, 'friction_manquante', 'Cette exception demande une raison.', vueEtapes(etapes));
    }
  }
  const jourDe = (d: DemandeException) => ('nuit' in d ? d.nuit : d.date);
  const appareil = typeof corps.appareil === 'string' && corps.appareil !== '' ? corps.appareil.slice(0, 100) : jeton.nom;
  const inserer = (ident: string, d: DemandeException, raisonLigne: string | null, nuitDecision: string | null) =>
    db
      .prepare(
        `INSERT INTO exceptions (id, utilisateur, jour, type, raison, pendant_nuit, nuit_decision, appareil, details, version_config, cree_le)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(ident, jeton.utilisateur, jourDe(d), d.type, raisonLigne, nuitDecision === null ? 0 : 1, nuitDecision, appareil, JSON.stringify(d), version, contexte.maintenant);
  const ids = etapes.map(() => nouvelIdentifiant('e'));
  await db.batch([
    ...etapes.flatMap(({ demande, prix }, i) => [
      // Décision de nuit (coucher repoussé après l'ouverture) : journalisée sur la nuit que le moteur
      // désigne ; autant que voulu depuis le 02/12 (migration 0007 : plus d'index unique par nuit).
      inserer(ids[i]!, demande, friction.raison ?? null, prix.nuitDecision ?? null),
      // Nuit commencée : l'engagement change, le verrou reste (coucher figé, 02/12).
      ...(prix.coucherFige
        ? [inserer(nouvelIdentifiant('e'), { type: 'avancer_coucher', nuit: prix.coucherFige.nuit, a: prix.coucherFige.a }, `verrou gardé : ${demande.type} ${jourDe(demande)}`, null)]
        : []),
    ]),
    ...instructionsInvalider(db, jeton.utilisateur),
    // Coucher ou lever changé : bloc « Dormir » de Google Agenda à resynchroniser.
    instructionMarquerAgenda(db, jeton.utilisateur, contexte.maintenant),
  ]);
  return { id: ids[0]!, ...(ids[1] ? { id_ajout: ids[1] } : {}), ...vueEtapes(etapes) };
}
