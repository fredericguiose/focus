//go:build linux

package pouls

import (
	"context"
	"os/exec"
	"strings"
	"time"
)

// CauseDeLArret dit pourquoi focusd reçoit l'ordre de s'arrêter : le système s'éteint ou
// redémarre (systemd est dans l'état « stopping »), ou seul le service est arrêté.
func CauseDeLArret() string {
	ctx, annuler := context.WithTimeout(context.Background(), 2*time.Second)
	defer annuler()
	// La commande rend un code non nul hors de « running » : seule sa sortie compte.
	sortie, _ := exec.CommandContext(ctx, "systemctl", "is-system-running").Output()
	switch strings.TrimSpace(string(sortie)) {
	case "stopping":
		return CauseSysteme
	case "":
		return CauseInconnue
	default:
		return CauseService
	}
}
