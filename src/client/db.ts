import { openDB, type IDBPDatabase } from 'idb';
import type { Entity, Op } from '../lib/types';

/**
 * Local database (IndexedDB). Everything the service needs lives here, so tables, KOTs and bills
 * keep working without a connection. Writes go to the entity store immediately and to the outbox;
 * the sync engine uploads the outbox in order when online.
 */
export const stores = ['restaurant', 'staff', 'area', 'fixture', 'category', 'item', 'order', 'order_item', 'kot', 'bill'] as const;
export type Store = typeof stores[number];

export interface OutboxEntry extends Op { seq?: number; staff_id: string | null; attempts: number; held?: string; error?: string }

let dbPromise: Promise<IDBPDatabase> | null = null;
let dbName = 'asceltable';

export function useDatabase(restaurantId: string) {
  const name = 'asceltable-' + restaurantId;
  if (name !== dbName) { dbName = name; dbPromise = null; }
}

export function db() {
  dbPromise ??= openDB(dbName, 1, {
    upgrade(database) {
      for (const s of stores) database.createObjectStore(s, { keyPath: 'id' });
      database.createObjectStore('outbox', { keyPath: 'seq', autoIncrement: true });
      database.createObjectStore('meta');
    },
  });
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
