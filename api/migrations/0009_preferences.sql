-- 12/12 : réglages d'affichage choisis dans l'interface (première clé : l'icône de chaque
-- engagement). Rien de ce qui est ici ne change une règle : le moteur ne le lit pas.
CREATE TABLE preferences (
  utilisateur TEXT NOT NULL,
  cle         TEXT NOT NULL,
  valeur      TEXT NOT NULL,   -- JSON
  maj_le      TEXT NOT NULL,
  PRIMARY KEY (utilisateur, cle)
);
