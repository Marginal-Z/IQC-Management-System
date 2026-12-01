import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Store, id, now } from './db.js';
import type { InspectionItem, User, Permission } from '../shared/domain.js';
export class ApiError extends Error {
  constructor(public status: number, public code: string, public data: unknown = null) { super(code); }
}
export function fail(status: number, code: string, data?: unknown): never { throw new ApiError(status, code, data); }
export const text = z.string().trim().min(1).max(300);
export const optionalText = z.string().trim().max(2000).default('');
export const nullableId = z.string().min(1).nullable().default(null);
const itemSchema = z.object({ id: text, name: text, method: optionalText, type: z.enum(['quantitative', 'qualitative']), lower: z.number().finite().nullable(), upper: z.number().finite().nullable(), unit: optionalText, photoRequired: z.boolean() }).refine(v => v.type !== 'quantitative' || ((v.lower !== null || v.upper !== null) && (v.lower === null || v.upper === null || v.lower <= v.upper)), { message: 'error.limits' });
export const schemas = {
  suppliers: z.object({ code: text, name: text, contact: optionalText, phone: optionalText, active: z.boolean().default(true) }),
  materials: z.object({ code: text, description: text, category: optionalText, specification: optionalText, unit: text.default('pcs'), supplierId: nullableId, templateId: nullableId, active: z.boolean().default(true) }),
  templates: z.object({ name: text, category: optionalText, sampling: z.enum(['all', 'fixed', 'ratio']), sampleValue: z.number().positive().max(1000000), active: z.boolean().default(true), items: z.array(itemSchema).min(1).max(100) }).refine(v => new Set(v.items.map(i => i.id)).size === v.items.length && (v.sampling !== 'ratio' || v.sampleValue <= 100), { message: 'error.template' }),
  'label-rules': z.object({ name: text, supplierId: nullableId, barcodeType: text.default('any'), format: z.enum(['delimited', 'json']), delimiter: z.string().min(1).max(5).default('|'), mapping: z.record(z.string(), z.union([z.string(), z.number().int().min(0).max(50)])), active: z.boolean().default(true) }),
  dictionaries: z.object({ type: z.enum(['failure', 'disposition']), name: text, description: optionalText, active: z.boolean().default(true) }),
  departments: z.object({ name: text, parentId: nullableId, manager: optionalText })
};
export const tableNames: Record<string, string> = { 'label-rules': 'label_rules' };
export const snake = (s: string) => s.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`);
export function camelRow(row: any): any {
  if (!row) return null;
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [key.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), ['items','mapping','permissions'].includes(key) && typeof value === 'string' ? JSON.parse(value) : key === 'active' ? !!value : value]));
}
export function ensure(user: User, permission: Permission) { if (!user.permissions.includes(permission)) fail(403, 'error.forbidden'); }
export function audit(s: Store, actorId: string | null, action: string, objectId: string, before: unknown, after: unknown, terminal = 'web') {
  s.run('INSERT INTO audit (actor_id,action,object_id,before_json,after_json,terminal,created_at) VALUES (?,?,?,?,?,?,?)', actorId, action, objectId, before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after), terminal.slice(0,100), now());
}
export function mutate<T>(s: Store, user: User, key: unknown, route: string, body: unknown, fn: () => T): T {
  if (typeof key !== 'string' || key.length < 8 || key.length > 160) fail(400, 'error.idempotencyRequired');
  const requestHash = createHash('sha256').update(JSON.stringify({ route, body })).digest('hex');
  return s.transaction(() => {
    const cached = s.get('SELECT * FROM idempotency WHERE user_id=? AND key=?', user.id, key);
    if (cached) { if (cached.request_hash !== requestHash) fail(409, 'error.idempotencyConflict'); return JSON.parse(cached.response_json); }
    const result = fn();
    s.run('INSERT INTO idempotency VALUES (?,?,?,?,?,?)', user.id, key, route, requestHash, JSON.stringify(result), now());
    return result;
  });
}
export function notify(s: Store, userIds: string[], eventKey: string, type: string, orderId: string) {
  for (const userId of new Set(userIds)) s.run('INSERT OR IGNORE INTO notifications VALUES (?,?,?,?,?,?,?)', id(), userId, eventKey, type, orderId, null, now());
}
export function usersWith(s: Store, permission: Permission) {
  return s.all('SELECT u.id,r.permissions FROM users u JOIN roles r ON r.id=u.role_id WHERE u.active=1').filter(u => JSON.parse(u.permissions).includes(permission)).map(u => u.id as string);
}
export function event(s: Store, orderId: string, type: string, actorId: string | null, detail: unknown) { const eventId = id(); s.run('INSERT INTO events VALUES (?,?,?,?,?,?)', eventId, orderId, type, actorId, JSON.stringify(detail), now()); return eventId; }
export const orderSelect = `SELECT o.*, r.material_id,r.supplier_id,r.batch,r.quantity,r.unit,r.delivery_no,r.po,r.note,r.received_by,r.received_at,m.code material_code,m.description,s.name supplier_name,u.name receiver_name,i.name inspector_name FROM orders o JOIN receipts r ON r.id=o.receipt_id JOIN materials m ON m.id=r.material_id JOIN suppliers s ON s.id=r.supplier_id JOIN users u ON u.id=r.received_by LEFT JOIN users i ON i.id=o.inspector_id`;
export function visible(user: User, row: any) {
  if (['orders.assign','master.manage','reports.read'].some(p => user.permissions.includes(p as Permission))) return true;
  if (user.permissions.includes('orders.inspect') || user.permissions.includes('orders.claim')) return row.inspector_id === user.id || (row.status === 'pending' && row.inspector_id === null);
  return row.received_by === user.id;
}
export function getOrder(s: Store, user: User, orderId: string): any {
  ensure(user, 'orders.read'); const row = s.get(`${orderSelect} WHERE o.id=?`, orderId);
  if (!row) fail(404, 'error.notFound'); if (!visible(user, row)) fail(403, 'error.forbidden'); return row;
}
export function mapOrder(s: Store, row: any) {
  const mapped = camelRow(row); mapped.items = JSON.parse(row.template_snapshot); delete mapped.templateSnapshot;
  mapped.overdue = row.status === 'pending' && Date.now() - Date.parse(row.created_at) >= s.settings().waitMinutes * 60000; return mapped;
}
export function attach(s: Store, user: User, attachmentIds: string[], receiptId: string | null, orderId: string) {
  for (const aid of attachmentIds) {
    const a = s.get('SELECT * FROM attachments WHERE id=?', aid);
    if (!a || a.owner_id !== user.id || a.receipt_id || a.order_id) fail(400, 'error.attachment');
    s.run('UPDATE attachments SET receipt_id=?,order_id=? WHERE id=?', receiptId, orderId, aid);
  }
}
export function createOrder(s: Store, receiptId: string, items: InspectionItem[], sampleSize: number, originalOrderId: string | null = null) {
  const orderId = id(), day = now().slice(0,10).replaceAll('-','');
  s.run('INSERT INTO sequences VALUES (?,1) ON CONFLICT(day) DO UPDATE SET value=value+1', day);
  const sequence = s.get('SELECT value FROM sequences WHERE day=?', day).value;
  const number = `IQC-${day}-${String(sequence).padStart(5, '0')}`;
  s.run('INSERT INTO orders (id,number,receipt_id,status,original_order_id,template_snapshot,sample_size,created_at) VALUES (?,?,?,?,?,?,?,?)', orderId, number, receiptId, 'pending', originalOrderId, JSON.stringify(items), sampleSize, now());
  return { id: orderId, number };
}
export function sweepReminders(s: Store) {
  s.transaction(() => {
    const settings = s.settings();
    for (const o of s.all("SELECT * FROM orders WHERE status='pending'")) {
      const age = (Date.now() - Date.parse(o.created_at)) / 60000;
      if (age >= settings.waitMinutes) notify(s, o.inspector_id ? [o.inspector_id] : usersWith(s, 'orders.claim'), `overdue:${o.id}`, 'overdue', o.id);
      if (age >= settings.escalateMinutes) notify(s, usersWith(s, 'orders.assign'), `escalation:${o.id}`, 'escalation', o.id);
    }
  });
}
