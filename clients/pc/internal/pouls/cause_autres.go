//go:build !linux && !windows

package pouls

// CauseDeLArret : ici, rien ne dit si le système s'éteint ou si seul le service s'arrête.
func CauseDeLArret() string {
	return CauseInconnue
}
