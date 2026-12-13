package pouls

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"
)

var t0 = time.Date(2026, 12, 12, 23, 15, 0, 0, time.UTC)

func TestArretASignaler(t *testing.T) {
	// Premier démarrage : rien à dire.
	if p := (Etat{}).ArretASignaler(t0); p != nil {
		t.Errorf("premier démarrage signalé : %+v", p)
	}
	// Relance par systemd ou mise à jour : sous le seuil, pas un arrêt.
	if p := (Etat{Vu: t0.Add(-90 * time.Second)}).ArretASignaler(t0); p != nil {
		t.Errorf("relance courte signalée : %+v", p)
	}
	// Arrêté à la main à 23:15, relancé à 10:08 : 10 h 53, cause « service ».
	arret := Etat{Vu: t0, Arret: &Arret{Le: t0, Cause: CauseService}}
	fin := t0.Add(10*time.Hour + 53*time.Minute)
	p := arret.ArretASignaler(fin)
	if p == nil || !p.Debut.Equal(t0) || !p.Fin.Equal(fin) || p.Cause != CauseService {
		t.Fatalf("arrêt du service : %+v", p)
	}
	// Tué sans trace d'arrêt : part de la dernière trace de vie, cause inconnue.
	p = (Etat{Vu: t0}).ArretASignaler(t0.Add(time.Hour))
	if p == nil || !p.Debut.Equal(t0) || p.Cause != CauseInconnue {
		t.Fatalf("arrêt sans trace : %+v", p)
	}
	// Une marque d'arrêt plus vieille que la dernière trace de vie ne compte plus.
	p = (Etat{Vu: t0, Arret: &Arret{Le: t0.Add(-time.Hour), Cause: CauseSysteme}}).ArretASignaler(t0.Add(time.Hour))
	if p == nil || p.Cause != CauseInconnue {
		t.Fatalf("vieille marque reprise : %+v", p)
	}
	// Horloge du PC en retard au redémarrage : jamais de durée négative signalée.
	if p := (Etat{Vu: t0}).ArretASignaler(t0.Add(-3 * time.Hour)); p != nil {
		t.Errorf("durée négative signalée : %+v", p)
	}
}

// battreUneFois : une seule trace de vie (le contexte est déjà annulé).
func battreUneFois(t *testing.T, trace *Trace, a time.Time) {
	t.Helper()
	ctx, annuler := context.WithCancel(context.Background())
	annuler()
	trace.Battre(ctx, func() time.Time { return a }, func(err error) { t.Fatal(err) })
}

func TestFichier(t *testing.T) {
	chemin := filepath.Join(t.TempDir(), "etat", "pouls.json")
	trace := Ouvrir(chemin)
	if e := trace.Lire(); !e.Vu.IsZero() {
		t.Fatalf("fichier absent lu comme %+v", e)
	}
	// Une trace de vie, puis un arrêt propre.
	battreUneFois(t, trace, t0)
	if e := trace.Lire(); !e.Vu.Equal(t0) || e.Arret != nil {
		t.Fatalf("trace de vie : %+v", e)
	}
	if err := trace.MarquerArret(t0.Add(time.Minute), CauseSysteme); err != nil {
		t.Fatal(err)
	}
	e := trace.Lire()
	if e.Arret == nil || e.Arret.Cause != CauseSysteme || !e.Arret.Le.Equal(t0.Add(time.Minute)) {
		t.Fatalf("après l'arrêt : %+v", e)
	}
	// Une trace de vie en retard (l'ordre d'arrêt est déjà noté) n'efface pas la marque.
	battreUneFois(t, trace, t0.Add(2*time.Minute))
	if e := trace.Lire(); e.Arret == nil {
		t.Fatalf("marque effacée par une trace tardive : %+v", e)
	}
	// PC éteint la nuit : signalé, mais comme une extinction.
	if p := e.ArretASignaler(t0.Add(8 * time.Hour)); p == nil || p.Cause != CauseSysteme {
		t.Fatalf("extinction : %+v", p)
	}
	// Au redémarrage (nouveau focusd, même fichier), la première trace efface la marque.
	suivante := Ouvrir(chemin)
	if e := suivante.Lire(); e.Arret == nil {
		t.Fatalf("le redémarrage ne retrouve pas la marque : %+v", e)
	}
	battreUneFois(t, suivante, t0.Add(8*time.Hour))
	if e := suivante.Lire(); e.Arret != nil {
		t.Fatalf("marque gardée après redémarrage : %+v", e)
	}
}

func TestFichierIllisible(t *testing.T) {
	chemin := filepath.Join(t.TempDir(), "pouls.json")
	trace := Ouvrir(chemin)
	battreUneFois(t, trace, t0)
	// Fichier abîmé (coupure pendant l'écriture d'un autre outil) : « jamais vu », pas d'erreur.
	if err := os.WriteFile(chemin, []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	if e := trace.Lire(); !e.Vu.IsZero() {
		t.Fatalf("fichier abîmé lu comme %+v", e)
	}
}
