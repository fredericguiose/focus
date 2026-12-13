// Paquet agent : logique de focus-agent (questions de session, ouverture d'une session),
// indépendante de la bibliothèque de dialogues.
package agent

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/fredericguiose/focus/clients/pc/internal/api"
	"github.com/fredericguiose/focus/clients/pc/internal/ecran"
	"github.com/fredericguiose/focus/clients/pc/internal/local"
	"github.com/fredericguiose/focus/clients/pc/internal/planning"
)

// ErrAnnule : l'utilisateur a fermé ou annulé le dialogue.
var ErrAnnule = errors.New("annulé")

// RaisonMin : longueur de la raison demandée avant d'ouvrir une session. Décision du 12/12
// (« donner une raison enfaite à la place des 10s pourquoi j'ai besoin de cette app ») : écrire
// pourquoi remplace les 10 s d'attente. L'API peut en exiger une plus longue
// (`sessions.raison_min`) : son refus est alors affiché et la saisie reprend.
const RaisonMin = 20

// Marge ajoutée à l'attente avant « continue » : l'heure de focusd peut différer de quelques
// centaines de millisecondes de celle de l'API, qui refuse un « continue » trop tôt.
const margeContinue = time.Second

type Dialogues interface {
	// Question renvoie true pour « Je continue », false pour « J'arrête ».
	Question(ctx context.Context, texte string) (bool, error)
	// Patienter affiche un compte à rebours ; ErrAnnule si l'utilisateur le ferme ou clique sur
	// le bouton `annuler` (son libellé ; vide : pas de bouton).
	Patienter(ctx context.Context, texte string, duree time.Duration, annuler string) error
	Choisir(ctx context.Context, texte string, options []string) (string, error)
	Saisir(ctx context.Context, texte, defaut string) (string, error)
	Informer(texte string)
	// Prevenir : notification de bureau, sans fenêtre à fermer.
	Prevenir(texte string)
	Erreur(texte string)
}

type Canal interface {
	Etat(ctx context.Context) (local.Etat, error)
	Taches(ctx context.Context) ([]planning.Tache, error)
	OuvrirSession(ctx context.Context, d local.DemandeOuverture) error
	Repondre(ctx context.Context, sessionID string, d local.DemandeReponse) error
	FermerSession(ctx context.Context, sessionID string) error
}

// QuestionDue : question posée, pas encore expirée, sans « continue » déjà accepté.
func QuestionDue(s local.SessionLocale, t time.Time) bool {
	q := s.Question
	return q != nil && !s.ContinueAccepte && !t.Before(q.PoseeA) && t.Before(q.ExpireA)
}

// AttenteRestante : temps avant que l'API accepte « continue » (posee_a + attente_s).
func AttenteRestante(q planning.Question, t time.Time) time.Duration {
	r := q.PoseeA.Add(time.Duration(q.AttenteS) * time.Second).Sub(t)
	return max(r, 0)
}

// LireApps découpe « chatgpt, claude_ai » en identifiants.
func LireApps(saisie string) []string {
	var apps []string
	for _, a := range strings.FieldsFunc(saisie, func(r rune) bool { return r == ',' || r == ' ' || r == ';' }) {
		if !slices.Contains(apps, a) {
			apps = append(apps, a)
		}
	}
	return apps
}

// AppsConnues : apps des sessions du planning, pour pré-remplir la saisie (l'API ne fournit
// pas encore le catalogue des apps au client PC).
func AppsConnues(e local.Etat) []string {
	var apps []string
	for _, s := range e.Sessions {
		for _, a := range s.Apps {
			if !slices.Contains(apps, a) {
				apps = append(apps, a)
			}
		}
	}
	return apps
}

func message(err error) string {
	var e *api.Erreur
	if errors.As(err, &e) && e.Message != "" {
		return e.Message
	}
	return err.Error()
}

type Agent struct {
	Canal     Canal
	Dialogues Dialogues
	Journal   *slog.Logger
	Horloge   func() time.Time
	// Ecran (12/12) : met l'écran en noir et blanc quand le mode en vigueur le demande ; nil : rien.
	Ecran ecran.Ecran
	// ecranGris : dernier état appliqué ; ecranErreur : dernière erreur journalisée.
	ecranGris   *bool
	ecranErreur string

	mu       sync.Mutex
	ouvertes map[string]context.CancelFunc // question → fermeture du dialogue
	vues     map[string]bool
	fond     sync.WaitGroup
}

func (a *Agent) maintenant() time.Time {
	if a.Horloge != nil {
		return a.Horloge()
	}
	return time.Now()
}

// Surveiller interroge focusd à intervalle court (appel local, sans coût) et pose les questions
// à l'heure dite.
func (a *Agent) Surveiller(ctx context.Context, periode time.Duration) {
	tic := time.NewTicker(periode)
	defer tic.Stop()
	for {
		a.Tour(ctx)
		select {
		case <-ctx.Done():
			a.fond.Wait()
			return
		case <-tic.C:
		}
	}
}

// Tour : un passage de surveillance.
func (a *Agent) Tour(ctx context.Context) {
	c, annuler := context.WithTimeout(ctx, 5*time.Second)
	e, err := a.Canal.Etat(c)
	annuler()
	if err != nil {
		a.Journal.Debug("focusd injoignable", "erreur", err)
		return
	}
	h := planning.Caler(e.Maintenant, a.maintenant())
	t := e.Maintenant

	a.mu.Lock()
	defer a.mu.Unlock()
	if a.ouvertes == nil {
		a.ouvertes = map[string]context.CancelFunc{}
		a.vues = map[string]bool{}
	}
	dues := map[string]bool{}
	for _, s := range e.Sessions {
		if !QuestionDue(s, t) {
			continue
		}
		q := s.Question.ID
		dues[q] = true
		if a.vues[q] {
			continue
		}
		a.vues[q] = true
		cq, fermer := context.WithDeadline(ctx, h.Local(s.Question.ExpireA))
		a.ouvertes[q] = fermer
		a.fond.Add(1)
		go func() {
			defer a.fond.Done()
			defer func() {
				fermer()
				a.mu.Lock()
				delete(a.ouvertes, q)
				a.mu.Unlock()
			}()
			a.poser(cq, s, h)
		}()
	}
	// Recherche rapide (12/12) : un minuteur par recherche en cours, jusqu'à « J'ai fini » ou la
	// fin du quota (« pour le minuteur c'est le client qui le gère »).
	for _, s := range e.Sessions {
		if s.Type != planning.TypeRecherche || s.FinAuPlusTard == nil || !t.Before(*s.FinAuPlusTard) {
			continue
		}
		cle := "recherche|" + s.ID
		dues[cle] = true
		if a.vues[cle] {
			continue
		}
		a.vues[cle] = true
		cq, fermer := context.WithDeadline(ctx, h.Local(*s.FinAuPlusTard))
		a.ouvertes[cle] = fermer
		a.fond.Add(1)
		go func() {
			defer a.fond.Done()
			defer func() {
				fermer()
				a.mu.Lock()
				delete(a.ouvertes, cle)
				a.mu.Unlock()
			}()
			a.minuter(cq, s, h)
		}()
	}
	a.prevenirDuVerrou(e, t)
	a.appliquerEcran(e)
	a.rappelerDeDormir(e, t)
	// Question réglée ailleurs (autre session, interface web) : on ferme le dialogue.
	for q, fermer := range a.ouvertes {
		if !dues[q] {
			fermer()
		}
	}
}

// minuter : le minuteur d'une recherche rapide. Fermer la fenêtre ou cliquer « J'ai fini » ferme
// la recherche (le reste du quota est gardé) ; la fin du temps la laisse se fermer côté API ;
// une recherche finie ailleurs (web) annule le contexte et la fenêtre se ferme sans rien envoyer.
func (a *Agent) minuter(ctx context.Context, s local.SessionLocale, h planning.Horloge) {
	reste := s.FinAuPlusTard.Sub(h.Maintenant(a.maintenant()))
	if reste <= 0 {
		return
	}
	err := a.Dialogues.Patienter(ctx, "Recherche rapide : temps restant", reste, "J'ai fini")
	if !errors.Is(err, ErrAnnule) || ctx.Err() != nil {
		if err != nil && ctx.Err() == nil {
			a.Journal.Error("minuteur de la recherche rapide", "erreur", err)
		}
		return
	}
	c, annuler := context.WithTimeout(context.Background(), 10*time.Second)
	defer annuler()
	if err := a.Canal.FermerSession(c, s.ID); err != nil {
		a.Dialogues.Erreur("La recherche rapide n'a pas pu être fermée : " + message(err))
		return
	}
	a.Journal.Info("recherche rapide finie", "session", s.ID)
}

// appliquerEcran : noir et blanc tant que le mode le demande (12/12). Réaffirmé à chaque passage
// pendant le mode (la loupe peut être éteinte à la main) ; rendu une fois à la sortie, et au
// premier passage d'un agent relancé. Appelé sous a.mu.
func (a *Agent) appliquerEcran(e local.Etat) {
	if a.Ecran == nil {
		return
	}
	if !e.NoirEtBlanc && a.ecranGris != nil && !*a.ecranGris {
		return
	}
	err := a.Ecran.Appliquer(e.NoirEtBlanc)
	if texte := erreurEnTexte(err); texte != a.ecranErreur {
		a.ecranErreur = texte
		if err != nil {
			a.Journal.Error("écran en noir et blanc", "voulu", e.NoirEtBlanc, "erreur", err)
		}
	}
	if err != nil {
		return
	}
	if a.ecranGris == nil || *a.ecranGris != e.NoirEtBlanc {
		a.Journal.Info("écran", "noir_et_blanc", e.NoirEtBlanc)
	}
	gris := e.NoirEtBlanc
	a.ecranGris = &gris
}

func erreurEnTexte(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}

// RappelDormir : intervalle entre deux rappels pendant le mode sans coucher (12/12).
const RappelDormir = 30 * time.Minute

// SommeilPerdu : « 1 h 48 », « 12 min ».
func SommeilPerdu(d time.Duration) string {
	minutes := int(d / time.Minute)
	if minutes < 60 {
		return fmt.Sprintf("%d min", minutes)
	}
	if minutes%60 == 0 {
		return fmt.Sprintf("%d h", minutes/60)
	}
	return fmt.Sprintf("%d h %02d", minutes/60, minutes%60)
}

// rappelerDeDormir (12/12, « il est temps d'aller dormir ») : une notification toutes les 30 min
// depuis l'entrée dans le mode, avec le sommeil perdu depuis le coucher prévu. Appelé sous a.mu.
func (a *Agent) rappelerDeDormir(e local.Etat, t time.Time) {
	sc := e.SansCoucher
	if sc == nil || t.Before(sc.Depuis) {
		return
	}
	rang := int(t.Sub(sc.Depuis) / RappelDormir)
	if rang < 1 {
		return
	}
	cle := fmt.Sprintf("dormir|%s|%d", sc.Depuis.UTC().Format(time.RFC3339), rang)
	if a.vues[cle] {
		return
	}
	a.vues[cle] = true
	texte := "Il est temps d'aller dormir."
	if perdu := t.Sub(sc.CoucherPrevu); perdu >= time.Minute {
		texte = fmt.Sprintf("Il est temps d'aller dormir : ça fait %s de sommeil que tu as perdu.", SommeilPerdu(perdu))
	}
	a.Dialogues.Prevenir(texte + " « Je vais dormir », dans Focus, met fin au mode.")
	a.Journal.Info("rappel d'aller dormir", "rang", rang)
}

// Préavis du verrou (04/11) : rien ne prévenait avant la coupure de la nuit.
var Preavis = []time.Duration{15 * time.Minute, 5 * time.Minute}

// prevenirDuVerrou : une notification à chaque préavis, une seule fois par verrou et par préavis.
// Appelé sous a.mu.
func (a *Agent) prevenirDuVerrou(e local.Etat, t time.Time) {
	if e.ProchainVerrou == nil {
		return
	}
	reste := e.ProchainVerrou.Sub(t)
	if reste <= 0 {
		return
	}
	nouveau := false
	for _, p := range Preavis {
		cle := fmt.Sprintf("verrou|%s|%s", e.ProchainVerrou.UTC().Format(time.RFC3339), p)
		if reste <= p && !a.vues[cle] {
			a.vues[cle] = true // agent lancé à −4 min : un seul préavis, pas deux
			nouveau = true
		}
	}
	if !nouveau {
		return
	}
	minutes := int((reste + 59*time.Second) / time.Minute)
	a.Dialogues.Prevenir(fmt.Sprintf("Verrouillage de la session dans %d min (%s). Enregistrez votre travail.", minutes, e.ProchainMode))
	a.Journal.Info("préavis du verrou", "dans_min", minutes, "mode", e.ProchainMode)
}

// poser : l'attente d'abord, la réponse ensuite (12/12). Avant, « Je continue » se cliquait tout
// de suite et l'attente défilait après, dans une fenêtre qui se fermait seule : elle ne retenait
// rien. « J'arrête » reste immédiat, pendant l'attente comme après.
func (a *Agent) poser(ctx context.Context, s local.SessionLocale, h planning.Horloge) {
	q := *s.Question
	texte := fmt.Sprintf("Toujours sur « %s » ?", s.Tache.Nom)
	sansReponse := func(err error) {
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			a.Dialogues.Informer(fmt.Sprintf("Pas de réponse : la session « %s » est fermée.", s.Tache.Nom))
		} else if ctx.Err() == nil {
			a.Journal.Error("dialogue de question", "erreur", err)
		}
	}
	continuer := true
	if reste := AttenteRestante(q, h.Maintenant(a.maintenant())); reste > 0 {
		err := a.Dialogues.Patienter(ctx, texte+" Réponse possible dans", reste+margeContinue, "J'arrête")
		switch {
		case errors.Is(err, ErrAnnule):
			continuer = false
		case err != nil:
			sansReponse(err)
			return
		}
	}
	if continuer {
		var err error
		if continuer, err = a.Dialogues.Question(ctx, texte); err != nil {
			sansReponse(err)
			return
		}
	}
	reponse := "arrete"
	if continuer {
		reponse = "continue"
	}
	if err := a.Canal.Repondre(ctx, s.ID, local.DemandeReponse{QuestionID: q.ID, Reponse: reponse}); err != nil {
		a.Dialogues.Erreur("Réponse non prise en compte : " + message(err))
		return
	}
	a.Journal.Info("réponse envoyée", "session", s.ID, "reponse", reponse)
}

// Ouvrir : choix de la tâche, apps, attente, puis demande d'ouverture. Les refus de l'API
// (sessions interdites, plafond atteint…) sont affichés tels quels.
func (a *Agent) Ouvrir(ctx context.Context, apps []string) error {
	taches, err := a.Canal.Taches(ctx)
	if err != nil {
		a.Dialogues.Erreur("Tâches indisponibles : " + message(err))
		return err
	}
	if len(taches) == 0 {
		a.Dialogues.Informer("Aucune tâche éligible à une session.")
		return nil
	}
	options := make([]string, len(taches))
	parOption := map[string]planning.Tache{}
	for i, t := range taches {
		o := t.Nom
		if _, doublon := parOption[o]; doublon || o == "" {
			o = fmt.Sprintf("%s (%s)", t.Nom, t.ID)
		}
		options[i] = o
		parOption[o] = t
	}
	choix, err := a.Dialogues.Choisir(ctx, "Sur quelle tâche ?", options)
	if errors.Is(err, ErrAnnule) {
		return nil
	}
	if err != nil {
		return err
	}
	tache, ok := parOption[choix]
	if !ok {
		return fmt.Errorf("choix inconnu : %q", choix)
	}
	if len(apps) == 0 {
		var connues []string
		if e, err := a.Canal.Etat(ctx); err == nil {
			connues = AppsConnues(e)
		}
		saisie, err := a.Dialogues.Saisir(ctx, "Apps à débloquer (identifiants séparés par des virgules) :", strings.Join(connues, ", "))
		if errors.Is(err, ErrAnnule) {
			return nil
		}
		if err != nil {
			return err
		}
		if apps = LireApps(saisie); len(apps) == 0 {
			a.Dialogues.Erreur("Aucune app indiquée.")
			return nil
		}
	}
	raison := ""
	for {
		var err error
		if raison, err = a.demanderRaison(ctx, tache.Nom, raison); err != nil {
			if errors.Is(err, ErrAnnule) {
				return nil
			}
			return err
		}
		err = a.Canal.OuvrirSession(ctx, local.DemandeOuverture{TacheID: tache.ID, Apps: apps, Raison: raison})
		if err == nil {
			break
		}
		a.Dialogues.Erreur("Session refusée : " + message(err))
		// Raison jugée trop courte par l'API : on la reprend, le texte déjà écrit reste.
		var e *api.Erreur
		if !errors.As(err, &e) || e.Code != "raison_requise" {
			return err
		}
	}
	a.Dialogues.Informer(fmt.Sprintf("Session ouverte : « %s ».", tache.Nom))
	return nil
}

// demanderRaison fait écrire pourquoi la session est nécessaire, jusqu'à RaisonMin caractères au
// moins. `deja` : le texte d'un essai précédent, reproposé. ErrAnnule si la fenêtre est fermée.
func (a *Agent) demanderRaison(ctx context.Context, tache, deja string) (string, error) {
	for {
		saisie, err := a.Dialogues.Saisir(ctx, fmt.Sprintf("Session « %s » : pourquoi en avoir besoin ? (%d caractères au moins)", tache, RaisonMin), deja)
		if err != nil {
			return "", err
		}
		deja = strings.TrimSpace(saisie)
		if n := utf8.RuneCountInString(deja); n < RaisonMin {
			a.Dialogues.Erreur(fmt.Sprintf("Raison trop courte : %d caractères sur %d.", n, RaisonMin))
			continue
		}
		return deja, nil
	}
}
