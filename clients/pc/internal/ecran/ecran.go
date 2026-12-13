// Paquet ecran : écran en noir et blanc tant qu'un mode le demande (12/12, effet `noir_et_blanc`
// du mode « sous le plancher »). C'est l'agent qui l'applique, dans la session de l'utilisateur :
// focusd, service du système, n'a pas la main sur l'affichage.
//
// GNOME (Wayland compris) : la loupe d'accessibilité de GNOME Shell sait désaturer l'écran
// (`color-saturation`). Avec un facteur de grossissement de 1, rien n'est grossi : l'écran passe
// seulement en niveaux de gris. Vérifié dans le code de GNOME Shell 50 (js/ui/magnifier.js :
// `MagShaderEffects.setColorSaturation`). Aucune extension, aucun droit root.
package ecran

import (
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// Ecran met l'écran en noir et blanc (true) ou lui rend ses couleurs (false).
type Ecran interface {
	Appliquer(gris bool) error
}

// Aucun : rien à faire (système sans réglage connu, ou essais).
type Aucun struct{}

func (Aucun) Appliquer(bool) error { return nil }

const (
	schemaLoupe  = "org.gnome.desktop.a11y.magnifier"
	schemaActive = "org.gnome.desktop.a11y.applications"
	cleFacteur   = "mag-factor"
	cleCouleur   = "color-saturation"
	cleActive    = "screen-magnifier-enabled"
)

// Reglages lit et écrit un réglage du bureau (gsettings).
type Reglages interface {
	Lire(schema, cle string) (string, error)
	Ecrire(schema, cle, valeur string) error
}

// sauvegarde : les réglages de la loupe tels qu'ils étaient avant le noir et blanc.
type sauvegarde struct {
	Facteur string `json:"mag_factor"`
	Couleur string `json:"color_saturation"`
	Active  string `json:"screen_magnifier_enabled"`
}

// Gnome applique le noir et blanc par la loupe de GNOME. Les réglages d'avant sont gardés dans
// `Etat` (un fichier) : s'il existe, l'écran est en noir et blanc par notre fait, même après un
// redémarrage de l'agent, et il faudra les rendre.
type Gnome struct {
	Reglages Reglages
	Etat     string
}

func (g *Gnome) enCours() (*sauvegarde, error) {
	contenu, err := os.ReadFile(g.Etat)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var s sauvegarde
	if err := json.Unmarshal(contenu, &s); err != nil {
		// Fichier abîmé : on rendra les valeurs d'origine de GNOME.
		return &sauvegarde{Facteur: "2.0", Couleur: "1.0", Active: "false"}, nil
	}
	return &s, nil
}

func (g *Gnome) Appliquer(gris bool) error {
	avant, err := g.enCours()
	if err != nil {
		return err
	}
	if !gris {
		if avant == nil {
			return nil
		}
		// L'ordre compte : éteindre la loupe d'abord, sinon l'écran grossirait un instant.
		for _, r := range [][3]string{{schemaActive, cleActive, avant.Active}, {schemaLoupe, cleCouleur, avant.Couleur}, {schemaLoupe, cleFacteur, avant.Facteur}} {
			if err := g.Reglages.Ecrire(r[0], r[1], r[2]); err != nil {
				return err
			}
		}
		return os.Remove(g.Etat)
	}
	if avant == nil {
		s := sauvegarde{}
		for _, r := range []struct {
			schema, cle string
			vers        *string
		}{{schemaLoupe, cleFacteur, &s.Facteur}, {schemaLoupe, cleCouleur, &s.Couleur}, {schemaActive, cleActive, &s.Active}} {
			v, err := g.Reglages.Lire(r.schema, r.cle)
			if err != nil {
				return err
			}
			*r.vers = v
		}
		contenu, _ := json.Marshal(s)
		if err := os.MkdirAll(filepath.Dir(g.Etat), 0o700); err != nil {
			return err
		}
		if err := os.WriteFile(g.Etat, contenu, 0o600); err != nil {
			return err
		}
	}
	// Réaffirmé à chaque passage : un raccourci clavier ou les réglages peuvent éteindre la loupe.
	// Le facteur et la couleur d'abord, la loupe ensuite : elle s'allume déjà réglée.
	for _, r := range [][3]string{{schemaLoupe, cleFacteur, "1.0"}, {schemaLoupe, cleCouleur, "0.0"}, {schemaActive, cleActive, "true"}} {
		actuel, err := g.Reglages.Lire(r[0], r[1])
		if err != nil {
			return err
		}
		if memeValeur(actuel, r[2]) {
			continue
		}
		if err := g.Reglages.Ecrire(r[0], r[1], r[2]); err != nil {
			return err
		}
	}
	return nil
}

// memeValeur : gsettings écrit « 1.0 » ou « 1 », « true » ou « false ».
func memeValeur(a, b string) bool {
	nette := func(s string) string {
		s = strings.TrimSpace(s)
		if strings.Contains(s, ".") {
			s = strings.TrimRight(strings.TrimRight(s, "0"), ".")
		}
		return s
	}
	return nette(a) == nette(b)
}
