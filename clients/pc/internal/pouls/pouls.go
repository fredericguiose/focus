// Paquet pouls : focusd note sur disque qu'il tourne. À son démarrage suivant, l'écart entre la
// dernière trace et maintenant dit combien de temps il a été arrêté, et pourquoi (12/12 : les
// arrêts de focusd sont journalisés et envoyés au serveur).
package pouls

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"sync"
	"time"
)

const (
	// CauseSysteme : le PC s'éteignait ou redémarrait. Rien d'anormal.
	CauseSysteme = "systeme"
	// CauseService : focusd a été arrêté alors que le PC continuait (systemctl stop…).
	CauseService = "service"
	// CauseInconnue : aucune trace d'arrêt propre (tué, plantage, coupure de courant).
	CauseInconnue = "inconnue"
)

// Seuil : en dessous, ce n'est pas un arrêt à signaler (mise à jour, relance par systemd en 2 s).
const Seuil = 2 * time.Minute

// Intervalle entre deux traces écrites pendant que focusd tourne.
const Intervalle = 30 * time.Second

type Arret struct {
	Le    time.Time `json:"le"`
	Cause string    `json:"cause"`
}

// Etat : le contenu du fichier. Vu : dernière trace de vie. Arret : posé par un arrêt propre.
type Etat struct {
	Vu    time.Time `json:"vu"`
	Arret *Arret    `json:"arret,omitempty"`
}

// Periode : un arrêt à signaler, du dernier instant connu en vie au redémarrage.
type Periode struct {
	Debut time.Time
	Fin   time.Time
	Cause string
}

// ArretASignaler : la période pendant laquelle focusd ne tournait pas, connue à son redémarrage
// (`demarrage`), ou nil (premier démarrage, ou arrêt plus court que Seuil). Un arrêt propre
// donne son heure et sa cause ; sans lui, l'arrêt part de la dernière trace de vie et sa cause
// est inconnue.
func (e Etat) ArretASignaler(demarrage time.Time) *Periode {
	if e.Vu.IsZero() {
		return nil
	}
	debut, cause := e.Vu, CauseInconnue
	if e.Arret != nil && !e.Arret.Le.Before(e.Vu) {
		debut, cause = e.Arret.Le, e.Arret.Cause
	}
	if demarrage.Sub(debut) < Seuil {
		return nil
	}
	return &Periode{Debut: debut.UTC(), Fin: demarrage.UTC(), Cause: cause}
}

// Trace : le fichier de trace de vie d'un focusd en marche.
type Trace struct {
	chemin string
	mu     sync.Mutex
	// arretee : l'arrêt est noté ; plus aucune trace de vie ne doit l'effacer.
	arretee bool
}

func Ouvrir(chemin string) *Trace {
	return &Trace{chemin: chemin}
}

// Lire rend l'état gardé par le démarrage précédent ; un fichier absent ou illisible vaut
// « jamais vu ». À appeler avant Battre, qui le remplace.
func (t *Trace) Lire() Etat {
	var e Etat
	contenu, err := os.ReadFile(t.chemin)
	if err != nil || json.Unmarshal(contenu, &e) != nil {
		return Etat{}
	}
	return e
}

// ecrire remplace le fichier d'un seul coup (fichier temporaire puis renommage).
func (t *Trace) ecrire(e Etat) error {
	contenu, err := json.Marshal(e)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(t.chemin), 0o700); err != nil {
		return err
	}
	tmp := t.chemin + ".tmp"
	if err := os.WriteFile(tmp, contenu, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, t.chemin)
}

func (t *Trace) battre(maintenant time.Time) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.arretee {
		return nil
	}
	return t.ecrire(Etat{Vu: maintenant.UTC()})
}

// Battre écrit une trace de vie tout de suite puis à chaque Intervalle, jusqu'à l'annulation du
// contexte. La première efface la marque d'arrêt précédente : focusd tourne de nouveau.
func (t *Trace) Battre(ctx context.Context, horloge func() time.Time, signaler func(error)) {
	ecrire := func() {
		if err := t.battre(horloge()); err != nil && signaler != nil {
			signaler(err)
		}
	}
	ecrire()
	tic := time.NewTicker(Intervalle)
	defer tic.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tic.C:
			ecrire()
		}
	}
}

// MarquerArret note un arrêt propre, à l'ordre d'arrêt du service. Les traces de vie cessent :
// une trace écrite juste après effacerait la marque, et l'arrêt paraîtrait sans cause.
func (t *Trace) MarquerArret(maintenant time.Time, cause string) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.arretee = true
	le := maintenant.UTC()
	return t.ecrire(Etat{Vu: le, Arret: &Arret{Le: le, Cause: cause}})
}
