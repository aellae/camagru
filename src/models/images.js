export const createImage = (db, { userId, filename, headline = null, kind = 'photo' }) =>
  Number(db.run('INSERT INTO images (user_id, filename, headline, kind) VALUES (?, ?, ?, ?)', userId, filename, headline, kind).lastInsertRowid);

// Only the owner can change a headline. Returns true when a row was updated.
export const setHeadline = (db, id, userId, headline) =>
  db.run('UPDATE images SET headline = ? WHERE id = ? AND user_id = ?', headline, id, userId).changes > 0;

export const findByFilename = (db, filename) => db.get('SELECT * FROM images WHERE filename = ?', filename);

// Newest first. Used by the studio sidebar.
export const listForUser = (db, userId, limit = 100) =>
  db.all('SELECT id, filename, headline, kind, created_at FROM images WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?', userId, limit);

export const countForUser = (db, userId) => db.get('SELECT COUNT(*) AS n FROM images WHERE user_id = ?', userId).n;

// Deletes a photograph only if it belongs to `userId`. Returns its filename, or null when
// there was nothing to delete (missing, or somebody else's). Likes and comments cascade.
export function deleteOwned(db, id, userId) {
  return db.transaction(() => {
    const row = db.get('SELECT filename FROM images WHERE id = ? AND user_id = ?', id, userId);
    if (!row) return null;
    db.run('DELETE FROM images WHERE id = ? AND user_id = ?', id, userId);
    return row.filename;
  });
}
