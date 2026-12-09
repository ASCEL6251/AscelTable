// Shared rules for dynamic QR codes (app Worker, app UI).

export type QrKind = 'table' | 'menu' | 'review' | 'social' | 'link';
export interface QrCode {
  code: string; kind: QrKind; label: string; table_id: string | null; target: string; active: boolean;
  blocked: boolean; blocked_reason: string; scans: number; week: number; last_scan_at: string | null; created_at: string;
}

export const qrKinds: Record<QrKind, string> = { table: 'Table', menu: 'Menu', review: 'Reviews', social: 'Social', link: 'Link' };

// No 0/o/1/l/i: codes are sometimes typed by hand from print.
const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
export function newQrCode(length = 7) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
}

/** Returns a normalized https URL, or an error message. Destinations are public, so keep them boring. */
export function checkTarget(raw: string, qrHost = 'qr.asceltable.com'): { url: string } | { error: string } {
  const value = raw.trim();
  if (!value) return { url: '' };
  if (value.length > 2000) return { error: 'The link is too long.' };
  let u: URL;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : 'https://' + value); } catch { return { error: 'Enter a valid web address.' }; }
  if (u.protocol !== 'https:') return { error: 'Use a secure https:// link.' };
  if (u.username || u.password) return { error: 'Links cannot contain a username or password.' };
  const host = u.hostname.toLowerCase();
  if (!host.includes('.') || host === 'localhost' || host.endsWith('.local') || /^\d+(\.\d+){3}$/.test(host) || host.startsWith('['))
    return { error: 'Use a public website address.' };
  if (host === qrHost) return { error: 'A QR code cannot point to another QR code.' };
  return { url: u.toString() };
}
