// Paquet planning : le planning reçu de l'API (conception §4.3), son cache sur disque,
// le calage d'horloge et les règles côté client. Aucune décision de mode ici : le client
// applique ce que l'API a calculé.
package planning

import (
	"errors"
	"fmt"
	"time"
)

// VersionFormat est la seule version du format que ce client sait appliquer.
const VersionFormat = 1

type Planning struct {
	Version          int       `json:"version"`
	Appareil         string    `json:"appareil"`
	HeureServeur     time.Time `json:"heure_serveur"`
	ConfigVersion    string    `json:"config_version"`
	ValableJusqua    time.Time `json:"valable_jusqua"`
	ComptesDeTravail []string  `json:"comptes_de_travail"`
	Segments         []Segment `json:"segments"`
	Sessions         []Session `json:"sessions"`
	Raison           string    `json:"raison"`
	// SansCoucher (12/12) : le coucher de la nuit est levé (mode « sous le plancher »). Absent sinon.
	SansCoucher *SansCoucher `json:"sans_coucher,omitempty"`
}

// SansCoucher : depuis quand le coucher est levé, l'heure à laquelle il était prévu (le sommeil
// perdu se compte depuis elle) et le lever, où le mode finit de toute façon.
type SansCoucher struct {
	Depuis       time.Time `json:"depuis"`
	CoucherPrevu time.Time `json:"coucher_prevu"`
	Jusqua       time.Time `json:"jusqua"`
}

type Segment struct {
	Debut    time.Time `json:"debut"`
	Fin      time.Time `json:"fin"`
	Mode     string    `json:"mode"`
	Sessions string    `json:"sessions"`
	Actions  Actions   `json:"actions"`
}

type Actions struct {
	BloquerDomaines          []string `json:"bloquer_domaines"`
	VerrouillerSession       bool     `json:"verrouiller_session"`
	FermerComptesHorsTravail bool     `json:"fermer_comptes_hors_travail"`
	// 12/12, absents d'un planning dont le mode ne les demande pas.
	NoirEtBlanc      bool     `json:"noir_et_blanc,omitempty"`
	FermerProgrammes []string `json:"fermer_programmes,omitempty"`
}

// TypeRecherche : session de recherche rapide (12/12), sans tâche ni question, sur le quota du jour.
const TypeRecherche = "recherche_rapide"

type Session struct {
	ID string `json:"id"`
	// Type : « travail » (ou absent, API plus ancienne) ou « recherche_rapide ».
	Type      string    `json:"type,omitempty"`
	Tache     Tache     `json:"tache"`
	Apps      []string  `json:"apps"`
	Domaines  []string  `json:"domaines"`
	OuverteLe time.Time `json:"ouverte_le"`
	Question  *Question `json:"question,omitempty"`
	// FinAuPlusTard : instant à partir duquel la session ne libère plus rien, quoi qu'il arrive
	// (plafond quotidien de sessions atteint, début du premier segment qui interdit les
	// sessions). Absent ou null : pas de fin connue, seule la question fait foi.
	FinAuPlusTard *time.Time `json:"fin_au_plus_tard,omitempty"`
}

// Terminee : la fin au plus tard de la session est atteinte (fin incluse).
func (s Session) Terminee(t time.Time) bool {
	return s.FinAuPlusTard != nil && !t.Before(*s.FinAuPlusTard)
}

type Question struct {
	ID       string    `json:"id"`
	PoseeA   time.Time `json:"posee_a"`
	AttenteS int       `json:"attente_s"`
	ExpireA  time.Time `json:"expire_a"`
}

type Tache struct {
	ID         string     `json:"id"`
	Nom        string     `json:"nom"`
	EligibleLe *time.Time `json:"eligible_le,omitempty"`
}

// Valider refuse un planning qu'on ne saurait pas appliquer sans risque : mieux vaut
// garder le précédent que bloquer ou lever à tort.
func (p *Planning) Valider() error {
	if p.Version != VersionFormat {
		return fmt.Errorf("version de planning %d inconnue (attendu %d)", p.Version, VersionFormat)
	}
	if p.HeureServeur.IsZero() {
		return errors.New("heure_serveur absente")
	}
	if p.ValableJusqua.IsZero() {
		return errors.New("valable_jusqua absent")
	}
	for i, s := range p.Segments {
		if !s.Debut.Before(s.Fin) {
			return fmt.Errorf("segment %d : début %s pas avant fin %s", i, s.Debut, s.Fin)
		}
	}
	for i, s := range p.Sessions {
		if s.ID == "" {
			return fmt.Errorf("session %d sans identifiant", i)
		}
	}
	return nil
}
