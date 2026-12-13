package ecran

import (
	"os"
	"path/filepath"
	"testing"
)

// bureau : des réglages en mémoire, et le compte des écritures.
type bureau struct {
	valeurs   map[string]string
	ecritures []string
}

func (b *bureau) Lire(schema, cle string) (string, error) { return b.valeurs[cle], nil }
func (b *bureau) Ecrire(schema, cle, valeur string) error {
	b.valeurs[cle] = valeur
	b.ecritures = append(b.ecritures, cle+"="+valeur)
	return nil
}

func nouveau(t *testing.T) (*Gnome, *bureau) {
	t.Helper()
	b := &bureau{valeurs: map[string]string{cleFacteur: "2.0", cleCouleur: "1.0", cleActive: "false"}}
	return &Gnome{Reglages: b, Etat: filepath.Join(t.TempDir(), "focus", "ecran.json")}, b
}

func TestNoirEtBlancPuisCouleurs(t *testing.T) {
	g, b := nouveau(t)
	// Rien à rendre tant que rien n'a été pris.
	if err := g.Appliquer(false); err != nil || len(b.ecritures) != 0 {
		t.Fatalf("couleurs sans noir et blanc : %v %v", err, b.ecritures)
	}
	if err := g.Appliquer(true); err != nil {
		t.Fatal(err)
	}
	// La loupe s'allume en dernier, déjà réglée : jamais d'écran grossi.
	if got := b.ecritures; len(got) != 3 || got[0] != "mag-factor=1.0" || got[1] != "color-saturation=0.0" || got[2] != "screen-magnifier-enabled=true" {
		t.Fatalf("écritures : %v", got)
	}
	// Passage suivant : tout est en place, rien n'est réécrit.
	b.ecritures = nil
	if err := g.Appliquer(true); err != nil || len(b.ecritures) != 0 {
		t.Fatalf("réaffirmé pour rien : %v %v", err, b.ecritures)
	}
	// La loupe éteinte à la main (raccourci clavier) : rallumée au passage suivant.
	b.valeurs[cleActive] = "false"
	if err := g.Appliquer(true); err != nil || len(b.ecritures) != 1 || b.ecritures[0] != "screen-magnifier-enabled=true" {
		t.Fatalf("loupe pas rallumée : %v %v", err, b.ecritures)
	}
	// Fin du mode : les réglages d'avant reviennent, la loupe s'éteint d'abord, l'état est effacé.
	b.ecritures = nil
	if err := g.Appliquer(false); err != nil {
		t.Fatal(err)
	}
	if got := b.ecritures; len(got) != 3 || got[0] != "screen-magnifier-enabled=false" || got[1] != "color-saturation=1.0" || got[2] != "mag-factor=2.0" {
		t.Fatalf("restauration : %v", got)
	}
	if _, err := os.Stat(g.Etat); !os.IsNotExist(err) {
		t.Fatalf("état gardé après la restauration : %v", err)
	}
}

func TestRedemarrageDeLAgent(t *testing.T) {
	g, b := nouveau(t)
	b.valeurs[cleFacteur] = "1.5" // quelqu'un qui se sert de la loupe
	b.valeurs[cleActive] = "true"
	if err := g.Appliquer(true); err != nil {
		t.Fatal(err)
	}
	// Un nouvel agent (même fichier d'état) ne reprend pas le noir et blanc pour l'état d'origine…
	suivant := &Gnome{Reglages: b, Etat: g.Etat}
	if err := suivant.Appliquer(true); err != nil {
		t.Fatal(err)
	}
	// … et rend bien la loupe telle qu'elle était.
	if err := suivant.Appliquer(false); err != nil {
		t.Fatal(err)
	}
	if b.valeurs[cleFacteur] != "1.5" || b.valeurs[cleCouleur] != "1.0" || b.valeurs[cleActive] != "true" {
		t.Fatalf("réglages rendus : %v", b.valeurs)
	}
}

func TestMemeValeur(t *testing.T) {
	for _, c := range [][2]string{{"1.0", "1"}, {"0.0", "0"}, {"true", "true"}, {" 1.0 ", "1.0"}} {
		if !memeValeur(c[0], c[1]) {
			t.Errorf("%q et %q devraient être égales", c[0], c[1])
		}
	}
	if memeValeur("0.5", "0.0") || memeValeur("true", "false") {
		t.Error("valeurs différentes jugées égales")
	}
}
