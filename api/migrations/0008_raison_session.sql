-- 12/12 : ouvrir une session demande d'écrire pourquoi on a besoin de l'app, à la place des 10 s
-- d'attente. La raison est gardée avec la session ; celles d'avant n'en ont pas.
ALTER TABLE sessions ADD COLUMN raison TEXT;
