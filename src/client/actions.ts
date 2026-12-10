import { computeBill, type BillInput } from '../lib/billing';
import type { Bill, Entity, GuestRequest, Item, Order, OrderItem, OrderType, Payment } from '../lib/types';
import { getSession } from './session';
import { getState, itemsOf, nextNumber, now, openOrderForTable, settingsOf, uid, write } from './store';

type Change = [Entity, Record<string, unknown> & { id: string }];

function actor() {
  const s = getSession();
  if (!s.actor || !s.device) throw new Error('Sign in with your PIN first.');
  return { actor: s.actor, device: s.device };
}
const audit = (action: string, entity: string, entityId: string, detail: Record<string, unknown> = {}): Change => {
  const { actor: a } = actor();
  return ['audit', { id: uid(), actor_id: a.id ?? 'owner', actor_name: a.name, action, entity, entity_id: entityId, detail, at: now() }];
};
const commit = (changes: Change[]) => write(changes, { staffId: getSession().actor?.kind === 'staff' ? getSession().actor!.id : null });

// ---------------------------------------------------------------- orders

export async function openOrder(input: { tableId: string | null; tableLabel: string; type: OrderType; guests: number; customerName?: string; customerPhone?: string }) {
  const { actor: a, device } = actor();
  const order: Order = {
    id: uid(), number: await nextNumber('order', device.series, (device as { orderSeq?: number }).orderSeq), table_id: input.tableId, table_label: input.tableLabel,
    type: input.type, status: 'open', guests: input.guests, staff_id: a.id, staff_name: a.name, note: '',
    customer_name: input.customerName ?? '', customer_phone: input.customerPhone ?? '', opened_at: now(),
    bill_requested_at: null, closed_at: null, device_id: device.id, deleted: false,
  };
  await commit([['order', order as never]]);
  return order;
}

export async function addItem(order: Order, item: Item, options: { name: string; price: number }[] = [], qty = 1, note = '') {
  const { actor: a } = actor();
  const s = getState();
  const unit = item.price + options.reduce((x, o) => x + o.price, 0);
  // Merge into an unsent line with the same dish and options.
  const same = itemsOf(s, order.id).find((i) => i.status === 'pending' && i.item_id === item.id && i.note === note && JSON.stringify(i.options) === JSON.stringify(options));
  const settings = settingsOf(s);
  if (same) { await commit([['order_item', { id: same.id, qty: Math.min(999, same.qty + qty) }]]); if (settings.features.autoSendKot && settings.features.kitchenDisplay) await sendKot(order); return; }
  const category = s.category.get(item.category_id);
  const line: OrderItem = {
    id: uid(), order_id: order.id, item_id: item.id, name: item.name, qty, unit_price: unit,
    tax_rate: item.tax_rate || settings.tax.defaultRate, options, note, status: 'pending',
    station: item.station || category?.station || 'kitchen', kot_id: null, added_at: now(),
    sent_at: null, started_at: null, ready_at: null, served_at: null, void_reason: '', staff_id: a.id, deleted: false,
  };
  const changes: Change[] = [['order_item', line as never]];
  if (order.status === 'billing') changes.push(['order', { id: order.id, status: 'open', bill_requested_at: null }]);
  await commit(changes);
  // Optional: fire every item to the kitchen as soon as it is added.
  if (settings.features.autoSendKot && settings.features.kitchenDisplay) await sendKot(getState().order.get(order.id) ?? order);
}

export const setQty = (line: OrderItem, qty: number) =>
  qty <= 0 ? commit([['order_item', { id: line.id, deleted: true }]]) : commit([['order_item', { id: line.id, qty: Math.min(999, qty) }]]);
export const setLineNote = (line: OrderItem, note: string) => commit([['order_item', { id: line.id, note: note.slice(0, 300) }]]);
export const setOrderNote = (order: Order, note: string) => commit([['order', { id: order.id, note: note.slice(0, 500) }]]);
export const setGuests = (order: Order, guests: number) => commit([['order', { id: order.id, guests: Math.max(0, Math.min(200, guests)) }]]);

export async function sendKot(order: Order) {
  const { device } = actor();
  const s = getState();
  const lines = itemsOf(s, order.id).filter((i) => i.status === 'pending');
  if (!lines.length) return null;
  const kotId = uid();
  const at = now();
  const number = await nextNumber('kot', device.series, (device as { kotSeq?: number }).kotSeq);
  const changes: Change[] = [['kot', { id: kotId, order_id: order.id, number, table_label: order.table_label || (order.type === 'takeaway' ? 'Takeaway' : 'Delivery'), staff_name: actor().actor.name, sent_at: at, deleted: false }]];
  for (const l of lines) changes.push(['order_item', { id: l.id, status: 'sent', kot_id: kotId, sent_at: at }]);
  if (order.status === 'billing') changes.push(['order', { id: order.id, status: 'open', bill_requested_at: null }]);
  await commit(changes);
  return number;
}

export async function voidLine(line: OrderItem, reason: string) {
  await commit([['order_item', { id: line.id, status: 'void', void_reason: reason.slice(0, 200) }], audit('item.void', 'order_item', line.id, { name: line.name, qty: line.qty, reason })]);
}

export const kitchenStart = (lines: OrderItem[]) => commit(lines.filter((l) => l.status === 'sent').map((l) => ['order_item', { id: l.id, status: 'preparing', started_at: now() }] as Change));
export const kitchenReady = (lines: OrderItem[]) => commit(lines.filter((l) => l.status === 'sent' || l.status === 'preparing').map((l) => ['order_item', { id: l.id, status: 'ready', ready_at: now(), ...(l.started_at ? {} : { started_at: now() }) }] as Change));
export const markServed = (lines: OrderItem[]) => commit(lines.filter((l) => ['sent', 'preparing', 'ready'].includes(l.status)).map((l) => ['order_item', { id: l.id, status: 'served', served_at: now() }] as Change));

export const requestBill = (order: Order) => commit([['order', { id: order.id, status: 'billing', bill_requested_at: now() }]]);

export async function moveOrder(order: Order, tableId: string, tableLabel: string) {
  await commit([['order', { id: order.id, table_id: tableId, table_label: tableLabel }], audit('order.move', 'order', order.id, { from: order.table_label, to: tableLabel })]);
}

export async function voidOrder(order: Order, reason: string) {
  const s = getState();
  const changes: Change[] = [['order', { id: order.id, status: 'void', closed_at: now(), note: (order.note ? order.note + ' · ' : '') + 'Cancelled: ' + reason }]];
  for (const l of itemsOf(s, order.id)) if (l.status !== 'void') changes.push(['order_item', l.status === 'pending' ? { id: l.id, deleted: true } : { id: l.id, status: 'void', void_reason: reason }]);
  changes.push(audit('order.void', 'order', order.id, { reason, table: order.table_label }));
  await commit(changes);
}

// ---------------------------------------------------------------- guest requests (table QR)

/**
 * The waiter confirms a guest's order: the dishes join the table's order (opened if needed) and go to
 * the kitchen at once. Prices come from the request, which the server priced from the live menu.
 */
export async function acceptGuestOrder(req: GuestRequest) {
  const { actor: a, device } = actor();
  const s = getState();
  const settings = settingsOf(s);
  let order = req.table_id ? openOrderForTable(s, req.table_id) : undefined;
  const changes: Change[] = [];
  if (!order) {
    order = {
      id: uid(), number: await nextNumber('order', device.series, (device as { orderSeq?: number }).orderSeq), table_id: req.table_id, table_label: req.table_label,
      type: 'dine_in', status: 'open', guests: 0, staff_id: a.id, staff_name: a.name, note: '', customer_name: '', customer_phone: '',
      opened_at: now(), bill_requested_at: null, closed_at: null, device_id: device.id, deleted: false,
    };
    changes.push(['order', order as never]);
  } else if (order.status === 'billing') changes.push(['order', { id: order.id, status: 'open', bill_requested_at: null }]);
  const at = now();
  const kitchen = settings.features.kitchenDisplay;
  const kotId = kitchen ? uid() : null;
  if (kotId) changes.push(['kot', { id: kotId, order_id: order.id, number: await nextNumber('kot', device.series, (device as { kotSeq?: number }).kotSeq), table_label: req.table_label, staff_name: a.name, sent_at: at, deleted: false }]);
  const ids: string[] = [];
  for (const l of req.lines) {
    const item = l.item_id ? s.item.get(l.item_id) : undefined;
    const station = item?.station || (item && s.category.get(item.category_id)?.station) || 'kitchen';
    const line: OrderItem = {
      id: uid(), order_id: order.id, item_id: l.item_id, name: l.name, qty: l.qty, unit_price: l.unit_price,
      tax_rate: item?.tax_rate || settings.tax.defaultRate, options: l.options, note: l.note, status: kotId ? 'sent' : 'pending',
      station, kot_id: kotId, added_at: at, sent_at: kotId ? at : null, started_at: null, ready_at: null, served_at: null, void_reason: '', staff_id: a.id, deleted: false,
    };
    ids.push(line.id);
    changes.push(['order_item', line as never]);
  }
  if (req.note) changes.push(['order', { id: order.id, note: ((order.note ? order.note + ' · ' : '') + 'Guest: ' + req.note).slice(0, 500) }]);
  changes.push(['guest_request', { id: req.id, status: 'accepted', handled_by: a.id, handled_name: a.name, handled_at: at, order_id: order.id, item_ids: ids }]);
  changes.push(audit('guest.accept', 'guest_request', req.id, { table: req.table_label, total: req.total }));
  await commit(changes);
  return order.id;
}

/** Answers a call or bill request, or declines an order the guest did not mean to send. */
export async function closeGuestRequest(req: GuestRequest, status: 'done' | 'declined') {
  const { actor: a } = actor();
  const changes: Change[] = [['guest_request', { id: req.id, status, handled_by: a.id, handled_name: a.name, handled_at: now() }]];
  if (status === 'declined') changes.push(audit('guest.decline', 'guest_request', req.id, { table: req.table_label, kind: req.kind }));
  await commit(changes);
}

// ---------------------------------------------------------------- bills

/** Generates (or regenerates) the open bill for an order. A settled bill is never changed. */
export async function generateBill(order: Order, input: BillInput & { discountReason?: string }) {
  const { actor: a, device } = actor();
  const s = getState();
  const settings = settingsOf(s);
  const totals = computeBill(itemsOf(s, order.id), settings, input);
  const existing = [...s.bill.values()].find((b) => b.order_id === order.id && b.status === 'open' && !b.deleted);
  const bill: Partial<Bill> & { id: string } = {
    id: existing?.id ?? uid(),
    ...(existing ? {} : { order_id: order.id, number: await nextNumber('bill', device.series, device.billSeq), issued_at: now(), created_by: a.id, created_by_name: a.name, device_id: device.id, status: 'open', payments: [], printed: 0, deleted: false }),
    table_label: order.table_label || (order.type === 'takeaway' ? 'Takeaway' : order.type === 'delivery' ? 'Delivery' : ''),
    customer_name: order.customer_name, customer_phone: order.customer_phone,
    lines: totals.lines, taxes: totals.taxes, subtotal: totals.subtotal, discount: totals.discount,
    discount_reason: totals.discount ? (input.discountReason ?? '').slice(0, 120) : '',
    service_charge: totals.service_charge, tax: totals.tax, round_off: totals.round_off, total: totals.total,
  };
  const changes: Change[] = [['bill', bill as never]];
  if (order.status === 'open') changes.push(['order', { id: order.id, status: 'billing', bill_requested_at: order.bill_requested_at ?? now() }]);
  if (totals.discount) changes.push(audit('bill.discount', 'bill', bill.id, { amount: totals.discount, reason: input.discountReason ?? '' }));
  await commit(changes);
  return bill.id;
}

export async function settleBill(bill: Bill, payments: Omit<Payment, 'at'>[]) {
  const { actor: a } = actor();
  const at = now();
  const s = getState();
  const order = s.order.get(bill.order_id);
  const changes: Change[] = [['bill', { id: bill.id, status: 'paid', payments: payments.map((p) => ({ ...p, at })), paid_at: at, settled_by_name: a.name }]];
  if (order) {
    changes.push(['order', { id: order.id, status: 'closed', closed_at: at }]);
    for (const l of itemsOf(s, order.id)) if (['sent', 'preparing', 'ready'].includes(l.status)) changes.push(['order_item', { id: l.id, status: 'served', served_at: at }]);
  }
  await commit(changes);
}

export async function voidBill(bill: Bill, reason: string) {
  const s = getState();
  const order = s.order.get(bill.order_id);
  const changes: Change[] = [['bill', { id: bill.id, status: 'void', void_reason: reason.slice(0, 200) }], audit('bill.void', 'bill', bill.id, { number: bill.number, total: bill.total, reason })];
  if (order && order.status !== 'open') changes.push(['order', { id: order.id, status: 'open', closed_at: null, bill_requested_at: null }]);
  await commit(changes);
}

export const markPrinted = (bill: Bill) => commit([['bill', { id: bill.id, printed: (bill.printed ?? 0) + 1 }]]);

// ---------------------------------------------------------------- configuration

export const saveRow = (entity: Entity, row: Record<string, unknown> & { id: string }) => commit([[entity, row]]);
export const saveRows = (rows: Change[]) => commit(rows);
export const setAvailability = (item: Item, available: boolean) => commit([['item', { id: item.id, available }]]);
