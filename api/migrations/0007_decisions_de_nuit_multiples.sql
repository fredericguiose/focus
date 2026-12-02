-- Décision de nuit (02/12/2026, CDC §17) : le coucher se repousse autant de fois que voulu jusqu'au
-- verrou, avec une raison à chaque fois. L'index qui n'autorisait qu'une décision par nuit tombe ;
-- chaque décision reste journalisée (pendant_nuit = 1, nuit_decision).
DROP INDEX IF EXISTS exceptions_une_decision_par_nuit;
CREATE INDEX exceptions_decisions_de_nuit ON exceptions (utilisateur, nuit_decision) WHERE pendant_nuit = 1;
