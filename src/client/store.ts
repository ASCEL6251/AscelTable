import { useSyncExternalStore, useRef } from 'react';
import { db, entityStore, getMeta, setMeta, stores, type OutboxEntry, type Store } from './db';
import { normalizeSettings } from '../lib/settings';
import type { Area, Bill, Category, Entity, Fixture, GuestRequest, Item, Kot, Order, OrderItem, Restaurant, Staff } from '../lib/types';

export const uid = () => crypto.randomUUID();
export const now = () => new Date().toISOString();

export interface State {
  restaurant: Restaurant | null;
  staff: Map<string, Staff>; area: Map<string, Area>; fixture: Map<string, Fixture>; category: Map<string, Category>; item: Map<string, Item>;
  order: Map<string, Order>; order_item: Map<string, OrderItem>; kot: Map<string, Kot>; bill: Map<string, Bill>; guest_request: Map<string, GuestRequest>;
}
type Rows = { staff: Staff; area: Area; fixture: Fixture; category: Category; item: Item; order: Order; order_item: OrderItem; kot: Kot; bill: Bill; guest_request: GuestRequest };

const empty = (): State => ({ restaurant: null, staff: new Map(), area: new Map(), fixture: new Map(), category: new Map(), item: new Map(), order: new Map(), order_item: new Map(), kot: new Map(), bill: new Map(), guest_request: new Map() });

let state: State = empty();
let version = 0;
const listeners = new Set<() => void>();
let onWrite: () => void = () => undefined;
// Linked demo devices: other screens in this browser that should see every local change at once.
type PeerRow = { e: string; d: Record<string, unknown> };
let peer: ((rows: PeerRow[]) => void) | null = null;
export const setPeer = (fn: ((rows: PeerRow[]) => void) | null) => { peer = fn; };
// Local edits not yet acknowledged by the server, keyed "entity:id"; re-applied over pulled rows.
const pending = new Map<string, Record<string, unknown>>();

function emit() {
  version++;
  state = { ...state };
  for (const l of listeners) l();
}
export const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };
export const getState = () => state;
export const setWriteHook = (fn: () => void) => { onWrite = fn; };

/** React hook: re-renders when the selected slice changes (shallow compare for arrays). */
export function useData<T>(select: (s: State) => T): T {
  // Recomputes when the store changes or the selector changes (selectors often close over props).
  const cache = useRef<{ v: number; select: (s: State) => T; value: T } | null>(null);
  return useSyncExternalStore(subscribe, () => {
    if (cache.current && cache.current.v === version && cache.current.select === select) return cache.current.value;
    const next = select(state);
    const prev = cache.current?.value;
    if (prev !== undefined && shallowEqual(prev, next)) { cache.current = { v: version, select, value: prev }; return prev; }
    cache.current = { v: version, select, value: next };
    return next;
  }, () => select(state));
}
function shallowEqual(a: unknown, b: unknown) {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
  return false;
}

export async function loadState() {
  const database = await db();
  const next = empty();
  for (const s of stores) {
    const rows = await database.getAll(s);
    if (s === 'restaurant') { next.restaurant = rows[0] ? { ...rows[0], settings: normalizeSettings(rows[0].settings) } : null; continue; }
    const map = next[s] as Map<string, unknown>;
    for (const r of rows) map.set(r.id, r);
  }
  pending.clear();
  for (const entry of (await database.getAll('outbox')) as OutboxEntry[]) {
    const key = entry.entity + ':' + entry.row.id;
    pending.set(key, { ...(pending.get(key) ?? {}), ...entry.row });
  }
  state = next;
  emit();
  void prune();
}

/** Keeps the local database small: finished service older than a week is dropped (it stays on the server). */
async function prune() {
  const cutoff = Date.now() - 7 * 864e5;
  const database = await db();
  const tx = database.transaction(['order', 'order_item', 'kot', 'bill'], 'readwrite');
  const oldOrders = [...state.order.values()].filter((o) => (o.status === 'closed' || o.status === 'void' || o.deleted) && Date.parse(o.closed_at ?? o.opened_at) < cutoff);
  if (!oldOrders.length) return;
  const ids = new Set(oldOrders.map((o) => o.id));
  for (const o of oldOrders) { void tx.objectStore('order').delete(o.id); state.order.delete(o.id); }
  for (const i of state.order_item.values()) if (ids.has(i.order_id)) { void tx.objectStore('order_item').delete(i.id); state.order_item.delete(i.id); }
  for (const k of state.kot.values()) if (ids.has(k.order_id)) { void tx.objectStore('kot').delete(k.id); state.kot.delete(k.id); }
  for (const b of state.bill.values()) if (ids.has(b.order_id) && b.status !== 'open') { void tx.objectStore('bill').delete(b.id); state.bill.delete(b.id); }
  await tx.done;
  emit();
}

export interface WriteOptions { staffId: string | null }

/**
 * Applies local changes. Each change is (entity, patch-with-id). New rows must contain all fields.
 * The full merged row is stored locally; only the patch is queued for upload.
 */
export async function write(changes: [Entity, Record<string, unknown> & { id: string }][], opts: WriteOptions) {
  const database = await db();
  const names = [...new Set(changes.map(([e]) => entityStore(e)).filter(Boolean))] as Store[];
  const tx = database.transaction([...names, 'outbox'], 'readwrite');
  const at = now();
  const shared: PeerRow[] = [];
  for (const [entity, patch] of changes) {
    const storeName = entityStore(entity);
    if (storeName && storeName !== 'restaurant') {
      const map = state[storeName] as unknown as Map<string, Record<string, unknown>>;
      const merged = { ...(map.get(patch.id) ?? {}), ...patch, updated_at: at };
      map.set(patch.id, merged);
      void tx.objectStore(storeName).put(merged);
      if (peer) shared.push({ e: storeName, d: merged });
      const key = entity + ':' + patch.id;
      pending.set(key, { ...(pending.get(key) ?? {}), ...patch });
    }
    const entry: OutboxEntry = { op_id: uid(), entity, row: patch, at, staff_id: opts.staffId, attempts: 0 };
    void tx.objectStore('outbox').add(entry);
  }
  await tx.done;
  emit();
  onWrite();
  if (peer && shared.length) peer(shared);
}

/** Rows another linked demo screen just wrote (it already saved them to the shared local database). */
export function applyPeerRows(rows: PeerRow[]) {
  for (const { e, d } of rows) {
    if (!(stores as readonly string[]).includes(e) || e === 'restaurant') continue;
    (state[e as Exclude<Store, 'restaurant'>] as Map<string, unknown>).set(d.id as string, d);
  }
  emit();
}

/** Server rows win, except for fields this device changed and has not uploaded yet. */
export async function applyServerRows(rows: { e: string; d: Record<string, unknown> }[]) {
  if (!rows.length) return;
  const database = await db();
  const tx = database.transaction([...stores], 'readwrite');
  for (const { e, d } of rows) {
    if (e === 'restaurant') {
      const r = { ...d, settings: normalizeSettings(d.settings) } as unknown as Restaurant;
      state.restaurant = r;
      void tx.objectStore('restaurant').put(r);
      continue;
    }
    if (!(stores as readonly string[]).includes(e)) continue;
    const s = e as Exclude<Store, 'restaurant'>;
    const local = pending.get(e + ':' + d.id);
    const merged = local ? { ...d, ...local } : d;
    (state[s] as Map<string, unknown>).set(d.id as string, merged);
    void tx.objectStore(s).put(merged);
  }
  await tx.done;
  emit();
}

export async function replaceRows(entity: Entity, ids: string[], rows: Record<string, unknown>[]) {
  const s = entityStore(entity);
  if (!s || s === 'restaurant') return;
  const database = await db();
  const map = state[s] as Map<string, unknown>;
  const found = new Set(rows.map((r) => r.id as string));
  for (const id of ids) {
    pending.delete(entity + ':' + id);
    if (!found.has(id)) { map.delete(id); await database.delete(s, id); }
  }
  for (const r of rows) { map.set(r.id as string, r); await database.put(s, r); }
  emit();
}

export async function outbox(): Promise<OutboxEntry[]> { return (await db()).getAll('outbox'); }
export async function removeOutbox(seqs: number[], acknowledged: OutboxEntry[]) {
  const database = await db();
  const tx = database.transaction('outbox', 'readwrite');
  for (const s of seqs) void tx.store.delete(s);
  await tx.done;
  // Recompute pending patches from what is still queued.
  const rest = await database.getAll('outbox') as OutboxEntry[];
  const touched = new Set(acknowledged.map((a) => a.entity + ':' + a.row.id));
  for (const k of touched) pending.delete(k);
  for (const entry of rest) {
    const key = entry.entity + ':' + entry.row.id;
    if (touched.has(key)) pending.set(key, { ...(pending.get(key) ?? {}), ...entry.row });
  }
}
export async function markHeld(entries: OutboxEntry[], reason: string) {
  const database = await db();
  const tx = database.transaction('outbox', 'readwrite');
  for (const e of entries) void tx.store.put({ ...e, held: reason, attempts: e.attempts + 1 });
  await tx.done;
}
export async function releaseHeld() {
  const database = await db();
  const tx = database.transaction('outbox', 'readwrite');
  for (const e of (await tx.store.getAll()) as OutboxEntry[]) if (e.held) void tx.store.put({ ...e, held: undefined });
  await tx.done;
}

// ---------------------------------------------------------------- numbering

/** Per-device sequences: "<series>-000042". Unique across devices because each device has its own series. */
export async function nextNumber(kind: 'bill' | 'kot' | 'order', series: string, serverSeq = 0) {
  const key = kind + 'Seq';
  const current = Math.max((await getMeta<number>(key)) ?? 0, serverSeq);
  const next = current + 1;
  await setMeta(key, next);
  return `${series}-${String(next).padStart(6, '0')}`;
}
export async function seedSequences(seqs: { billSeq?: number; kotSeq?: number; orderSeq?: number }) {
  for (const [k, v] of Object.entries(seqs)) {
    if (typeof v !== 'number') continue;
    const current = (await getMeta<number>(k)) ?? 0;
    if (v > current) await setMeta(k, v);
  }
}

export const shortNumber = (n: string) => n.replace(/-0+(?=\d)/, '-');

// ---------------------------------------------------------------- selectors

export const live = <T extends { deleted?: boolean }>(m: Map<string, T>) => [...m.values()].filter((x) => !x.deleted);
export const sortBy = <T,>(list: T[], key: (x: T) => number | string) => list.sort((a, b) => { const x = key(a), y = key(b); return x < y ? -1 : x > y ? 1 : 0; });
export const itemsOf = (s: State, orderId: string) => sortBy([...s.order_item.values()].filter((i) => i.order_id === orderId && !i.deleted), (i) => i.added_at);
export const openOrderForTable = (s: State, tableId: string) => [...s.order.values()].find((o) => o.table_id === tableId && !o.deleted && (o.status === 'open' || o.status === 'billing'));
export const billsOf = (s: State, orderId: string) => [...s.bill.values()].filter((b) => b.order_id === orderId && !b.deleted);
const settingsCache = new WeakMap<object, ReturnType<typeof normalizeSettings>>();
const fallbackSettings = normalizeSettings(null);
/** Normalized settings, memoized per stored settings object so selectors stay referentially stable. */
export const settingsOf = (s: State) => {
  const raw = s.restaurant?.settings as object | undefined;
  if (!raw) return fallbackSettings;
  let v = settingsCache.get(raw);
  if (!v) { v = normalizeSettings(raw); settingsCache.set(raw, v); }
  return v;
};
export type { Rows };
