-- Optional newspaper-style headline on each photograph (1 to 80 characters, or none).
ALTER TABLE images ADD COLUMN headline TEXT CHECK (headline IS NULL OR length(headline) BETWEEN 1 AND 80);
