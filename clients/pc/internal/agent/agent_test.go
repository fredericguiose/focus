package agent

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/fredericguiose/focus/clients/pc/internal/api"
	"github.com/fredericguiose/focus/clients/pc/internal/local"
	"github.com/fredericguiose/focus/clients/pc/internal/planning"
)

// Les échéances des dialogues sont des contextes sur l'horloge réelle : t0 doit en partir.
var t0 = time.Now().UTC().Truncate(time.Second)

func session(continueAccepte bool) local.SessionLocale {
	return local.SessionLocale{
		Session: planning.Session{
			ID: "s_01", Tache: planning.Tache{ID: "123", Nom: "DM de maths"}, Apps: []string{"chatgpt"},
			Question: &planning.Question{ID: "q_07", PoseeA: t0.Add(-time.Second), AttenteS: 3, ExpireA: t0.Add(62 * time.Second)},
		},
		ContinueAccepte: continueAccepte,
	}
}

type canalFactice struct {
	mu         sync.Mutex
	etat       local.Etat
	reponses   []local.DemandeReponse
	ouvertures []local.DemandeOuverture
	fermees    []string
	refus      error
	// Refus de la première ouverture seulement (elle est quand même notée dans `ouvertures`).
	refusUneFois error
}

func (c *canalFactice) Etat(context.Context) (local.Etat, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.etat, nil
}
func (c *canalFactice) Taches(context.Context) ([]planning.Tache, error) {
	return []planning.Tache{{ID: "123", Nom: "DM de maths"}, {ID: "124", Nom: "Exposé"}}, nil
}
func (c *canalFactice) OuvrirSession(_ context.Context, d local.DemandeOuverture) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.refus != nil {
		return c.refus
	}
	c.ouvertures = append(c.ouvertures, d)
	if e := c.refusUneFois; e != nil {
		c.refusUneFois = nil
		return e
	}
	return nil
}
func (c *canalFactice) Repondre(_ context.Context, _ string, d local.DemandeReponse) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.reponses = append(c.reponses, d)
	return nil
}

func (c *canalFactice) FermerSession(_ context.Context, id string) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.fermees = append(c.fermees, id)
	return nil
}

type dialoguesFactices struct {
	mu        sync.Mutex
	continuer bool
	bloquer   bool // Question attend l'annulation du contexte
	questions int
	// « J'arrête » cliqué pendant le compte à rebours qui précède la question
	arreterPendantLAttente bool
	attentes               []time.Duration
	erreurs                []string
	preavis                []string
	infos                  []string
	saisie                 string
	// Réponses successives à « pourquoi en avoir besoin ? » ; épuisées : la dernière est redonnée.
	raisons          []string
	raisonsDemandees int
}

func (d *dialoguesFactices) Question(ctx context.Context, _ string) (bool, error) {
	d.mu.Lock()
	d.questions++
	d.mu.Unlock()
	if d.bloquer {
		<-ctx.Done()
		return false, ctx.Err()
	}
	return d.continuer, nil
}
func (d *dialoguesFactices) Patienter(_ context.Context, _ string, duree time.Duration, _ string) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.attentes = append(d.attentes, duree)
	if d.arreterPendantLAttente {
		return ErrAnnule
	}
	return nil
}
func (d *dialoguesFactices) Choisir(_ context.Context, _ string, options []string) (string, error) {
	return options[0], nil
}
func (d *dialoguesFactices) Saisir(_ context.Context, texte, defaut string) (string, error) {
	if strings.Contains(texte, "pourquoi en avoir besoin") {
		d.mu.Lock()
		defer d.mu.Unlock()
		i := min(d.raisonsDemandees, len(d.raisons)-1)
		d.raisonsDemandees++
		if i < 0 {
			return "Relire la correction du DM avec ChatGPT.", nil
		}
		return d.raisons[i], nil
	}
	if d.saisie == "" {
		return defaut, nil
	}
	return d.saisie, nil
}
func (d *dialoguesFactices) Informer(t string) {
	d.mu.Lock()
	d.infos = append(d.infos, t)
	d.mu.Unlock()
}
func (d *dialoguesFactices) Prevenir(t string) {
	d.mu.Lock()
	d.preavis = append(d.preavis, t)
	d.mu.Unlock()
}
func (d *dialoguesFactices) Erreur(t string) {
	d.mu.Lock()
	d.erreurs = append(d.erreurs, t)
	d.mu.Unlock()
}

func nouvelAgent(c *canalFactice, d *dialoguesFactices) *Agent {
	return &Agent{Canal: c, Dialogues: d, Journal: slog.New(slog.NewTextHandler(io.Discard, nil)), Horloge: func() time.Time { return t0 }}
}

func TestQuestionDue(t *testing.T) {
	s := session(false)
	if !QuestionDue(s, t0) {
		t.Error("question posée : due")
	}
	if QuestionDue(s, t0.Add(-2*time.Second)) || QuestionDue(s, s.Question.ExpireA) || QuestionDue(session(true), t0) {
		t.Error("avant posee_a, à expire_a ou après continue : pas due")
	}
	if got := AttenteRestante(*s.Question, t0); got != 2*time.Second {
		t.Errorf("attente restante %v", got)
	}
	if AttenteRestante(*s.Question, t0.Add(time.Minute)) != 0 {
		t.Error("attente passée : 0")
	}
}

func TestContinueAttendAvantDEnvoyer(t *testing.T) {
	c := &canalFactice{etat: local.Etat{Maintenant: t0, Sessions: []local.SessionLocale{session(false)}}}
	d := &dialoguesFactices{continuer: true}
	a := nouvelAgent(c, d)
	a.Tour(context.Background())
	a.Tour(context.Background()) // même question : pas de second dialogue
	a.fond.Wait()
	if len(c.reponses) != 1 || c.reponses[0] != (local.DemandeReponse{QuestionID: "q_07", Reponse: "continue"}) {
		t.Fatalf("réponses %+v", c.reponses)
	}
	if len(d.attentes) != 1 || d.attentes[0] != 2*time.Second+margeContinue {
		t.Errorf("attente avant continue %v", d.attentes)
	}
}

func TestArret(t *testing.T) {
	c := &canalFactice{etat: local.Etat{Maintenant: t0, Sessions: []local.SessionLocale{session(false)}}}
	d := &dialoguesFactices{continuer: false}
	a := nouvelAgent(c, d)
	a.Tour(context.Background())
	a.fond.Wait()
	// L'attente passe avant la question (12/12) : elle a donc eu lieu, puis « J'arrête ».
	if len(c.reponses) != 1 || c.reponses[0].Reponse != "arrete" || len(d.attentes) != 1 || d.questions != 1 {
		t.Fatalf("réponses %+v, attentes %v, questions %d", c.reponses, d.attentes, d.questions)
	}
}

// « J'arrête » reste immédiat : cliqué pendant l'attente, il répond sans poser la question.
func TestArretPendantLAttente(t *testing.T) {
	c := &canalFactice{etat: local.Etat{Maintenant: t0, Sessions: []local.SessionLocale{session(false)}}}
	d := &dialoguesFactices{continuer: true, arreterPendantLAttente: true}
	a := nouvelAgent(c, d)
	a.Tour(context.Background())
	a.fond.Wait()
	if len(c.reponses) != 1 || c.reponses[0].Reponse != "arrete" || d.questions != 0 {
		t.Fatalf("réponses %+v, questions %d", c.reponses, d.questions)
	}
}

func TestQuestionRegleeAilleurs(t *testing.T) {
	c := &canalFactice{etat: local.Etat{Maintenant: t0, Sessions: []local.SessionLocale{session(false)}}}
	d := &dialoguesFactices{bloquer: true}
	a := nouvelAgent(c, d)
	a.Tour(context.Background())
	c.mu.Lock()
	c.etat.Sessions = []local.SessionLocale{session(true)} // « continue » accepté depuis une autre session
	c.mu.Unlock()
	a.Tour(context.Background())
	a.fond.Wait()
	if len(c.reponses) != 0 || len(d.infos) != 0 {
		t.Errorf("dialogue fermé sans rien envoyer attendu : réponses %+v, infos %v", c.reponses, d.infos)
	}
}

func TestOuvrir(t *testing.T) {
	c := &canalFactice{etat: local.Etat{Maintenant: t0, Sessions: []local.SessionLocale{session(false)}}}
	d := &dialoguesFactices{saisie: "chatgpt, claude_ai chatgpt"}
	a := nouvelAgent(c, d)
	if err := a.Ouvrir(context.Background(), nil); err != nil {
		t.Fatal(err)
	}
	if len(c.ouvertures) != 1 || c.ouvertures[0].TacheID != "123" || !slices.Equal(c.ouvertures[0].Apps, []string{"chatgpt", "claude_ai"}) {
		t.Fatalf("ouvertures %+v", c.ouvertures)
	}
	// 12/12 : une raison à la place des 10 s d'attente ; plus de compte à rebours à l'ouverture.
	if len(d.attentes) != 0 || d.raisonsDemandees != 1 || c.ouvertures[0].Raison != "Relire la correction du DM avec ChatGPT." {
		t.Errorf("attentes %v, raisons demandées %d, raison envoyée %q", d.attentes, d.raisonsDemandees, c.ouvertures[0].Raison)
	}
	// Apps pré-remplies depuis les sessions connues.
	d2 := &dialoguesFactices{}
	c.ouvertures = nil
	if err := nouvelAgent(c, d2).Ouvrir(context.Background(), nil); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(c.ouvertures[0].Apps, []string{"chatgpt"}) {
		t.Errorf("apps pré-remplies %v", c.ouvertures[0].Apps)
	}
}

func TestOuvrirRaisonTropCourte(t *testing.T) {
	c := &canalFactice{etat: local.Etat{Maintenant: t0}}
	// Trop courte (espaces de bord non comptés), puis suffisante : la fenêtre redemande.
	d := &dialoguesFactices{raisons: []string{"  bof  ", "Chercher la formule des suites."}}
	if err := nouvelAgent(c, d).Ouvrir(context.Background(), []string{"chatgpt"}); err != nil {
		t.Fatal(err)
	}
	if d.raisonsDemandees != 2 || len(d.erreurs) != 1 || d.erreurs[0] != "Raison trop courte : 3 caractères sur 20." {
		t.Errorf("raisons demandées %d, erreurs %v", d.raisonsDemandees, d.erreurs)
	}
	if len(c.ouvertures) != 1 || c.ouvertures[0].Raison != "Chercher la formule des suites." {
		t.Errorf("ouvertures %+v", c.ouvertures)
	}
}

func TestOuvrirRaisonRefuseeParLApi(t *testing.T) {
	// L'API exige plus long que l'agent : son refus est affiché et la saisie reprend.
	c := &canalFactice{etat: local.Etat{Maintenant: t0}, refusUneFois: &api.Erreur{Statut: 400, Code: "raison_requise", Message: "Ouvrir une session demande une raison d'au moins 40 caractères (31 fournis)."}}
	d := &dialoguesFactices{raisons: []string{"Chercher la formule des suites.", "Chercher la formule des suites arithmétiques du chapitre 3."}}
	if err := nouvelAgent(c, d).Ouvrir(context.Background(), []string{"chatgpt"}); err != nil {
		t.Fatal(err)
	}
	if d.raisonsDemandees != 2 || len(c.ouvertures) != 2 || c.ouvertures[1].Raison != "Chercher la formule des suites arithmétiques du chapitre 3." {
		t.Errorf("raisons demandées %d, ouvertures %+v", d.raisonsDemandees, c.ouvertures)
	}
}

func TestOuvrirRefuse(t *testing.T) {
	c := &canalFactice{refus: &api.Erreur{Statut: 409, Code: "sessions_interdites", Message: "Sessions interdites en NIGHT_LOCK."}}
	d := &dialoguesFactices{}
	if err := nouvelAgent(c, d).Ouvrir(context.Background(), []string{"chatgpt"}); err == nil {
		t.Fatal("refus attendu")
	}
	if len(d.erreurs) != 1 || d.erreurs[0] != "Session refusée : Sessions interdites en NIGHT_LOCK." {
		t.Errorf("message affiché %v", d.erreurs)
	}
}

func TestPreavisDuVerrou(t *testing.T) {
	verrou := t0.Add(14 * time.Minute)
	c := &canalFactice{etat: local.Etat{Maintenant: t0, ProchainVerrou: &verrou, ProchainMode: "NIGHT_LOCK"}}
	d := &dialoguesFactices{}
	a := nouvelAgent(c, d)
	a.Tour(context.Background())
	a.Tour(context.Background()) // même fenêtre : pas de second préavis
	c.mu.Lock()
	c.etat.Maintenant = verrou.Add(-4 * time.Minute)
	c.mu.Unlock()
	a.Tour(context.Background())
	c.mu.Lock()
	c.etat.Maintenant = verrou.Add(-3 * time.Minute)
	c.mu.Unlock()
	a.Tour(context.Background())
	if len(d.preavis) != 2 || !strings.Contains(d.preavis[0], "14 min") || !strings.Contains(d.preavis[1], "4 min") {
		t.Fatalf("préavis attendus à −14 puis −4 min : %v", d.preavis)
	}
}

func TestPreavisAgentLanceTard(t *testing.T) {
	verrou := t0.Add(3 * time.Minute)
	c := &canalFactice{etat: local.Etat{Maintenant: t0, ProchainVerrou: &verrou, ProchainMode: "NIGHT_LOCK"}}
	d := &dialoguesFactices{}
	a := nouvelAgent(c, d)
	a.Tour(context.Background())
	a.Tour(context.Background())
	if len(d.preavis) != 1 {
		t.Fatalf("un seul préavis attendu : %v", d.preavis)
	}
}

// ecranFactice note chaque appel : true = noir et blanc, false = couleurs.
type ecranFactice struct {
	appels []bool
	err    error
}

func (e *ecranFactice) Appliquer(gris bool) error {
	e.appels = append(e.appels, gris)
	return e.err
}

func TestEcranNoirEtBlancTantQueLeModeDure(t *testing.T) {
	// 12/12 : le mode sans coucher demande l'écran en noir et blanc ; à sa sortie, les couleurs
	// reviennent une fois.
	c := &canalFactice{etat: local.Etat{Maintenant: t0}}
	a := nouvelAgent(c, &dialoguesFactices{})
	e := &ecranFactice{}
	a.Ecran = e
	changer := func(gris bool) {
		c.mu.Lock()
		c.etat.NoirEtBlanc = gris
		c.mu.Unlock()
	}
	a.Tour(context.Background()) // agent lancé hors du mode : un passage pour rendre un écran laissé gris
	a.Tour(context.Background()) // puis plus rien
	changer(true)
	a.Tour(context.Background())
	a.Tour(context.Background()) // réaffirmé à chaque passage pendant le mode
	changer(false)
	a.Tour(context.Background())
	a.Tour(context.Background())
	if got := e.appels; !slices.Equal(got, []bool{false, true, true, false}) {
		t.Fatalf("appels à l'écran : %v", got)
	}
}

func TestEcranEnErreurReessaie(t *testing.T) {
	c := &canalFactice{etat: local.Etat{Maintenant: t0}}
	a := nouvelAgent(c, &dialoguesFactices{})
	e := &ecranFactice{err: errors.New("gsettings absent")}
	a.Ecran = e
	a.Tour(context.Background())
	a.Tour(context.Background()) // l'échec n'est pas retenu comme un état appliqué : nouvel essai
	if len(e.appels) != 2 {
		t.Fatalf("appels après deux échecs : %v", e.appels)
	}
}

func TestRappelDAllerDormir(t *testing.T) {
	// Coucher prévu à t0, levé 10 min plus tard. Un rappel toutes les 30 min depuis l'entrée dans
	// le mode, avec le sommeil perdu depuis le coucher prévu ; rien avant, rien deux fois.
	depuis := t0.Add(10 * time.Minute)
	c := &canalFactice{etat: local.Etat{Maintenant: depuis.Add(5 * time.Minute), SansCoucher: &planning.SansCoucher{Depuis: depuis, CoucherPrevu: t0, Jusqua: t0.Add(8 * time.Hour)}}}
	d := &dialoguesFactices{}
	a := nouvelAgent(c, d)
	a.Tour(context.Background())
	if len(d.preavis) != 0 {
		t.Fatalf("rappel trop tôt : %v", d.preavis)
	}
	for _, minutes := range []int{30, 31, 61} {
		c.mu.Lock()
		c.etat.Maintenant = depuis.Add(time.Duration(minutes) * time.Minute)
		c.mu.Unlock()
		a.Tour(context.Background())
	}
	if len(d.preavis) != 2 {
		t.Fatalf("deux rappels attendus (à 30 et 60 min) : %v", d.preavis)
	}
	if !strings.Contains(d.preavis[0], "ça fait 40 min de sommeil que tu as perdu") || !strings.Contains(d.preavis[1], "1 h 11") {
		t.Errorf("textes : %v", d.preavis)
	}
	// Sorti du mode : plus de rappel.
	c.mu.Lock()
	c.etat.SansCoucher = nil
	c.etat.Maintenant = depuis.Add(95 * time.Minute)
	c.mu.Unlock()
	a.Tour(context.Background())
	if len(d.preavis) != 2 {
		t.Errorf("rappel après la sortie du mode : %v", d.preavis)
	}
}

func TestSommeilPerdu(t *testing.T) {
	for d, attendu := range map[time.Duration]string{12 * time.Minute: "12 min", time.Hour: "1 h", 108 * time.Minute: "1 h 48", 5*time.Hour + 5*time.Minute: "5 h 05"} {
		if got := SommeilPerdu(d); got != attendu {
			t.Errorf("SommeilPerdu(%v) = %q, attendu %q", d, got, attendu)
		}
	}
}

func rechercheEnCours(reste time.Duration) local.SessionLocale {
	fin := t0.Add(reste)
	return local.SessionLocale{Session: planning.Session{ID: "s_r1", Type: planning.TypeRecherche, Apps: []string{"youtube"}, FinAuPlusTard: &fin}}
}

func TestMinuteurDeLaRechercheRapide(t *testing.T) {
	// 12/12 : une recherche rapide en cours fait apparaître un minuteur, une seule fois, pour le
	// temps qui reste ; « J'ai fini » la ferme par focusd.
	c := &canalFactice{etat: local.Etat{Maintenant: t0, SessionsPermises: true, Sessions: []local.SessionLocale{rechercheEnCours(12 * time.Minute)}}}
	d := &dialoguesFactices{arreterPendantLAttente: true} // « J'ai fini »
	a := nouvelAgent(c, d)
	a.Tour(context.Background())
	a.fond.Wait()
	a.Tour(context.Background()) // la recherche est encore au planning : pas de second minuteur
	a.fond.Wait()
	d.mu.Lock()
	attentes := slices.Clone(d.attentes)
	d.mu.Unlock()
	if len(attentes) != 1 || attentes[0] != 12*time.Minute {
		t.Fatalf("minuteur attendu une fois pour 12 min : %v", attentes)
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if !slices.Equal(c.fermees, []string{"s_r1"}) {
		t.Fatalf("« J'ai fini » devait fermer la recherche : %v", c.fermees)
	}
	if len(c.reponses) != 0 {
		t.Errorf("aucune question pour une recherche rapide : %v", c.reponses)
	}
}

func TestMinuteurAuBoutDuTemps(t *testing.T) {
	// Le temps s'écoule jusqu'au bout : rien à envoyer, l'API ferme la recherche d'elle-même.
	c := &canalFactice{etat: local.Etat{Maintenant: t0, SessionsPermises: true, Sessions: []local.SessionLocale{rechercheEnCours(3 * time.Minute)}}}
	d := &dialoguesFactices{}
	a := nouvelAgent(c, d)
	a.Tour(context.Background())
	a.fond.Wait()
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.fermees) != 0 {
		t.Fatalf("rien ne devait être fermé par l'agent : %v", c.fermees)
	}
}
