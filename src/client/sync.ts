import { useSyncExternalStore } from 'react';
import { api, ApiError, savedDevice , isDemo } from './api';
import { getMeta, setMeta, type OutboxEntry } from './db';
import { applyServerRows, markHeld, outbox, releaseHeld, removeOutbox, replaceRows, setWriteHook } from './store';
import type { Entity } from '../lib/types';
import { staffToken } from './session';

export interface SyncStatus {
  network: 'online' | 'offline';
  live: boolean;
  syncing: boolean;
  pending: number;
  held: number;
  lastSync: number | null;
  problem: string | null;
  fatal: 'unpaired' | 'suspended' | null;
  issues: { at: string; entity: string; error: string }[];
}

let status: SyncStatus = { network: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'online', live: false, syncing: false, pending: 0, held: 0, lastSync: null, problem: null, fatal: null, issues: [] };
const listeners = new Set<() => void>();
const set = (patch: Partial<SyncStatus>) => { status = { ...status, ...patch }; for (const l of listeners) l(); };
export const useSync = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => status, () => status);

let ownerMode = false;
/** When the owner/manager is signed in with Clerk on this device, configuration changes can upload. */
export function setOwnerMode(on: boolean) {
  if (ownerMode === on) return;
  ownerMode = on;
  if (on) void releaseHeld().then(() => schedule(0));
}

let timer: ReturnType<typeof setTimeout> | null = null;
let running: Promise<void> | null = null;
let again = false;

export function schedule(delay = 250) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { timer = null; void run(); }, delay);
}

async function run() {
  if (isDemo()) return;
  if (running) { again = true; return running; }
  running = (async () => {
    do {
      again = false;
      if (!navigator.onLine) { set({ network: 'offline' }); break; }
      set({ syncing: true });
      try {
        // Changes made by someone whose PIN the server has not confirmed wait; everyone still receives updates.
        let waiting: string | null = null;
        try { await push(); } catch (e) { if ((e as ApiError).code === 'pin_required') waiting = (e as ApiError).message; else throw e; }
        await pull();
        set({ network: 'online', lastSync: Date.now(), problem: waiting });
      } catch (e) {
        const err = e as ApiError;
        if (err.code === 'offline') set({ network: 'offline' });
        else if (err.code === 'device_unpaired') set({ fatal: 'unpaired', problem: err.message });
        else if (err.code === 'suspended') set({ fatal: 'suspended', problem: err.message });
        else set({ problem: err.message });
      } finally {
        await refreshCounts();
        set({ syncing: false });
      }
    } while (again);
  })();
  try { await running; } finally { running = null; }
}

async function refreshCounts() {
  const queue = await outbox();
  set({ pending: queue.length, held: queue.filter((q) => q.held).length });
}

async function push() {
  for (let round = 0; round < 20; round++) {
    const queue = (await outbox()).filter((e) => !e.held);
    if (!queue.length) return;
    // One request carries ops of a single actor, in order.
    const first = queue[0];
    const batch: OutboxEntry[] = [];
    for (const e of queue) { if (e.staff_id !== first.staff_id || batch.length >= 100) break; batch.push(e); }
    const staffSession = first.staff_id ? await staffToken(first.staff_id) : null;
    const result = await api<{ acked: string[]; rejected: { op_id: string; code: string; error: string; retry: boolean }[] }>('/sync/push', {
      method: 'POST', owner: true, headers: staffSession ? { 'X-Staff-Token': staffSession } : undefined,
      body: { staff_id: first.staff_id, ops: batch.map(({ op_id, entity, row, at }) => ({ op_id, entity, row, at })) },
    });
    const byOp = new Map(batch.map((b) => [b.op_id, b]));
    const done: OutboxEntry[] = result.acked.map((id) => byOp.get(id)!).filter(Boolean);
    const held: OutboxEntry[] = [];
    const dropped: OutboxEntry[] = [];
    for (const r of result.rejected) {
      const entry = byOp.get(r.op_id);
      if (!entry) continue;
      if (r.retry) held.push(entry); else { dropped.push(entry); status.issues = [{ at: new Date().toISOString(), entity: entry.entity, error: r.error }, ...status.issues].slice(0, 30); }
    }
    await removeOutbox([...done, ...dropped].map((e) => e.seq!), [...done, ...dropped]);
    if (held.length) await markHeld(held, result.rejected.find((r) => r.retry)?.error ?? 'Waiting for the owner to sign in');
    // Undo what the server refused by reloading the authoritative rows.
    const byEntity = new Map<Entity, string[]>();
    for (const d of dropped) byEntity.set(d.entity, [...(byEntity.get(d.entity) ?? []), d.row.id]);
    for (const [entity, ids] of byEntity) {
      if (entity === 'audit') continue;
      const unique = [...new Set(ids)];
      const { rows } = await api<{ rows: Record<string, unknown>[] }>('/sync/rows', { method: 'POST', body: { entity, ids: unique.slice(0, 100) } });
      await replaceRows(entity, unique, rows);
    }
    if (dropped.length) set({ issues: [...status.issues] });
    else if (done.length && status.issues.length && Date.parse(status.issues[0].at) < Date.now() - 60_000) set({ issues: [] });
    if (!done.length && !dropped.length) return; // everything held
  }
}

async function pull() {
  let since = (await getMeta<number>('cursor')) ?? 0;
  for (let page = 0; page < 50; page++) {
    const result = await api<{ rows: { e: string; d: Record<string, unknown> }[]; rev: number; more: boolean }>(`/sync/pull?since=${since}&limit=1000`);
    await applyServerRows(result.rows);
    since = result.rev;
    await setMeta('cursor', since);
    if (!result.more) break;
  }
}

// ---------------------------------------------------------------- live channel

let socket: WebSocket | null = null;
let backoff = 1000;
let heartbeat: ReturnType<typeof setInterval> | null = null;
let stopped = false;

function connect() {
  const device = savedDevice();
  if (!device || stopped || !navigator.onLine) return;
  const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/api/v1/live';
  try { socket = new WebSocket(url, ['asceltable', device.token]); } catch { retry(); return; }
  socket.onopen = () => {
    backoff = 1000;
    set({ live: true });
    schedule(0);
    heartbeat = setInterval(() => { try { socket?.send('ping'); } catch { /* reconnect handles it */ } }, 25_000);
  };
  socket.onmessage = (event) => {
    if (event.data === 'pong') return;
    try {
      const msg = JSON.parse(String(event.data));
      if (msg.t === 'rev' && msg.origin !== device.id) schedule(50);
    } catch { /* ignore */ }
  };
  socket.onclose = (event) => {
    set({ live: false });
    if (heartbeat) clearInterval(heartbeat);
    socket = null;
    if (event.code === 4401) { set({ fatal: 'unpaired', problem: 'This device was removed by the owner.' }); return; }
    retry();
  };
  socket.onerror = () => { try { socket?.close(); } catch { /* noop */ } };
}
function retry() {
  if (stopped) return;
  setTimeout(connect, backoff);
  backoff = Math.min(backoff * 2, 30_000);
}

let started = false;
export function startSync() {
  if (started) return;
  started = true;
  stopped = false;
  setWriteHook(() => schedule(300));
  addEventListener('online', () => { set({ network: 'online' }); schedule(0); if (!socket) connect(); });
  addEventListener('offline', () => set({ network: 'offline', live: false }));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') schedule(0); });
  // Fallback when the live channel is down; cheap because pulls are incremental.
  setInterval(() => { if (!status.live) schedule(0); }, 20_000);
  setInterval(() => schedule(0), 120_000);
  connect();
  schedule(0);
}
export function stopSync() {
  stopped = true;
  started = false;
  try { socket?.close(); } catch { /* noop */ }
}
export const syncNow = () => run();
