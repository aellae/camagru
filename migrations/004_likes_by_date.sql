-- The weekly "most applauded" block reads only likes given in the last seven days.
CREATE INDEX idx_likes_created ON likes (created_at, image_id);
