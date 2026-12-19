// Public gallery queries: photographs with their author, like count and comment count.
export const PER_PAGE = 6;

const CARD = `SELECT i.id, i.filename, i.created_at, u.username, i.user_id,
  (SELECT COUNT(*) FROM likes l WHERE l.image_id = i.id) AS likes,
  (SELECT COUNT(*) FROM comments c WHERE c.image_id = i.id) AS comments,
  EXISTS (SELECT 1 FROM likes l WHERE l.image_id = i.id AND l.user_id = ?) AS liked
  FROM images i JOIN users u ON u.id = i.user_id`;

export const countAll = (db) => db.get('SELECT COUNT(*) AS n FROM images').n;

// Newest first. viewerId may be null (anonymous visitor).
export const page = (db, viewerId, number) =>
  db.all(`${CARD} ORDER BY i.created_at DESC, i.id DESC LIMIT ? OFFSET ?`, viewerId ?? 0, PER_PAGE, (number - 1) * PER_PAGE);

export const find = (db, viewerId, id) => db.get(`${CARD} WHERE i.id = ?`, viewerId ?? 0, id);

export const commentsFor = (db, imageId) =>
  db.all(`SELECT c.id, c.body, c.created_at, u.username FROM comments c JOIN users u ON u.id = c.user_id
          WHERE c.image_id = ? ORDER BY c.created_at ASC, c.id ASC`, imageId);

export const like = (db, userId, imageId) => db.run('INSERT OR IGNORE INTO likes (user_id, image_id) VALUES (?, ?)', userId, imageId);
export const unlike = (db, userId, imageId) => db.run('DELETE FROM likes WHERE user_id = ? AND image_id = ?', userId, imageId);

export const addComment = (db, userId, imageId, body) =>
  Number(db.run('INSERT INTO comments (user_id, image_id, body) VALUES (?, ?, ?)', userId, imageId, body).lastInsertRowid);

export const authorOf = (db, imageId) =>
  db.get('SELECT u.id, u.username, u.email, u.notify_comments, u.verified FROM images i JOIN users u ON u.id = i.user_id WHERE i.id = ?', imageId);
