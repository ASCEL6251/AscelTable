import type { AppEnv } from './env';
import { hashToken } from './auth';

/**
 * Staff and restaurant credentials, verified only on the server.
 * Passwords: PBKDF2 over a keyed MAC (server pepper), so a leaked table alone cannot be cracked offline.
 * Staff sessions: short-lived tokens bound to one device and one staff member, signed with the pepper.
 */

const enc = new TextEncoder();
const ITERATIONS = 20_000;
const b64u = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function derive(env: AppEnv, password: string, salt: Uint8Array, iterations: number) {
  const keyed = await hashToken(env, 'pw:' + password);
  const key = await crypto.subtle.importKey('raw', enc.encode(keyed), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, key, 256));
}

function same(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function hashPassword(env: AppEnv, password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `s1$${ITERATIONS}$${b64u(salt)}$${b64u(await derive(env, password, salt, ITERATIONS))}`;
}

const DUMMY = 's1$20000$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
/** Always does the same work, even for unknown emails, so timing does not reveal which logins exist. */
export async function checkPassword(env: AppEnv, password: string, stored: string | null) {
  const [v, iter, salt, hash] = (stored ?? DUMMY).split('$');
  if (v !== 's1' || !salt || !hash) return false;
  const ok = same(await derive(env, password, unb64u(salt), Math.min(Number(iter) || ITERATIONS, 100_000)), unb64u(hash));
  return ok && stored !== null;
}

export const passwordProblem = (pw: string) =>
  pw.length < 8 ? 'Use at least 8 characters for the password.'
    : pw.length > 128 ? 'That password is too long.'
      : /^(.)\1+$/.test(pw) || /^(12345678|password|qwertyui)/i.test(pw) ? 'Choose a less obvious password.' : null;

/** PINs anyone could guess first: repeated digits, runs up or down, and a few very common ones. */
export const weakPin = (pin: string) => /^(\d)\1{3}$/.test(pin) || '0123456789'.includes(pin) || '9876543210'.includes(pin) || ['1212', '1122', '6969', '1004', '2000', '2580', '0852'].includes(pin);

export const pinMac = (env: AppEnv, staffId: string, pin: string) => hashToken(env, `pin:${staffId}:${pin}`);

export function sameText(a: string, b: string) {
  return same(enc.encode(a), enc.encode(b));
}

// ---------------------------------------------------------------- staff session tokens

export const STAFF_TOKEN_HOURS = 16;
interface StaffClaims { r: string; d: string; s: string; e: number }

/** Personal devices ("keep me signed in") get 30 days; shared devices get one shift. */
export const STAFF_KEEP_HOURS = 24 * 30;
export async function issueStaffToken(env: AppEnv, restaurantId: string, deviceId: string, staffId: string, hours = STAFF_TOKEN_HOURS) {
  const claims: StaffClaims = { r: restaurantId, d: deviceId, s: staffId, e: Date.now() + hours * 3_600_000 };
  const body = b64u(enc.encode(JSON.stringify(claims)));
  return { token: `ats_${body}.${await hashToken(env, 'staff:' + body)}`, expires_at: new Date(claims.e).toISOString() };
}

export async function verifyStaffToken(env: AppEnv, token: string | null, device: { id: string; restaurant_id: string }, staffId: string) {
  if (!token || !token.startsWith('ats_') || token.length > 600) return false;
  const [body, mac] = token.slice(4).split('.');
  if (!body || !mac || !sameText(mac, await hashToken(env, 'staff:' + body))) return false;
  try {
    const claims = JSON.parse(new TextDecoder().decode(unb64u(body))) as StaffClaims;
    return claims.r === device.restaurant_id && claims.d === device.id && claims.s === staffId && claims.e > Date.now();
  } catch {
    return false;
  }
}
