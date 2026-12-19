// Public gallery queries: photographs with their author, like count and comment count.
export const PER_PAGE = 6;

const CARD = `SELECT i.id, i.filename, i.headline, i.kind, i.created_at, u.username, i.user_id,
  (SELECT COUNT(*) FROM likes l WHERE l.image_id = i.id) AS likes,
  (SELECT COUNT(*) FROM comments c WHERE c.image_id = i.id) AS comments,
  EXISTS (SELECT 1 FROM likes l WHERE l.image_id = i.id AND l.user_id = ?) AS liked
  FROM images i JOIN users u ON u.id = i.user_id`;

// authorId (optional) limits everything to one member's photographs: their public page.
export const countAll = (db, authorId = null) =>
  authorId === null ? db.get('SELECT COUNT(*) AS n FROM images').n : db.get('SELECT COUNT(*) AS n FROM images WHERE user_id = ?', authorId).n;

// Newest first. viewerId may be null (anonymous visitor).
export const page = (db, viewerId, number, authorId = null) =>
  db.all(`${CARD} ${authorId === null ? '' : 'WHERE i.user_id = ?'} ORDER BY i.created_at DESC, i.id DESC LIMIT ? OFFSET ?`,
    viewerId ?? 0, ...(authorId === null ? [] : [authorId]), PER_PAGE, (number - 1) * PER_PAGE);

export const TOP_LIMIT = 3;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

// The photographs that received the most likes in the last seven days (only likes given in that
// window count), ties broken by the newer photograph. Photographs with no recent like are left out.
// Starts from the recent likes (idx_likes_created), picks the top few, and only then builds their
// cards, so the cost follows the week's activity rather than the size of the whole gallery.
export const mostApplauded = (db, viewerId, now = Date.now()) =>
  db.all(
    `WITH recent AS (SELECT image_id, COUNT(*) AS week FROM likes WHERE created_at >= ? GROUP BY image_id),
          top AS (SELECT r.image_id, r.week, i.created_at, i.id FROM recent r JOIN images i ON i.id = r.image_id
                  ORDER BY r.week DESC, i.created_at DESC, i.id DESC LIMIT ?)
     SELECT c.*, top.week FROM top JOIN (${CARD}) c ON c.id = top.image_id
      ORDER BY top.week DESC, top.created_at DESC, top.id DESC`,
    new Date(now - WEEK_MS).toISOString(), TOP_LIMIT, viewerId ?? 0,
  );

// A member's public face: only verified accounts have one. Email and the like are never included.
export const memberByName = (db, username) =>
  db.get('SELECT id, username, created_at FROM users WHERE username = ? AND verified = 1', username);

export const memberStats = (db, userId) => db.get(
  `SELECT (SELECT COUNT(*) FROM images WHERE user_id = ?) AS photos,
          (SELECT COUNT(*) FROM likes l JOIN images i ON i.id = l.image_id WHERE i.user_id = ?) AS likes,
          (SELECT COUNT(*) FROM comments c JOIN images i ON i.id = c.image_id WHERE i.user_id = ?) AS comments`, userId, userId, userId);

export const find = (db, viewerId, id) => db.get(`${CARD} WHERE i.id = ?`, viewerId ?? 0, id);

export const commentsFor = (db, imageId) =>
  db.all(`SELECT c.id, c.user_id, c.body, c.created_at, u.username FROM comments c JOIN users u ON u.id = c.user_id
          WHERE c.image_id = ? ORDER BY c.created_at ASC, c.id ASC`, imageId);

export const commentOwner = (db, imageId, commentId) =>
  db.get('SELECT c.user_id AS author_id, i.user_id AS photo_owner_id FROM comments c JOIN images i ON i.id = c.image_id WHERE c.id = ? AND c.image_id = ?', commentId, imageId);

export const deleteComment = (db, imageId, commentId) =>
  db.run('DELETE FROM comments WHERE id = ? AND image_id = ?', commentId, imageId);

export const like = (db, userId, imageId) => db.run('INSERT OR IGNORE INTO likes (user_id, image_id) VALUES (?, ?)', userId, imageId);
export const unlike = (db, userId, imageId) => db.run('DELETE FROM likes WHERE user_id = ? AND image_id = ?', userId, imageId);

export const addComment = (db, userId, imageId, body) =>
  Number(db.run('INSERT INTO comments (user_id, image_id, body) VALUES (?, ?, ?)', userId, imageId, body).lastInsertRowid);

export const authorOf = (db, imageId) =>
  db.get('SELECT u.id, u.username, u.email, u.notify_comments, u.verified FROM images i JOIN users u ON u.id = i.user_id WHERE i.id = ?', imageId);
