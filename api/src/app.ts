import { enregistrerActiviteClaude, usageClaude } from './claude-code';
import { moisDesEngagements } from './engagements';
import { choisirIcone, enregistrerGroupes, groupesApps } from './preferences';
import { Hono, type MiddlewareHandler } from 'hono';
import { gardeAcces, horsHoteApi } from './acces';
import { actualiser, synchroniserSource } from './actualiser';
import { aiguillage } from './aiguillage';
import { TOUS, exigerJeton } from './auth';
import { invaliderTout } from './cache';
import { recevoirConfig, versionActive } from './config';
import { adresseRetour, connecterGoogle, deconnecterGoogle, etatConnecteurs, retourGoogle } from './connecteurs';
import type { Dependances, EnvApp } from './env';
import { ErreurApi, repondreErreur, requeteInvalide } from './erreurs';
import { enregistrerAccuse, enregistrerEvenements } from './evenements';
import { apercuException, enregistrerException } from './exceptions';
import { jetonTodoist } from './planifie';
import { planningAppareil, raisonDuBlocage, semaineDeSommeil, statut, tachesEligibles } from './planning';
import { ajouterApps, fermerSession, HISTORIQUE_JOURS_MAX, historiqueDesSessions, ouvrirSession, repondreQuestion } from './sessions';
import { CHEMINS_PUBLICS, pagePublique } from './pages-publiques';
import { lireCorps } from './validation';

/** Fabrique de l'app HTTP : le moteur, l'horloge et Todoist sont injectés. */
/** Nom du jeton d'appareil de Claude Code (hook et MCP local). */
export const NOM_JETON_CLAUDE = 'claude_code';

export function creerApp(deps: Dependances) {
  const app = new Hono<EnvApp>();
  const appareil = exigerJeton(deps, 'appareil');
  // Route réservée au jeton d'interface : 404 sur l'hôte de l'API (src/acces.ts).
  const interfaceSeule = [horsHoteApi, exigerJeton(deps, 'interface')] as const;
  const interfaceOuAppareil = exigerJeton(deps, 'interface', 'appareil');
  // Pilotage par Claude Code (CDC §17, 02/12) : routes d'interface ouvertes, sur l'hôte de l'API,
  // au seul jeton d'appareil « claude_code ». Hôte web : comme avant (interface). Hôte de l'API :
  // tout autre jeton reçoit 404 (route inconnue pour lui), comme les routes d'interface.
  const jetonInterfaceOuAppareil = exigerJeton(deps, 'interface', 'appareil');
  const interfaceOuClaude: MiddlewareHandler<EnvApp> = async (c, suite) => {
    try {
      await jetonInterfaceOuAppareil(c, async () => {});
    } catch (e) {
      // Jeton d'interface sur l'hôte de l'API : la route n'existe pas pour lui (comme horsHoteApi).
      if (e instanceof ErreurApi && e.statut === 403 && c.get('hote') === 'api') {
        throw new ErreurApi(404, 'introuvable', "Point d'entrée inconnu.");
      }
      throw e;
    }
    const j = c.get('jeton');
    if (j.typeJeton === 'appareil' && j.nom !== NOM_JETON_CLAUDE) {
      if (c.get('hote') === 'api') throw new ErreurApi(404, 'introuvable', "Point d'entrée inconnu.");
      throw new ErreurApi(403, 'jeton_non_autorise', 'Route réservée à l’interface et au jeton claude_code.');
    }
    await suite();
  };

  // Avant tout le reste, fichiers statiques compris : hôte, et JWT Access sur l'hôte web.
  app.use('*', gardeAcces(deps));

  app.get('/v1/planning', appareil, async (c) => {
    const planning = await planningAppareil(deps, c.env.DB, c.get('jeton'));
    c.header('Cache-Control', 'no-store');
    return c.json(planning);
  });

  app.post('/v1/accuses', appareil, async (c) =>
    c.json(await enregistrerAccuse(deps, c.env.DB, c.get('jeton'), await lireCorps(c)), 201),
  );

  app.post('/v1/evenements', appareil, async (c) =>
    c.json(await enregistrerEvenements(deps, c.env.DB, c.get('jeton'), await lireCorps(c))),
  );

  app.get('/v1/statut', ...interfaceSeule, async (c) => c.json(await statut(deps, c.env.DB, c.get('jeton'))));

  // 13/12 : le même bouton relit aussi Hevy, Xiaomi et l'agenda, une source par requête.
  app.post('/v1/synchroniser/:source', ...interfaceSeule, async (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json(await synchroniserSource(c.env, deps, c.get('jeton'), c.req.param('source')));
  });

  // Bouton « actualiser » : synchro Todoist forcée (au plus une toutes les 15 s), cache effacé, statut frais.
  app.post('/v1/actualiser', ...interfaceSeule, async (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json(await actualiser(c.env, deps, c.get('jeton')));
  });

  // Page « Connecteurs » (src/connecteurs.ts) : hôte web ou local seulement.
  app.get('/v1/connecteurs', ...interfaceSeule, async (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json(await etatConnecteurs(c.env, c.get('jeton').utilisateur));
  });

  app.post('/v1/connecteurs/google/connecter', ...interfaceSeule, async (c) => {
    c.header('Cache-Control', 'no-store');
    const redirection = adresseRetour(c.env, c.get('hote'), c.req.url);
    return c.json(await connecterGoogle(c.env, deps, c.get('jeton').utilisateur, redirection));
  });

  // Retour de Google (navigation du navigateur, identité Access) : toujours une redirection vers la page.
  app.get('/v1/connecteurs/google/retour', ...interfaceSeule, async (c) => {
    const cible = await retourGoogle(c.env, deps, c.get('jeton').utilisateur, new URL(c.req.url).searchParams);
    c.header('Cache-Control', 'no-store');
    // L'URL de retour porte le code d'autorisation : jamais transmise en Referer.
    c.header('Referrer-Policy', 'no-referrer');
    return c.redirect(cible, 303);
  });

  app.post('/v1/connecteurs/google/deconnecter', ...interfaceSeule, async (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json(await deconnecterGoogle(c.env, deps, c.get('jeton').utilisateur));
  });

  // Pour le hook de Claude Code (CDC §17) : la part du statut utile à l'aiguillage, lisible avec un
  // jeton d'appareil (jeton « claude_code »). Même calcul et même cache que /v1/statut.
  app.get('/v1/aiguillage', interfaceOuAppareil, async (c) => c.json(aiguillage(await statut(deps, c.env.DB, c.get('jeton')))));
  app.get('/v1/taches', interfaceOuAppareil, async (c) => c.json(await tachesEligibles(deps, c.env.DB, c.get('jeton'))));

  app.get('/v1/engagements', ...interfaceSeule, async (c) =>
    c.json(await moisDesEngagements(deps, c.env.DB, c.get('jeton'), c.req.query('mois'))),
  );
  app.post('/v1/engagements/icone', ...interfaceSeule, async (c) =>
    c.json(await choisirIcone(deps, c.env.DB, c.get('jeton'), await lireCorps(c))),
  );

  app.get('/v1/blocage', interfaceOuAppareil, async (c) =>
    c.json(
      await raisonDuBlocage(deps, c.env.DB, c.get('jeton'), {
        appareil: c.req.query('appareil'),
        domaine: c.req.query('domaine'),
        bundle: c.req.query('bundle'),
      }),
    ),
  );

  app.post('/v1/sessions', interfaceOuAppareil, async (c) =>
    c.json({ session: await ouvrirSession(deps, c.env.DB, c.get('jeton'), await lireCorps(c)) }, 201),
  );

  // 13/12 : temps d'activité de Claude Code, envoyé par le collecteur du PC (transcriptions locales).
  app.post('/v1/claude-code/activite', appareil, async (c) => c.json(await enregistrerActiviteClaude(deps, c.env.DB, c.get('jeton'), await lireCorps(c))));
  app.get('/v1/claude-code/usage', interfaceOuAppareil, async (c) => c.json(await usageClaude(deps, c.env.DB, c.get('jeton'), c.req.query('debut'))));

  // 13/12 : une semaine close du sommeil et de la régularité (flèches des cartes de la page Sommeil).
  app.get('/v1/sommeil/semaine', interfaceOuAppareil, async (c) => c.json(await semaineDeSommeil(deps, c.env.DB, c.get('jeton'), c.req.query('debut'))));

  // 13/12 : les étiquettes du compte Todoist, pour choisir celle qui suit un engagement au lieu de
  // la taper de mémoire. Lu à la demande (ouverture du formulaire), jamais dans le statut.
  app.get('/v1/todoist/etiquettes', interfaceOuAppareil, async (c) => {
    const jeton = jetonTodoist(c.env, c.get('jeton').utilisateur);
    if (jeton === null) return c.json({ connecte: false, etiquettes: [] });
    const etiquettes = [...new Set(await deps.todoist(jeton).etiquettesExistantes())].sort((a, b) => a.localeCompare(b, 'fr'));
    return c.json({ connecte: true, etiquettes });
  });

  // 12/12 : groupes d'apps de l'utilisateur (ses raccourcis à l'ouverture d'une session).
  app.get('/v1/sessions/groupes', interfaceOuAppareil, async (c) => c.json(await groupesApps(c.env.DB, c.get('jeton'))));
  app.put('/v1/sessions/groupes', interfaceOuAppareil, async (c) =>
    c.json(await enregistrerGroupes(deps, c.env.DB, c.get('jeton'), await lireCorps(c))),
  );

  // 12/12 : historique par jour (page Sessions). `jours` : 1 à 60, 7 par défaut.
  app.get('/v1/sessions/historique', interfaceOuAppareil, async (c) => {
    const demande = c.req.query('jours');
    const jours = demande === undefined ? 7 : Number(demande);
    if (!Number.isInteger(jours) || jours < 1 || jours > HISTORIQUE_JOURS_MAX) {
      throw requeteInvalide(`Paramètre « jours » : entier de 1 à ${HISTORIQUE_JOURS_MAX}.`, { champ: 'jours' });
    }
    return c.json(await historiqueDesSessions(deps, c.env.DB, c.get('jeton'), jours));
  });

  app.post('/v1/sessions/:id/apps', interfaceOuAppareil, async (c) =>
    c.json({ session: await ajouterApps(deps, c.env.DB, c.get('jeton'), c.req.param('id'), await lireCorps(c)) }),
  );

  app.post('/v1/sessions/:id/reponse', interfaceOuAppareil, async (c) =>
    c.json({ session: await repondreQuestion(deps, c.env.DB, c.get('jeton'), c.req.param('id'), await lireCorps(c)) }),
  );

  app.post('/v1/sessions/:id/fermer', interfaceOuAppareil, async (c) =>
    c.json({ session: await fermerSession(deps, c.env.DB, c.get('jeton'), c.req.param('id')) }),
  );

  app.post('/v1/exceptions/prix', interfaceOuClaude, async (c) =>
    c.json(await apercuException(deps, c.env.DB, c.get('jeton'), await lireCorps(c))),
  );

  app.post('/v1/exceptions', interfaceOuClaude, async (c) =>
    c.json(await enregistrerException(deps, c.env.DB, c.get('jeton'), await lireCorps(c)), 201),
  );

  app.post('/v1/config', exigerJeton(deps, 'config'), async (c) =>
    c.json(await recevoirConfig(deps, c.env.DB, c.get('jeton'), await lireCorps(c)), 201),
  );

  app.get('/v1/config/version', exigerJeton(deps, ...TOUS), async (c) => c.json(await versionActive(c.env.DB, c.get('jeton'))));

  // Essai local seulement : hors FOCUS_ENVIRONNEMENT=local, la route n'existe pas.
  const localSeulement = async (_c: unknown, suite: () => Promise<void>) => {
    if (!deps.horloge?.estLocale()) throw new ErreurApi(404, 'introuvable', "Point d'entrée inconnu.");
    await suite();
  };
  app.post('/v1/dev/horloge', localSeulement, ...interfaceSeule, async (c) => {
    const horloge = deps.horloge!;
    const corps = await lireCorps(c);
    if (!('horloge' in corps)) throw new ErreurApi(400, 'requete_invalide', 'Champ « horloge » manquant.', { champ: 'horloge' });
    const regle = horloge.regler(corps.horloge);
    await invaliderTout(c.env.DB);
    return c.json({ environnement: 'local', ...regle });
  });

  // Pages publiques (hôte web sans JWT, voir src/acces.ts ; 404 sur l'hôte de l'API, qui ne sert que /v1/*).
  for (const chemin of CHEMINS_PUBLICS) {
    app.get(chemin, (c) => {
      c.header('Cache-Control', 'public, max-age=3600');
      c.header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
      c.header('X-Content-Type-Options', 'nosniff');
      c.header('Referrer-Policy', 'no-referrer');
      return c.html(pagePublique(chemin, c.env.CONTACT_EMAIL));
    });
  }

  app.all('/v1/*', () => {
    throw new ErreurApi(404, 'introuvable', "Point d'entrée inconnu.");
  });

  // Hors /v1, le Worker n'est appelé que si les fichiers statiques n'ont rien trouvé.
  app.notFound((c) => (c.env.ASSETS ? c.env.ASSETS.fetch(c.req.raw) : c.text('Introuvable', 404)));

  app.onError((e, c) => {
    if (e instanceof ErreurApi) return repondreErreur(c, e);
    console.error('Erreur interne :', e);
    return repondreErreur(c, new ErreurApi(500, 'erreur_interne', 'Erreur interne du serveur.'));
  });

  return app;
}
