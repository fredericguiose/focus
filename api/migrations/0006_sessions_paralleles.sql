-- Sessions en parallèle sur un même appareil (décision du 02/12/2026, CDC §17) : une session
-- ouverte par tâche et par appareil, au lieu d'une seule par appareil.
DROP INDEX IF EXISTS sessions_une_ouverte;
CREATE UNIQUE INDEX sessions_une_par_tache ON sessions (utilisateur, appareil, tache_id) WHERE fermee_le IS NULL;
