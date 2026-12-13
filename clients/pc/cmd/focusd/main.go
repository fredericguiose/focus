// focusd : service (root/SYSTEM) qui applique le planning Focus de l'appareil.
//
//	focusd [options]                 exécuter (au premier plan, ou lancé par systemd / le SCM)
//	focusd [options] install         installer le service (démarrage automatique)
//	focusd uninstall|start|stop|restart|status
//	focusd [options] lever           retirer ce que Focus a posé (bloc hosts)
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"time"

	"github.com/fredericguiose/focus/clients/pc/internal/api"
	"github.com/fredericguiose/focus/clients/pc/internal/comptes"
	"github.com/fredericguiose/focus/clients/pc/internal/config"
	"github.com/fredericguiose/focus/clients/pc/internal/demon"
	"github.com/fredericguiose/focus/clients/pc/internal/hosts"
	"github.com/fredericguiose/focus/clients/pc/internal/local"
	"github.com/fredericguiose/focus/clients/pc/internal/pouls"
	"github.com/fredericguiose/focus/clients/pc/internal/programmes"
	"github.com/fredericguiose/focus/clients/pc/internal/verrou"
	"github.com/kardianos/service"
)

type options struct {
	config       string
	hostsFichier string
	sansEffet    bool
	rafraichir   time.Duration
}

func main() {
	var o options
	declarerOptions(flag.CommandLine, &o)
	flag.Usage = func() {
		fmt.Fprintln(flag.CommandLine.Output(), "Usage : focusd [options] [install|uninstall|start|stop|restart|status|lever]")
		flag.PrintDefaults()
	}
	flag.Parse()
	if err := lancer(o, flag.Arg(0)); err != nil {
		fmt.Fprintln(os.Stderr, "focusd :", err)
		os.Exit(1)
	}
}

func declarerOptions(fs *flag.FlagSet, o *options) {
	fs.StringVar(&o.config, "config", config.CheminParDefaut(), "fichier de configuration du client")
	fs.StringVar(&o.hostsFichier, "hosts-fichier", "", "essai : écrire le bloc dans ce fichier au lieu du fichier hosts du système")
	fs.BoolVar(&o.sansEffet, "sans-effet", false, "essai : ne verrouille rien, ne ferme aucun compte, n'envoie aucun accusé")
	fs.DurationVar(&o.rafraichir, "rafraichir", demon.RafraichirParDefaut, "intervalle entre deux GET /v1/planning")
}

func lancer(o options, commande string) error {
	if !filepath.IsAbs(o.config) {
		abs, err := filepath.Abs(o.config)
		if err != nil {
			return err
		}
		o.config = abs
	}
	p := &programme{o: o}
	svc, err := service.New(p, configService(o.config))
	if err != nil {
		return err
	}
	switch commande {
	case "":
		return svc.Run()
	case "lever":
		return lever(o)
	case "status":
		st, err := svc.Status()
		if err != nil {
			return err
		}
		switch st {
		case service.StatusRunning:
			fmt.Println("en marche")
		case service.StatusStopped:
			fmt.Println("arrêté")
		default:
			fmt.Println("inconnu")
		}
		return nil
	case "install":
		if o.sansEffet || o.hostsFichier != "" {
			return errors.New("--sans-effet et --hosts-fichier sont réservés aux essais, pas au service installé")
		}
		if _, err := config.Lire(o.config); err != nil {
			return err
		}
		fallthrough
	case "uninstall", "start", "stop", "restart":
		return service.Control(svc, commande)
	default:
		flag.Usage()
		return fmt.Errorf("commande inconnue : %q", commande)
	}
}

// uniteSystemd remplace le modèle de kardianos/service, qui fige RestartSec=120 : un focusd
// tué resterait arrêté deux minutes (plus de reverrouillage ni de fermeture des comptes
// libres). Ici : redémarrage après 2 s, sans plafond de tentatives (un service de blocage ne
// doit jamais abandonner ; une config cassée ne coûte qu'une ligne de journal toutes les 2 s).
const uniteSystemd = `[Unit]
Description={{Description}}
ConditionFileIsExecutable={{Path | cmdEscape}}
{{range Dependencies}}{{.}}
{{end}}StartLimitIntervalSec=0

[Service]
ExecStart={{Path | cmdEscape}}{{range Arguments}} {{. | cmd}}{{end}}
Restart=always
RestartSec=2
EnvironmentFile=-/etc/sysconfig/{{Name}}

[Install]
WantedBy=multi-user.target
`

func configService(config string) *service.Config {
	return &service.Config{
		Name:         "focusd",
		DisplayName:  "Focus",
		Description:  "Applique le planning Focus : sites bloqués, verrouillage, comptes libres.",
		Arguments:    []string{"--config", config},
		Dependencies: []string{"Wants=network-online.target", "After=network-online.target"},
		Option: service.KeyValue{
			"SystemdScript":          uniteSystemd,
			"OnFailure":              "restart",
			"OnFailureDelayDuration": "5s",
			"DelayedAutoStart":       false,
		},
	}
}

type programme struct {
	o       options
	annuler context.CancelFunc
	fini    sync.WaitGroup
	// trace : trace de vie du service démarré ; maintenant : l'heure du serveur vue par le démon.
	trace      *pouls.Trace
	maintenant func() time.Time
}

func (p *programme) Start(s service.Service) error {
	ctx, annuler := context.WithCancel(context.Background())
	p.annuler = annuler
	pret := make(chan error, 1)
	p.fini.Add(1)
	go func() {
		defer p.fini.Done()
		if err := p.executer(ctx, pret); err != nil {
			pret <- err
		}
	}()
	return <-pret
}

func (p *programme) Stop(s service.Service) error {
	return p.arreter(pouls.CauseDeLArret())
}

// Shutdown (service.Shutdowner) : Windows prévient par un ordre à part que la machine s'éteint.
// Sous Linux, systemd n'envoie qu'un signal : la cause est lue dans l'état du système.
func (p *programme) Shutdown(s service.Service) error {
	return p.arreter(pouls.CauseSysteme)
}

// arreter note l'ordre d'arrêt et sa cause avant de couper (12/12).
func (p *programme) arreter(cause string) error {
	if p.trace != nil {
		_ = p.trace.MarquerArret(p.maintenant(), cause)
	}
	if p.annuler != nil {
		p.annuler()
	}
	p.fini.Wait()
	return nil
}

func journal(cfg *config.Config) *slog.Logger {
	var sortie io.Writer = os.Stderr
	// Service Windows : pas de console, on écrit dans le dossier d'état.
	if runtime.GOOS == "windows" && !service.Interactive() {
		if err := os.MkdirAll(cfg.EtatDossier, 0o700); err == nil {
			if f, err := os.OpenFile(filepath.Join(cfg.EtatDossier, "focusd.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600); err == nil {
				sortie = f
			}
		}
	}
	return slog.New(slog.NewTextHandler(sortie, nil))
}

// construire assemble le démon et ses applicateurs ; fermer libère les connexions système.
func construire(o options) (*demon.Demon, *config.Config, *slog.Logger, func(), error) {
	cfg, err := config.Lire(o.config)
	if err != nil {
		return nil, nil, nil, nil, err
	}
	if o.hostsFichier != "" {
		cfg.HostsFichier = o.hostsFichier
	}
	j := journal(cfg)
	if cfg.JetonTropOuvert() {
		j.Warn("fichier de jeton lisible par d'autres comptes : chmod 600", "fichier", cfg.JetonFichier)
	}

	var d *demon.Demon
	opts := demon.Options{
		API:         api.Nouveau(cfg.API, cfg.LireJeton),
		Appareil:    cfg.Appareil,
		HoteAPI:     cfg.HoteAPI(),
		CacheChemin: cfg.CheminCache(),
		SansEffet:   o.sansEffet,
		Journal:     j,
		Rafraichir:  o.rafraichir,
	}
	switch {
	case cfg.HostsFichier != "":
		opts.Hosts = hosts.Fichier{Chemin: cfg.HostsFichier}
	case o.sansEffet:
		opts.Hosts = &hosts.Journal{Journal: j}
	default:
		opts.Hosts = hosts.Fichier{Chemin: hosts.CheminSysteme()}
		opts.ViderDNS = hosts.ViderCacheDNS
	}
	var fermetures []func() error
	if o.sansEffet {
		opts.Verrou = &verrou.SansEffet{Journal: j}
		opts.Comptes = &comptes.SansEffet{Journal: j}
		opts.Programmes = &programmes.SansEffet{Journal: j}
	} else {
		opts.Programmes = programmes.Systeme(j)
		v, err := verrou.Systeme(j, func(r verrou.Reconnexion) { d.Reconnexion(r) })
		if err != nil {
			return nil, nil, nil, nil, fmt.Errorf("verrou : %w", err)
		}
		c, err := comptes.Systeme(j, cfg.EtatDossier)
		if err != nil {
			v.Fermer()
			return nil, nil, nil, nil, fmt.Errorf("comptes : %w", err)
		}
		opts.Verrou, opts.Comptes = v, c
		fermetures = append(fermetures, v.Fermer, c.Fermer)
	}
	d = demon.Nouveau(opts)
	fermer := func() {
		for _, f := range fermetures {
			_ = f()
		}
	}
	return d, cfg, j, fermer, nil
}

func (p *programme) executer(ctx context.Context, pret chan<- error) error {
	d, cfg, j, fermer, err := construire(p.o)
	if err != nil {
		return err
	}
	defer fermer()
	if err := d.ChargerCache(); err != nil && !errors.Is(err, fs.ErrNotExist) {
		j.Warn("cache du planning ignoré", "erreur", err)
	}

	ecoute, err := net.Listen("tcp", cfg.EcouteLocale)
	if err != nil {
		return fmt.Errorf("canal local %s : %w", cfg.EcouteLocale, err)
	}
	srv := &http.Server{
		Handler:           local.Gestionnaire(d),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      30 * time.Second,
	}
	go func() {
		if err := srv.Serve(ecoute); err != nil && !errors.Is(err, http.ErrServerClosed) {
			j.Error("canal local", "erreur", err)
		}
	}()
	j.Info("focusd démarré", "appareil", cfg.Appareil, "api", cfg.API, "sans_effet", p.o.sansEffet,
		"hosts", map[bool]string{true: cfg.HostsFichier, false: hosts.CheminSysteme()}[cfg.HostsFichier != ""])

	// Trace de vie (12/12) : ce que le démarrage précédent a laissé sur disque dit si focusd a été
	// arrêté, depuis quand et pourquoi. Le démon le constate à son premier planning ; les traces
	// reprennent tout de suite. Pas en mode sans effet : un essai n'est pas un arrêt du service.
	if !p.o.sansEffet {
		trace := pouls.Ouvrir(filepath.Join(cfg.EtatDossier, "pouls.json"))
		d.SuivreLesArrets(trace.Lire(), time.Now())
		p.trace, p.maintenant = trace, d.Maintenant
		derniere := ""
		go trace.Battre(ctx, d.Maintenant, func(err error) {
			if err.Error() != derniere { // une ligne par panne, pas une toutes les 30 s
				derniere = err.Error()
				j.Warn("trace de vie non écrite", "erreur", err)
			}
		})
	}
	pret <- nil

	d.Executer(ctx)

	arret, annuler := context.WithTimeout(context.Background(), 5*time.Second)
	defer annuler()
	_ = srv.Shutdown(arret)
	j.Info("focusd arrêté")
	return nil
}

// lever : désinstallation et dépannage. Le planning n'est pas consulté.
func lever(o options) error {
	d, _, _, fermer, err := construire(o)
	if err != nil {
		return err
	}
	defer fermer()
	return d.Lever()
}
