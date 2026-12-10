import { useSyncExternalStore } from 'react';
import { can } from '../lib/settings';
import type { ActorRole, DeviceSession, RolePermissions, Settings, Staff } from '../lib/types';
import { setOwnerMode } from './sync';
import { api, ApiError, isDemo } from './api';

export interface Actor { kind: 'staff' | 'owner'; id: string | null; name: string; role: ActorRole; color: string }
export interface SessionState { device: DeviceSession | null; actor: Actor | null; owner: { name: string; email: string; role: 'owner' | 'manager' } | null; unlockedAt: number }

let session: SessionState = { device: null, actor: null, owner: null, unlockedAt: 0 };
const listeners = new Set<() => void>();
const emit = (patch: Partial<SessionState>) => { session = { ...session, ...patch }; for (const l of listeners) l(); };
export const useSession = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => session, () => session);
export const getSession = () => session;

export function setDevice(device: DeviceSession | null) { emit({ device }); }

/** Owner/manager verified through Clerk on this device. */
export function setOwner(owner: SessionState['owner']) {
  setOwnerMode(!!owner);
  emit({ owner, actor: owner && (!session.actor || session.actor.kind === 'owner') ? { kind: 'owner', id: null, name: owner.name || owner.email, role: owner.role, color: '#254a37' } : session.actor });
}
export function actAsOwner() {
  if (!session.owner) return;
  emit({ actor: { kind: 'owner', id: null, name: session.owner.name || session.owner.email, role: session.owner.role, color: '#254a37' }, unlockedAt: Date.now() });
}
const KEEP_KEY = 'asceltable.keepStaff';
export function lock() { emit({ actor: null }); sessionStorage.removeItem('asceltable.staff'); sessionStorage.removeItem('asceltable.staffProfile'); localStorage.removeItem(KEEP_KEY); }
/** "Keep me signed in": this is the person's own phone, so stay signed in across restarts until the 30-day session ends or they lock. */
export function keepStaff(staff: Pick<Staff, 'id' | 'name' | 'role' | 'color'>) {
  localStorage.setItem(KEEP_KEY, JSON.stringify({ id: staff.id, name: staff.name, role: staff.role, color: staff.color }));
}
export const isPersonalDevice = () => !!localStorage.getItem(KEEP_KEY);

export function signInStaff(staff: Pick<Staff, 'id' | 'name' | 'role' | 'color'>) {
  emit({ actor: { kind: 'staff', id: staff.id, name: staff.name, role: staff.role, color: staff.color }, unlockedAt: Date.now() });
  rememberStaff(staff);
}
/** Survives a reload in this tab, so a signed-in staff member is not asked again before their data has synced. */
export function rememberStaff(staff: Pick<Staff, 'id' | 'name' | 'role' | 'color'>) {
  sessionStorage.setItem('asceltable.staff', staff.id);
  sessionStorage.setItem('asceltable.staffProfile', JSON.stringify({ id: staff.id, name: staff.name, role: staff.role, color: staff.color }));
}
/** The remembered staff profile, only while the server session for it is still valid. */
export function rememberedProfile(): Pick<Staff, 'id' | 'name' | 'role' | 'color'> | null {
  try {
    const p = JSON.parse(sessionStorage.getItem('asceltable.staffProfile') ?? localStorage.getItem(KEEP_KEY) ?? 'null');
    const t = p && readTokens()[p.id];
    return t && Date.parse(t.expires_at) > Date.now() ? p : null;
  } catch { return null; }
}
/** Kitchen-mode devices open the ticket board without a PIN; the server treats them as kitchen. */
export function signInKitchen() {
  emit({ actor: { kind: 'staff', id: null, name: 'Kitchen', role: 'kitchen', color: '#a4552c' }, unlockedAt: Date.now() });
}
export const rememberedStaff = () => sessionStorage.getItem('asceltable.staff');

// ---------------------------------------------------------------- server-verified staff sessions

const TOKENS_KEY = 'asceltable.staffTokens';
type Tokens = Record<string, { token: string; expires_at: string }>;
const readTokens = (): Tokens => { try { return JSON.parse(localStorage.getItem(TOKENS_KEY) ?? '{}'); } catch { return {}; } };
export function saveStaffToken(staffId: string, t: { token: string; expires_at: string }) {
  const all = Object.fromEntries(Object.entries(readTokens()).filter(([, v]) => Date.parse(v.expires_at) > Date.now()));
  all[staffId] = t;
  localStorage.setItem(TOKENS_KEY, JSON.stringify(all));
}
export const clearStaffTokens = () => localStorage.removeItem(TOKENS_KEY);
/** PINs typed while offline stay in memory only, so the server can confirm them once the device is back online. */
const offlinePins = new Map<string, string>();

/** A valid server session for this staff member, fetched with a PIN typed earlier if needed. */
export async function staffToken(staffId: string): Promise<string | null> {
  const t = readTokens()[staffId];
  if (t && Date.parse(t.expires_at) > Date.now() + 60_000) return t.token;
  const pin = offlinePins.get(staffId);
  if (!pin) return null;
  try {
    const fresh = await api<{ token: string; expires_at: string }>('/staff/unlock', { method: 'POST', body: { staff_id: staffId, pin } });
    saveStaffToken(staffId, fresh);
    offlinePins.delete(staffId);
    return fresh.token;
  } catch (e) {
    if ((e as ApiError).status !== 0) offlinePins.delete(staffId);
    return null;
  }
}

/**
 * Checks a PIN with the server when online (rate-limited, locks after 5 tries) and gets a staff session.
 * Offline, the device's own copy is checked and the server confirms the PIN before any change syncs.
 */
export async function unlockStaff(staff: Staff, pin: string): Promise<'ok' | 'wrong' | string> {
  // Demo data never leaves this browser; any 4 digits open a demo profile.
  if (isDemo()) return !staff.pin_hash || (await checkPin(pin, staff.pin_hash).catch(() => false)) ? (signInStaff(staff), 'ok') : 'wrong';
  try {
    const t = await api<{ token: string; expires_at: string }>('/staff/unlock', { method: 'POST', body: { staff_id: staff.id, pin } });
    saveStaffToken(staff.id, t);
    signInStaff(staff);
    return 'ok';
  } catch (e) {
    const err = e as ApiError;
    if (err.status === 0) {
      if (!(await checkPin(pin, staff.pin_hash).catch(() => false))) return 'wrong';
      offlinePins.set(staff.id, pin);
      signInStaff(staff);
      return 'ok';
    }
    return err.code === 'bad_pin' ? 'wrong' : err.message;
  }
}

export function allowed(settings: Settings, permission: keyof RolePermissions) {
  return !!session.actor && can(settings, session.actor.role, permission);
}

// ---------------------------------------------------------------- PINs

const enc = new TextEncoder();
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const ITERATIONS = 150_000;

async function derive(pin: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, key, 256));
}
/** PINs are hashed on the device that sets them; the server only stores the hash. */
export async function hashPin(pin: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `p1$${ITERATIONS}$${b64(salt)}$${b64(await derive(pin, salt, ITERATIONS))}`;
}
export async function checkPin(pin: string, stored: string) {
  const [v, iter, salt, hash] = stored.split('$');
  if (v !== 'p1' || !salt || !hash) return false;
  const actual = await derive(pin, unb64(salt), Number(iter));
  const expected = unb64(hash);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}
export const validPin = (pin: string) => /^\d{4}$/.test(pin);
