import { can } from '../lib/settings';
import type { ActorRole, Entity, Settings } from '../lib/types';

export interface Actor { role: ActorRole; clerk: 'owner' | 'manager' | null; staffId: string | null; name: string }
export interface Rejection { op_id: string; code: 'invalid' | 'forbidden' | 'owner_required'; error: string; retry: boolean }

// Columns a client may send. Mirrors public.app_entity() in the database.
const columns: Record<Entity, string[]> = {
  staff: ['id', 'name', 'role', 'pin_hash', 'color', 'active', 'sort', 'deleted'],
  area: ['id', 'name', 'position', 'width', 'depth', 'floor', 'deleted'],
  fixture: ['id', 'area_id', 'kind', 'label', 'x', 'y', 'w', 'h', 'angle', 'seats', 'color', 'deleted'],
  category: ['id', 'name', 'position', 'station', 'color', 'deleted'],
  item: ['id', 'category_id', 'name', 'short_code', 'description', 'price', 'tax_rate', 'diet', 'available', 'options', 'position', 'station', 'image', 'deleted'],
  order: ['id', 'number', 'table_id', 'table_label', 'type', 'status', 'guests', 'staff_id', 'staff_name', 'note', 'customer_name', 'customer_phone', 'opened_at', 'bill_requested_at', 'closed_at', 'device_id', 'deleted'],
  order_item: ['id', 'order_id', 'item_id', 'name', 'qty', 'unit_price', 'tax_rate', 'options', 'note', 'status', 'station', 'kot_id', 'added_at', 'sent_at', 'started_at', 'ready_at', 'served_at', 'void_reason', 'staff_id', 'deleted'],
  kot: ['id', 'order_id', 'number', 'table_label', 'staff_name', 'sent_at', 'deleted'],
  bill: ['id', 'order_id', 'number', 'status', 'table_label', 'customer_name', 'customer_phone', 'lines', 'taxes', 'subtotal', 'discount', 'discount_reason', 'service_charge', 'tax', 'round_off', 'total', 'payments', 'issued_at', 'paid_at', 'created_by', 'created_by_name', 'settled_by_name', 'void_reason', 'printed', 'device_id', 'deleted'],
  audit: ['id', 'actor_id', 'actor_name', 'action', 'entity', 'entity_id', 'detail', 'at'],
  guest_request: ['id', 'status', 'handled_by', 'handled_name', 'handled_at', 'order_id', 'item_ids'],
};
export const entityList = Object.keys(columns) as Entity[];

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const jsonSize = (v: unknown) => JSON.stringify(v).length;

/** Shape check before the database sees anything: known columns, bounded sizes, sane types. */
export function validateRow(entity: Entity, row: unknown): string | null {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return 'row must be an object';
  const r = row as Record<string, unknown>;
  if (typeof r.id !== 'string' || !uuid.test(r.id)) return 'row id must be a UUID';
  const allowed = columns[entity];
  for (const [key, value] of Object.entries(r)) {
    if (!allowed.includes(key)) return `unknown field ${key}`;
    if (value === null) continue;
    if (typeof value === 'string' && value.length > 2000) return `${key} is too long`;
    if (typeof value === 'number' && !Number.isFinite(value)) return `${key} must be a number`;
    if (typeof value === 'object' && jsonSize(value) > 40_000) return `${key} is too large`;
    if (key.endsWith('_id') && key !== 'device_id' && typeof value === 'string' && value && !uuid.test(value)) return `${key} must be a UUID`;
  }
  return null;
}

const only = (row: Record<string, unknown>, keys: string[]) => Object.keys(row).every((k) => keys.includes(k));

/**
 * Decides whether an actor may apply one operation. Staff identity on a paired device comes from a PIN
 * checked on that device, so service permissions here are a policy guard; configuration changes
 * (menu, floor, staff, prices) additionally require a verified owner/manager Clerk session.
 */
export function authorize(entity: Entity, row: Record<string, unknown>, actor: Actor, settings: Settings): Omit<Rejection, 'op_id'> | null {
  const role = actor.role;
  const deny = (error: string) => ({ code: 'forbidden' as const, error, retry: false });
  const needOwner = (error: string) => ({ code: 'owner_required' as const, error, retry: true });
  const managerMay = (flag: keyof Settings['manager']) => actor.clerk === 'owner' || (actor.clerk === 'manager' && settings.manager[flag]);

  switch (entity) {
    case 'audit':
      return null;
    case 'staff':
      return managerMay('staff') ? null : needOwner('Only the owner can change staff and PINs.');
    case 'area':
    case 'fixture':
      return managerMay('floor') ? null : needOwner('Only the owner can change the floor plan.');
    case 'category':
      return managerMay('menu') ? null : needOwner('Only the owner can change the menu.');
    case 'item':
      if (managerMay('menu')) return null;
      if (only(row, ['id', 'available']) && can(settings, role, 'markUnavailable')) return null;
      return needOwner('Only the owner can change the menu.');
    case 'order':
      if (can(settings, role, 'takeOrders') || can(settings, role, 'generateBill') || can(settings, role, 'settleBill')) {
        if (row.status === 'void' && !can(settings, role, 'voidBill')) return deny('You cannot cancel orders.');
        return null;
      }
      return deny('This role cannot change orders.');
    case 'order_item': {
      if (role === 'kitchen') {
        if (!can(settings, role, 'kitchenView')) return deny('Kitchen display is turned off.');
        if (!only(row, ['id', 'status', 'started_at', 'ready_at'])) return deny('Kitchen can only update preparation status.');
        if (row.status !== undefined && !['preparing', 'ready'].includes(String(row.status))) return deny('Kitchen can only mark items preparing or ready.');
        return null;
      }
      if (row.status === 'void' && !can(settings, role, 'voidItem')) return deny('You cannot void items that were sent to the kitchen.');
      if (row.status === 'served' && !can(settings, role, 'markServed') && !can(settings, role, 'takeOrders')) return deny('You cannot mark items served.');
      if (can(settings, role, 'takeOrders') || can(settings, role, 'kitchenView')) return null;
      return deny('This role cannot change order items.');
    }
    case 'guest_request':
      // Guests create requests through the public endpoint; devices only mark them handled.
      if (row.status !== undefined && !['accepted', 'declined', 'done'].includes(String(row.status))) return deny('A guest request can only be accepted, declined or closed.');
      return can(settings, role, 'takeOrders') || can(settings, role, 'generateBill') ? null : deny('This role cannot answer guest requests.');
    case 'kot':
      return can(settings, role, 'sendKot') ? null : deny('You cannot send orders to the kitchen.');
    case 'bill': {
      if (row.status === 'void') return can(settings, role, 'voidBill') ? null : deny('You cannot void bills.');
      if (row.status === 'paid' || row.payments !== undefined) return can(settings, role, 'settleBill') ? null : deny('You cannot settle payments.');
      if (typeof row.discount === 'number' && row.discount > 0 && !can(settings, role, 'applyDiscount')) return deny('You cannot apply discounts.');
      if (only(row, ['id', 'printed'])) return can(settings, role, 'generateBill') || can(settings, role, 'reprintBill') ? null : deny('You cannot print bills.');
      return can(settings, role, 'generateBill') ? null : deny('The owner has not allowed this role to generate bills.');
    }
  }
}
