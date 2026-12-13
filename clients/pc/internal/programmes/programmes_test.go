package programmes

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

// faux écrit un /proc d'essai : pid → (comm, exe, cgroup, uid).
type faux struct {
	comm, exe, cgroup string
	uid               int
}

func proc(t *testing.T, processus map[int]faux) string {
	t.Helper()
	racine := t.TempDir()
	for pid, p := range processus {
		d := filepath.Join(racine, fmt.Sprint(pid))
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
		os.WriteFile(filepath.Join(d, "comm"), []byte(p.comm+"\n"), 0o644)
		os.WriteFile(filepath.Join(d, "cgroup"), []byte(p.cgroup+"\n"), 0o644)
		os.WriteFile(filepath.Join(d, "status"), []byte(fmt.Sprintf("Name:\t%s\nUid:\t%d\t%d\t%d\t%d\n", p.comm, p.uid, p.uid, p.uid, p.uid)), 0o644)
		if p.exe != "" {
			os.Symlink(p.exe, filepath.Join(d, "exe"))
		}
	}
	// Ce que /proc contient d'autre ne gêne pas.
	os.WriteFile(filepath.Join(racine, "uptime"), []byte("1 1\n"), 0o644)
	return racine
}

const flatpak = "0::/user.slice/user-1000.slice/user@1000.service/app.slice/app-flatpak-com.spotify.Client-4242.scope"

func TestFermer(t *testing.T) {
	racine := proc(t, map[int]faux{
		1:    {comm: "systemd", exe: "/usr/lib/systemd/systemd", uid: 0},
		900:  {comm: "spotify", exe: "/usr/bin/spotify", uid: 0}, // un service du système du même nom : jamais touché
		4242: {comm: "spotify", exe: "/app/extra/share/spotify/spotify", cgroup: flatpak, uid: 1000},
		4250: {comm: "spotify", exe: "/app/extra/share/spotify/spotify", cgroup: flatpak, uid: 1000},
		4300: {comm: "bwrap", exe: "/usr/bin/bwrap", cgroup: flatpak, uid: 1000}, // le bac à sable de l'application
		5000: {comm: "firefox", exe: "/usr/lib64/firefox/firefox", cgroup: "0::/user.slice/app-firefox.scope", uid: 1000},
		5100: {comm: "focusd", exe: "/usr/local/bin/focusd", uid: 1000},
	})
	var signales []int
	p := &Proc{Racine: racine, Signaler: func(pid int) error { signales = append(signales, pid); return nil }, Moi: 5100}

	// Par identifiant Flatpak : toute la portée de l'application, rien d'autre.
	n, err := p.Fermer([]string{"com.spotify.Client"})
	slices.Sort(signales)
	if err != nil || n != 3 || !slices.Equal(signales, []int{4242, 4250, 4300}) {
		t.Fatalf("flatpak : n=%d err=%v signalés=%v", n, err, signales)
	}
	// Par nom de processus : ceux des comptes ordinaires seulement.
	signales = nil
	if n, _ := p.Fermer([]string{"spotify"}); n != 2 {
		t.Fatalf("nom : n=%d signalés=%v", n, signales)
	}
	// Rien à fermer : /proc n'est même pas lu. Jamais soi-même.
	signales = nil
	if n, _ := p.Fermer(nil); n != 0 || signales != nil {
		t.Fatalf("liste vide : n=%d signalés=%v", n, signales)
	}
	if n, _ := p.Fermer([]string{"focusd"}); n != 0 {
		t.Fatalf("focusd s'est fermé lui-même : %v", signales)
	}
}

func TestCorrespond(t *testing.T) {
	cas := []struct {
		noms              []string
		comm, exe, cgroup string
		attendu           bool
	}{
		{[]string{"spotify"}, "spotify", "", "", true},
		{[]string{"spotify"}, "spotifyd", "/usr/bin/spotifyd", "", false},
		{[]string{"un-nom-de-programme-long"}, "un-nom-de-progr", "", "", true}, // comm tronqué à 15
		{[]string{"vlc"}, "python3", "/usr/bin/vlc", "", true},
		{[]string{"com.spotify.Client"}, "x", "", "0::/app-flatpak-com.spotify.Client-1.scope", true},
		{[]string{"com.spotify.Client"}, "x", "", "0::/app-flatpak-com.spotify.ClientBeta-1.scope", false},
		{[]string{""}, "", "", "", false},
	}
	for _, c := range cas {
		if got := Correspond(c.noms, c.comm, c.exe, c.cgroup); got != c.attendu {
			t.Errorf("Correspond(%v, %q, %q, %q) = %v", c.noms, c.comm, c.exe, c.cgroup, got)
		}
	}
}
