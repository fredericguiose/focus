//go:build !linux

package programmes

import "log/slog"

// Systeme : hors Linux, la fermeture des programmes n'est pas encore écrite : elle est journalisée.
func Systeme(j *slog.Logger) Fermeur {
	return &SansEffet{Journal: j}
}
