import { createHash, randomBytes } from 'node:crypto';
import { Store, now, id, passwordMatches } from './db.js';
import { fail, audit } from './service.js';
import type { User } from '../shared/domain.js';
export const hashToken = (value: string) => createHash('sha256').update(value).digest('hex');
export function userFromRow(row: any): User { return { id: row.id, username: row.username, name: row.name, roleId: row.role_id, roleCode: row.role_code, departmentId: row.department_id, permissions: JSON.parse(row.permissions) }; }
const userSelect = 'SELECT u.*,r.code role_code,r.permissions FROM users u JOIN roles r ON r.id=u.role_id';
export function authenticate(s: Store, token: string) {
  const row = s.get(`${userSelect} JOIN sessions t ON t.user_id=u.id WHERE t.access_hash=? AND t.expires_at>? AND u.active=1`, hashToken(token), now());
  if (!row) fail(401, 'error.unauthorized'); return userFromRow(row);
}
export function issue(s: Store, userId: string, sessionId = id()) {
  const accessToken = randomBytes(32).toString('base64url'), refreshToken = randomBytes(48).toString('base64url');
  const expiresAt = new Date(Date.now() + 15*60000).toISOString(), refreshExpiresAt = new Date(Date.now() + 7*86400000).toISOString();
  s.run('INSERT OR REPLACE INTO sessions VALUES (?,?,?,?,?,?)', sessionId, userId, hashToken(accessToken), hashToken(refreshToken), expiresAt, refreshExpiresAt);
  return { accessToken, refreshToken, expiresAt, user: userFromRow(s.get(`${userSelect} WHERE u.id=?`, userId)) };
}
export function login(s: Store, username: string, password: string) {
  const row = s.get(`${userSelect} WHERE u.username=? AND u.active=1`, username);
  // Run scrypt even for nonexistent usernames to keep login timing comparable.
  const fallback = '00000000000000000000000000000000:' + '00'.repeat(64);
  const match = passwordMatches(password, row?.password_hash ?? fallback);
  if (!row || !match) fail(401, 'error.credentials');
  return s.transaction(() => { const tokens = issue(s, row.id); audit(s, row.id, 'login', row.id, null, null); return tokens; });
}
export function refresh(s: Store, token: string) {
  return s.transaction(() => {
    const session = s.get('SELECT t.* FROM sessions t JOIN users u ON u.id=t.user_id WHERE refresh_hash=? AND refresh_expires_at>? AND u.active=1', hashToken(token), now());
    if (!session) fail(401, 'error.unauthorized');
    return issue(s, session.user_id, session.id);
  });
}
