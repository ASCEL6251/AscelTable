import { openDB, type IDBPDatabase } from 'idb';
import type { Entity, Op } from '../lib/types';

/**
 * Local database (IndexedDB). Everything the service needs lives here, so tables, KOTs and bills
 * keep working without a connection. Writes go to the entity store immediately and to the outbox;
 * the sync engine uploads the outbox in order when online.
 */
export const stores = ['restaurant', 'staff', 'area', 'fixture', 'category', 'item', 'order', 'order_item', 'kot', 'bill', 'guest_request'] as const;
export type Store = typeof stores[number];

export interface OutboxEntry extends Op { seq?: number; staff_id: string | null; attempts: number; held?: string; error?: string }

let dbPromise: Promise<IDBPDatabase> | null = null;
let dbName = 'asceltable';

export function useDatabase(restaurantId: string) {
  const name = 'asceltable-' + restaurantId;
  if (name !== dbName) { dbName = name; dbPromise = null; }
}

export function db() {
  if (dbPromise) return dbPromise;
  const opening: Promise<IDBPDatabase> = openDB(dbName, 2, {
    upgrade(database) {
      // v2 adds guest_request; creating only what is missing upgrades v1 in place.
      for (const s of stores) if (!database.objectStoreNames.contains(s)) database.createObjectStore(s, { keyPath: 'id' });
      if (!database.objectStoreNames.contains('outbox')) database.createObjectStore('outbox', { keyPath: 'seq', autoIncrement: true });
      if (!database.objectStoreNames.contains('meta')) database.createObjectStore('meta');
    },
    // Another tab wants to delete or upgrade this database (e.g. the demo restarting): let go so it is not
    // stuck waiting forever. The next db() call here reopens the new copy.
    blocking() { void opening.then((d) => d.close()); if (dbPromise === opening) dbPromise = null; },
  });
  dbPromise = opening;
  return dbPromise;
}

export async function deleteDatabase(restaurantId: string) {
  const name = 'asceltable-' + restaurantId;
  if (dbName === name && dbPromise) { (await dbPromise).close(); dbPromise = null; }
  await new Promise<void>((resolve) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = () => resolve(); });
}

export async function getMeta<T>(key: string): Promise<T | undefined> { return (await db()).get('meta', key); }
export async function setMeta(key: string, value: unknown) { await (await db()).put('meta', value, key); }

export const entityStore = (e: Entity | 'restaurant'): Store | null => (e === 'audit' ? null : e);
