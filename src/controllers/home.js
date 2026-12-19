import { sendJson } from '../core/http.js';

export const health = ({ res, db }) => {
  db.get('SELECT 1');
  sendJson(res, 200, { ok: true });
};
