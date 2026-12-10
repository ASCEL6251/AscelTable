import { api } from './api';
import type { DeviceSession, StaffRole } from '../lib/types';

export interface StaffLogin { id: string; kind: 'restaurant' | 'staff'; staff_id: string | null; email: string; enabled: boolean; locked: boolean; last_login_at: string | null; updated_at: string }
export interface StaffLoginResult { device: DeviceSession; staff: { id: string; name: string; role: StaffRole; color: string; token: string; expires_at: string } | null }

/** The owner keeps a server copy of each PIN (as a keyed hash) so the server can confirm who is signing in. */
export const setServerPin = (restaurantId: string, staffId: string, pin: string) =>
  api(`/restaurants/${restaurantId}/staff/${staffId}/pin`, { method: 'POST', auth: 'clerk', body: { pin } });

export const listLogins = (restaurantId: string) => api<{ logins: StaffLogin[]; pins?: string[] }>(`/restaurants/${restaurantId}/logins`, { auth: 'clerk' });

export const saveLogin = (restaurantId: string, input: { kind: 'restaurant' | 'staff'; staff_id?: string; email: string; password?: string; enabled: boolean }) =>
  api<{ id: string }>(`/restaurants/${restaurantId}/logins`, { method: 'PUT', auth: 'clerk', body: input });

export const deleteLogin = (restaurantId: string, id: string) => api(`/restaurants/${restaurantId}/logins/${id}`, { method: 'DELETE', auth: 'clerk' });

export const staffLogin = (email: string, password: string, remember = false) =>
  api<StaffLoginResult>('/staff-login', { method: 'POST', auth: 'none', body: { email, password, remember } });

export type LoginChange = { action: 'keep' } | { action: 'remove' } | { action: 'set'; email: string; password?: string; enabled: boolean };
export interface StaffSave { name: string; role: StaffRole; color: string; active: boolean; pin?: string; pin_hash?: string; login: LoginChange }

/** Saves a person, their PIN and their own sign-in in one step on the server. Nothing is half-saved. */
export const saveStaff = (restaurantId: string, staffId: string, input: StaffSave) =>
  api<{ id: string; created: boolean; login_id: string | null }>(`/restaurants/${restaurantId}/staff/${staffId}`, { method: 'PUT', auth: 'clerk', body: input });

const pick = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
export const weakPin = (pin: string) => /^(\d)\1{3}$/.test(pin) || '0123456789'.includes(pin) || '9876543210'.includes(pin) || ['1212', '1122', '6969', '1004', '2000', '2580', '0852'].includes(pin);
/** A random PIN that is not on the easy-to-guess list. */
export function randomPin() {
  for (;;) { const p = String(pick(10000)).padStart(4, '0'); if (!weakPin(p)) return p; }
}
/** A readable random password: three short word-like parts and two digits, about 60 bits. */
export function randomPassword() {
  const c = 'bcdfghjkmnprstvwz', v = 'aeiou';
  const part = () => c[pick(c.length)] + v[pick(v.length)] + c[pick(c.length)] + v[pick(v.length)];
  const p = [part(), part(), part()];
  p[pick(3)] = p[pick(3)].replace(/^./, (x) => x.toUpperCase());
  return `${p.join('-')}${pick(90) + 10}`;
}
