import { useSyncExternalStore } from 'react';
import { can } from '../lib/settings';
import type { ActorRole, DeviceSession, RolePermissions, Settings, Staff } from '../lib/types';
import { setOwnerMode } from './sync';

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
export function lock() { emit({ actor: null }); sessionStorage.removeItem('asceltable.staff'); }

export function signInStaff(staff: Staff) {
  emit({ actor: { kind: 'staff', id: staff.id, name: staff.name, role: staff.role, color: staff.color }, unlockedAt: Date.now() });
  sessionStorage.setItem('asceltable.staff', staff.id);
}
/** Kitchen-mode devices open the ticket board without a PIN; the server treats them as kitchen. */
export function signInKitchen() {
  emit({ actor: { kind: 'staff', id: null, name: 'Kitchen', role: 'kitchen', color: '#a4552c' }, unlockedAt: Date.now() });
}
export const rememberedStaff = () => sessionStorage.getItem('asceltable.staff');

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
