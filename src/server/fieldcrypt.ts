import type { AppEnv } from './env';

/**
 * Field-level encryption for guest personal data (customer name and phone on orders and bills).
 * The Worker encrypts before anything reaches the database and decrypts on the way back to a
 * paired device, so the database, its backups and anyone holding the database key see only
 * ciphertext. AES-256-GCM with a random 96-bit IV; the restaurant id and field name are bound as
 * associated data, so a value copied to another restaurant or column does not decrypt.
 *
 * Stored form: "enc1:" + base64url(iv | ciphertext+tag). Empty strings stay empty (the column
 * default); values written before encryption existed are plain text and pass through unchanged.
 */

export const SENSITIVE: Partial<Record<string, readonly string[]>> = {
  order: ['customer_name', 'customer_phone'],
  bill: ['customer_name', 'customer_phone'],
};

const PREFIX = 'enc1:';
const enc = new TextEncoder();
const dec = new TextDecoder();
const b64u = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

let cached: { raw: string; key: CryptoKey } | null = null;
let warned = false;

async function key(env: AppEnv): Promise<CryptoKey | null> {
  const raw = env.CUSTOMER_DATA_KEY;
  if (!raw) {
    if (!warned) { console.error('CUSTOMER_DATA_KEY is not configured: customer fields are stored unencrypted'); warned = true; }
    return null;
  }
  if (cached?.raw === raw) return cached.key;
  const bytes = unb64u(raw.trim());
  if (bytes.length !== 32) throw new Error('CUSTOMER_DATA_KEY must be 32 random bytes, base64 encoded');
  cached = { raw, key: await crypto.subtle.importKey('raw', bytes as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt']) };
  return cached.key;
}

export const isEncrypted = (v: unknown) => typeof v === 'string' && v.startsWith(PREFIX);

export async function encryptValue(env: AppEnv, restaurantId: string, field: string, value: string) {
  if (!value || isEncrypted(value)) return value;
  const k = await key(env);
  if (!k) return value;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(`${restaurantId}:${field}`) }, k, enc.encode(value)));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv); out.set(ct, iv.length);
  return PREFIX + b64u(out);
}

export async function decryptValue(env: AppEnv, restaurantId: string, field: string, value: string) {
  if (!isEncrypted(value)) return value;
  const k = await key(env);
  if (!k) return '';
  try {
    const data = unb64u(value.slice(PREFIX.length));
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12), additionalData: enc.encode(`${restaurantId}:${field}`) }, k, data.slice(12));
    return dec.decode(pt);
  } catch {
    console.error('customer field did not decrypt', field);
    return '';
  }
}

/** Encrypts the sensitive fields of one row (only those present, so partial updates stay partial). */
export async function sealRow(env: AppEnv, restaurantId: string, entity: string, row: Record<string, unknown>) {
  const fields = SENSITIVE[entity];
  if (!fields) return row;
  const out = { ...row };
  for (const f of fields) if (typeof out[f] === 'string') out[f] = await encryptValue(env, restaurantId, f, out[f] as string);
  return out;
}

export async function openRow(env: AppEnv, restaurantId: string, entity: string, row: Record<string, unknown>) {
  const fields = SENSITIVE[entity];
  if (!fields) return row;
  const out = { ...row };
  for (const f of fields) if (typeof out[f] === 'string') out[f] = await decryptValue(env, restaurantId, f, out[f] as string);
  return out;
}
