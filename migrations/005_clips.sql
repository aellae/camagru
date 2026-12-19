-- Newsreels: a picture is either a still photograph or a short looping clip (animated PNG).
ALTER TABLE images ADD COLUMN kind TEXT NOT NULL DEFAULT 'photo' CHECK (kind IN ('photo', 'clip'));
