package ecran

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

// Gsettings : la commande `gsettings` de la session.
type Gsettings struct{}

func (Gsettings) lancer(args ...string) (string, error) {
	ctx, annuler := context.WithTimeout(context.Background(), 5*time.Second)
	defer annuler()
	sortie, err := exec.CommandContext(ctx, "gsettings", args...).CombinedOutput()
	if err != nil {
		return "", fmt.Errorf("gsettings %s : %w (%s)", strings.Join(args, " "), err, strings.TrimSpace(string(sortie)))
	}
	return strings.TrimSpace(string(sortie)), nil
}

func (g Gsettings) Lire(schema, cle string) (string, error) { return g.lancer("get", schema, cle) }

func (g Gsettings) Ecrire(schema, cle, valeur string) error {
	_, err := g.lancer("set", schema, cle, valeur)
	return err
}

// Session : l'écran de la session en cours. GNOME : la loupe ; ailleurs : rien (journalisé par
// l'appelant). L'état est gardé dans le dossier d'état de l'utilisateur.
func Session() (Ecran, bool) {
	if !strings.Contains(strings.ToUpper(os.Getenv("XDG_CURRENT_DESKTOP")), "GNOME") {
		return Aucun{}, false
	}
	if _, err := exec.LookPath("gsettings"); err != nil {
		return Aucun{}, false
	}
	etat := os.Getenv("XDG_STATE_HOME")
	if etat == "" {
		if maison, err := os.UserHomeDir(); err == nil {
			etat = filepath.Join(maison, ".local", "state")
		}
	}
	return &Gnome{Reglages: Gsettings{}, Etat: filepath.Join(etat, "focus", "ecran.json")}, true
}
