import { clerkToken } from './clerk';
import type { DeviceSession } from '../lib/types';

export class ApiError extends Error {
  constructor(message: string, public status: number, public code: string) { super(message); }
}

const DEVICE_KEY = 'asceltable.device';

/** Guest demo: everything stays in this browser and no request reaches the server. */
let demo = false;
export const setDemo = (on: boolean) => { demo = on; };
export const isDemo = () => demo;
export function savedDevice(): DeviceSession | null {
  try { return JSON.parse(localStorage.getItem(DEVICE_KEY) ?? 'null'); } catch { return null; }
}
export function saveDevice(device: DeviceSession | null) {
  if (demo) return;
  if (device) localStorage.setItem(DEVICE_KEY, JSON.stringify(device)); else localStorage.removeItem(DEVICE_KEY);
}

interface Options { method?: string; body?: unknown; auth?: 'clerk' | 'device' | 'none'; owner?: boolean; signal?: AbortSignal; headers?: Record<string, string> }

export async function api<T>(path: string, { method = 'GET', body, auth = 'device', owner = false, signal, headers: extra }: Options = {}): Promise<T> {
  if (demo) throw new ApiError('This is the demo. Create your account to save this to the cloud.', 0, 'demo');
  const headers: Record<string, string> = { ...extra };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth === 'clerk') {
    const token = await clerkToken();
    if (!token) throw new ApiError('Sign in to continue.', 401, 'auth_required');
    headers.Authorization = 'Bearer ' + token;
  } else if (auth === 'device') {
    const device = savedDevice();
    if (!device) throw new ApiError('This device is not paired.', 401, 'device_unpaired');
    headers.Authorization = 'Bearer ' + device.token;
    if (owner) { const token = await clerkToken(); if (token) headers['X-Clerk-Authorization'] = 'Bearer ' + token; }
  } else if (auth === 'none') {
    // Lets the server reuse this browser's pairing when signing in again.
    const device = savedDevice();
    if (device) headers.Authorization = 'Bearer ' + device.token;
  }
  let response: Response;
  try {
    response = await fetch('/api/v1' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store', signal: signal ?? AbortSignal.timeout(20_000) });
  } catch {
    throw new ApiError('You are offline. Changes are saved on this device.', 0, 'offline');
  }
  const data = await response.json().catch(() => ({ error: 'The server is unavailable. Try again.', code: 'bad_response' }));
  if (!response.ok) throw new ApiError(data.error || 'The request failed.', response.status, data.code || 'error');
  return data as T;
}
