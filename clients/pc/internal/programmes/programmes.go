// Paquet programmes : fermer les programmes qu'un mode interdit (12/12, effet `ferme_programmes` :
// la musique pendant le mode « sous le plancher »). Un blocage par le fichier hosts ne coupe pas
// une application déjà connectée : focusd lui demande de se terminer, à chaque passage, tant que
// le mode dure.
package programmes

import (
	"log/slog"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// Fermeur ferme les programmes nommés ; il renvoie le nombre de processus signalés.
type Fermeur interface {
	Fermer(noms []string) (int, error)
}

// SansEffet journalise ce qui serait fermé (essais, --sans-effet).
type SansEffet struct{ Journal *slog.Logger }

func (s *SansEffet) Fermer(noms []string) (int, error) {
	if len(noms) > 0 {
		s.Journal.Info("sans effet : programmes à fermer", "programmes", noms)
	}
	return 0, nil
}

// UIDMin : seuls les processus des comptes ordinaires sont fermés, jamais ceux du système.
const UIDMin = 1000

// Proc lit /proc (ou un dossier de même forme, pour les essais) et signale avec Signaler.
type Proc struct {
	Racine   string
	Signaler func(pid int) error
	Moi      int
}

// Correspond : le processus est-il un des programmes ? Par son nom court (`comm`), par le nom de
// son exécutable, ou par son application Flatpak (portée systemd `app-flatpak-<id>-<n>.scope`).
func Correspond(noms []string, comm, exe, cgroup string) bool {
	for _, n := range noms {
		if n == "" {
			continue
		}
		// `comm` est tronqué à 15 caractères par le noyau.
		if comm == n || (len(n) > 15 && comm == n[:15]) || filepath.Base(exe) == n {
			return true
		}
		if strings.Contains(cgroup, "app-flatpak-"+n+"-") {
			return true
		}
	}
	return false
}

func uidReel(statut string) int {
	for _, ligne := range strings.Split(statut, "\n") {
		if champs := strings.Fields(ligne); len(champs) >= 2 && champs[0] == "Uid:" {
			if uid, err := strconv.Atoi(champs[1]); err == nil {
				return uid
			}
		}
	}
	return -1
}

func (p *Proc) Fermer(noms []string) (int, error) {
	if len(noms) == 0 {
		return 0, nil
	}
	entrees, err := os.ReadDir(p.Racine)
	if err != nil {
		return 0, err
	}
	fermes := 0
	var premiere error
	for _, e := range entrees {
		pid, err := strconv.Atoi(e.Name())
		if err != nil || pid <= 1 || pid == p.Moi {
			continue
		}
		dossier := filepath.Join(p.Racine, e.Name())
		lire := func(nom string) string {
			contenu, _ := os.ReadFile(filepath.Join(dossier, nom))
			return strings.TrimSpace(string(contenu))
		}
		// Un processus qui disparaît pendant la lecture donne des fichiers vides : il ne correspond à rien.
		if uidReel(lire("status")) < UIDMin {
			continue
		}
		exe, _ := os.Readlink(filepath.Join(dossier, "exe"))
		if !Correspond(noms, lire("comm"), exe, lire("cgroup")) {
			continue
		}
		if err := p.Signaler(pid); err != nil {
			if premiere == nil {
				premiere = err
			}
			continue
		}
		fermes++
	}
	return fermes, premiere
}
