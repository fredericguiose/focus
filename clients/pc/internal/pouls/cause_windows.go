//go:build windows

package pouls

// CauseDeLArret : sous Windows, l'extinction de la machine arrive par un ordre à part (Shutdown
// du service, qui note CauseSysteme lui-même). Un ordre d'arrêt simple vise donc le service seul.
func CauseDeLArret() string {
	return CauseService
}
