import { createRemoteJWKSet, jwtVerify } from 'jose';
import { Fault, type AppEnv } from './env';
import { rpc } from './db';
import { cache } from './cache';

export interface ClerkUser { id: string; email: string; emailVerified: boolean; name: string }
export interface DeviceAuth { id: string; restaurant_id: string; name: string; mode: 'floor' | 'kitchen' | 'cashier' | 'any'; series: string; status: string; restaurant_name: string }
export interface Membership { restaurant_id: string; name: string; slug: string; role: 'owner' | 'manager'; onboarded: boolean; status: string }

const jwksByIssuer = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

/**
 * Verifies a Clerk session token (short-lived RS256 JWT) against the instance's public JWKS.
 * Checks issuer, expiry/nbf (with small skew) and that it was minted for one of our origins (azp).
 */
export async function verifyClerk(env: AppEnv, token: string | null): Promise<ClerkUser | null> {
  if (!token || token.length > 4096) return null;
  const issuer = env.CLERK_FRONTEND_API.replace(/\/$/, '');
  let jwks = jwksByIssuer.get(issuer);
  if (!jwks) { jwks = createRemoteJWKSet(new URL(issuer + '/.well-known/jwks.json'), { cooldownDuration: 30_000, cacheMaxAge: 3_600_000 }); jwksByIssuer.set(issuer, jwks); }
  try {
    const { payload } = await jwtVerify(token, jwks, { issuer, clockTolerance: 10, algorithms: ['RS256'] });
    const allowed = origins(env);
    if (typeof payload.azp === 'string' && !allowed.includes(payload.azp)) return null;
    if (!payload.sub || typeof payload.sid !== 'string') return null;
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    return {
      id: payload.sub,
      email,
      emailVerified: payload.email_verified === true || payload.email_verified === 'true',
      name: typeof payload.name === 'string' ? payload.name.trim().slice(0, 80) : '',
    };
  } catch {
    return null;
  }
}

export const origins = (env: AppEnv) => (env.ALLOWED_ORIGINS || env.PUBLIC_ORIGIN).split(',').map((s) => s.trim()).filter(Boolean);

export function bearer(request: Request, header = 'Authorization') {
  const value = request.headers.get(header) ?? '';
  return value.startsWith('Bearer ') ? value.slice(7).trim() : null;
}

// ---------------------------------------------------------------- device tokens

const encoder = new TextEncoder();
let hmacKey: { pepper: string; key: CryptoKey } | null = null;

export async function hashToken(env: AppEnv, token: string) {
  if (!env.DEVICE_TOKEN_PEPPER || env.DEVICE_TOKEN_PEPPER.length < 32) throw new Error('DEVICE_TOKEN_PEPPER is not configured');
  if (hmacKey?.pepper !== env.DEVICE_TOKEN_PEPPER) {
    hmacKey = { pepper: env.DEVICE_TOKEN_PEPPER, key: await crypto.subtle.importKey('raw', encoder.encode(env.DEVICE_TOKEN_PEPPER), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']) };
  }
  const mac = await crypto.subtle.sign('HMAC', hmacKey.key, encoder.encode(token));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function randomToken(prefix: string, bytes = 32) {
  const raw = crypto.getRandomValues(new Uint8Array(bytes));
  return prefix + btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Human-friendly pairing code without look-alike characters, e.g. "K7QM-4TRX". */
export function pairingCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const raw = crypto.getRandomValues(new Uint8Array(8));
  const chars = [...raw].map((b) => alphabet[b % alphabet.length]).join('');
  return chars.slice(0, 4) + '-' + chars.slice(4);
}
export const normalizeCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(.{4})(.{4})$/, '$1-$2');

const deviceKey = (hash: string) => 'dev:' + hash;

export async function verifyDevice(env: AppEnv, token: string | null): Promise<DeviceAuth | null> {
  if (!token || !token.startsWith('atd_') || token.length > 120) return null;
  const hash = await hashToken(env, token);
  const c = cache(env);
  const cached = await c.get<DeviceAuth | 'none'>(deviceKey(hash));
  if (cached === 'none') return null;
  if (cached) return cached;
  const device = await rpc<DeviceAuth | null>(env, 'app_device_auth', { p_token_hash: hash });
  await c.set(deviceKey(hash), device ?? 'none', device ? 60 : 30);
  return device;
}

export async function forgetDevice(env: AppEnv, tokenHash: string) { await cache(env).del(deviceKey(tokenHash)); }

// ---------------------------------------------------------------- memberships

export async function memberships(env: AppEnv, user: ClerkUser, fresh = false): Promise<Membership[]> {
  const c = cache(env);
  const key = 'mem:' + user.id;
  if (!fresh) {
    const hit = await c.get<Membership[]>(key);
    if (hit) return hit;
  }
  const list = await rpc<Membership[]>(env, 'app_identity', { p_clerk: user.id, p_email: user.email, p_verified: user.emailVerified });
  await c.set(key, list, 60);
  return list;
}
export async function forgetMemberships(env: AppEnv, clerkId: string) { await cache(env).del('mem:' + clerkId); }

export async function requireMember(env: AppEnv, user: ClerkUser | null, restaurantId: string, roles: ('owner' | 'manager')[] = ['owner', 'manager']) {
  if (!user) throw new Fault(401, 'Sign in again to continue.', 'auth_required');
  const list = await memberships(env, user);
  const m = list.find((x) => x.restaurant_id === restaurantId);
  if (!m || !roles.includes(m.role)) throw new Fault(403, 'You do not have access to this restaurant.', 'forbidden');
  if (m.status === 'suspended') throw new Fault(423, 'This workspace is suspended. Contact AscelTable support.', 'suspended');
  return m;
}
