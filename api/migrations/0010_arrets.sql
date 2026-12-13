-- 12/12 : arrêts du client d'un appareil (focusd coupé à la main, PC éteint, plantage). Le client
-- les constate à son redémarrage (trace de vie gardée sur disque) et les envoie avec ses
-- événements. Cause : `systeme` (le PC s'éteignait), `service` (focusd arrêté seul), `inconnue`.
CREATE TABLE arrets (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  utilisateur TEXT NOT NULL,
  appareil    TEXT NOT NULL,
  debut       TEXT NOT NULL,
  fin         TEXT NOT NULL,
  cause       TEXT NOT NULL CHECK (cause IN ('systeme', 'service', 'inconnue')),
  recu_le     TEXT NOT NULL
);
CREATE UNIQUE INDEX arrets_unique ON arrets (utilisateur, appareil, debut);
CREATE INDEX arrets_fin ON arrets (utilisateur, fin);
