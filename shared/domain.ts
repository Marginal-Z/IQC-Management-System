export const statuses = ['pending', 'inspecting', 'passed', 'failed', 'awaiting_approval', 'concession', 'closed'] as const;
export type OrderStatus = typeof statuses[number];
export const permissions = [
  'orders.read', 'receipts.create', 'orders.dispose', 'orders.claim', 'orders.inspect',
  'orders.assign', 'approvals.review', 'orders.reinspect', 'orders.correct',
  'reports.read', 'master.manage', 'users.manage', 'settings.manage', 'audit.read'
] as const;
export type Permission = typeof permissions[number];
export const roleDefaults: Record<string, Permission[]> = {
  warehouse: ['orders.read', 'receipts.create', 'orders.dispose'],
  inspector: ['orders.read', 'orders.claim', 'orders.inspect'],
  supervisor: ['orders.read', 'orders.claim', 'orders.inspect', 'orders.assign', 'approvals.review', 'orders.reinspect', 'orders.correct', 'reports.read'],
  admin: ['orders.read', 'reports.read', 'master.manage', 'users.manage', 'settings.manage', 'audit.read']
};
export interface InspectionItem {
  id: string; name: string; method: string; type: 'quantitative' | 'qualitative';
  lower: number | null; upper: number | null; unit: string; photoRequired: boolean;
}
export interface User {
  id: string; username: string; name: string; roleId: string; roleCode: string;
  departmentId: string | null; permissions: Permission[];
}
export interface InspectionOrder {
  id: string; number: string; status: OrderStatus; verdict: string | null;
  materialId: string; materialCode: string; description: string; supplierId: string;
  supplierName: string; batch: string; quantity: number; unit: string; deliveryNo: string;
  po: string; note: string; receivedBy: string; receiverName: string; receivedAt: string;
  inspectorId: string | null; inspectorName: string | null; claimedAt: string | null;
  decidedAt: string | null; closedAt: string | null; disposition: string | null;
  reason: string | null; originalOrderId: string | null; sampleSize: number;
  overdue: boolean; items: InspectionItem[];
}
export interface Result { itemId: string; value: string; verdict: 'passed' | 'failed'; attachmentIds: string[] }
