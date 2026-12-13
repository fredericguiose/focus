//go:build linux

package programmes

import (
	"log/slog"
	"os"
	"syscall"
)

// Systeme : le /proc de la machine ; chaque processus reçoit SIGTERM (il peut finir proprement).
func Systeme(_ *slog.Logger) Fermeur {
	return &Proc{Racine: "/proc", Signaler: func(pid int) error { return syscall.Kill(pid, syscall.SIGTERM) }, Moi: os.Getpid()}
}
