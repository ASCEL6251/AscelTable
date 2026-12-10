import { Fault, type AppEnv } from './env';

/** Calls an InsForge database function with the project API key. Server-only. */
export async function rpc<T>(env: AppEnv, fn: string, args: Record<string, unknown>): Promise<T> {
  if (!env.INSFORGE_API_KEY) throw new Error('INSFORGE_API_KEY is not configured');
  const response = await fetch(`${env.INSFORGE_URL}/api/database/rpc/${fn}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.INSFORGE_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    // Raised by the functions themselves (e.g. "workspace limit reached") — safe, short messages.
    const known = /workspace limit reached|device limit reached|email in use|password required|staff not found|too many open pairing codes|only managers can be invited|this email is the owner|duplicate key value|pin required/.exec(text);
    const friendly: Record<string, string> = { 'duplicate key value': 'That already exists.', 'email in use': 'That email is already used for another login.', 'password required': 'Set a password for the new login.', 'staff not found': 'Save this staff member and let it sync, then try again.', 'pin required': 'Set a 4-digit PIN for the new person.' };
    const codes: Record<string, string> = { 'email in use': 'email_in_use', 'password required': 'password_required', 'pin required': 'pin_required' };
    // Guest-facing messages raised as "guest: <sentence>".
    const guest = /guest: ([^"\\]{3,160})/.exec(text);
    if (guest) throw new Fault(409, guest[1].trim(), 'guest_refused');
    if (known) throw new Fault(409, friendly[known[0]] ?? known[0][0].toUpperCase() + known[0].slice(1) + '.', codes[known[0]]);
    console.error('rpc failed', fn, response.status, text.slice(0, 300));
    throw new Fault(502, 'The database did not respond. Try again in a moment.', 'db_unavailable');
  }
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

/** Reads rows through the records API (admin key). Filters use PostgREST syntax. */
export async function select<T>(env: AppEnv, table: string, query: string): Promise<T[]> {
  const response = await fetch(`${env.INSFORGE_URL}/api/database/records/${table}?${query}`, {
    headers: { Authorization: `Bearer ${env.INSFORGE_API_KEY}` },
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    console.error('select failed', table, response.status);
    throw new Fault(502, 'The database did not respond. Try again in a moment.', 'db_unavailable');
  }
  return response.json() as Promise<T[]>;
}
