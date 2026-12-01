import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { roleDefaults } from '../shared/domain.js';
export const now = () => new Date().toISOString();
export const id = () => randomUUID();
export function passwordHash(password: string) { const salt = randomBytes(16).toString('hex'); return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`; }
export function passwordMatches(password: string, hash: string) { const [salt, value] = hash.split(':'); const input = scryptSync(password, salt, 64); return input.length === Buffer.from(value, 'hex').length && timingSafeEqual(input, Buffer.from(value, 'hex')); }
export class Store {
  db: DatabaseSync;
  constructor(public directory: string) {
    mkdirSync(directory, { recursive: true });
    mkdirSync(join(directory, 'uploads'), { recursive: true });
    this.db = new DatabaseSync(join(directory, 'iqc.sqlite'));
    this.db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
    this.db.exec('CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
    const migrations = resolve('server/migrations');
    for (const name of readdirSync(migrations).filter(n => n.endsWith('.sql')).sort()) {
      if (!this.get('SELECT name FROM migrations WHERE name=?', name)) this.transaction(() => {
        this.db.exec(readFileSync(join(migrations, name), 'utf8'));
        this.run('INSERT INTO migrations VALUES (?,?)', name, now());
      });
    }
    if (!this.get('SELECT id FROM roles LIMIT 1')) this.transaction(() => {
      for (const [code, permissions] of Object.entries(roleDefaults)) this.run('INSERT INTO roles VALUES (?,?,?,?)', code, code, `role.${code}`, JSON.stringify(permissions));
      this.run('INSERT INTO settings VALUES (?,?)', 'system', JSON.stringify({ timezone: 'Asia/Bangkok', waitMinutes: 120, escalateMinutes: 240, deliveryRequired: false, confirmSubmission: false, retentionDays: null }));
    });
  }
  get(sql: string, ...args: any[]): any { return this.db.prepare(sql).get(...args); }
  all(sql: string, ...args: any[]): any[] { return this.db.prepare(sql).all(...args); }
  run(sql: string, ...args: any[]) { return this.db.prepare(sql).run(...args); }
  transaction<T>(fn: () => T): T { this.db.exec('BEGIN IMMEDIATE'); try { const result = fn(); this.db.exec('COMMIT'); return result; } catch (e) { this.db.exec('ROLLBACK'); throw e; } }
  settings() { return JSON.parse(this.get("SELECT value FROM settings WHERE key='system'").value); }
  createUser(username: string, name: string, password: string, roleId = 'admin', departmentId: string | null = null) {
    const userId = id(); this.run('INSERT INTO users (id,username,name,password_hash,role_id,department_id,created_at) VALUES (?,?,?,?,?,?,?)', userId, username, name, passwordHash(password), roleId, departmentId, now()); return userId;
  }
  close() { this.db.close(); }
}
