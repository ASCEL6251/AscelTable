import { z } from 'zod';
import { Fault, type AppEnv } from './env';
import { rpc, select } from './db';
import { cache } from './cache';
import {
  bearer, forgetMemberships, hashToken, memberships, normalizeCode, origins, pairingCode, randomToken,
  requireMember, verifyClerk, verifyDevice, type ClerkUser, type DeviceAuth,
} from './auth';
import { authorize, entityList, validateRow, type Actor, type Rejection } from './authorize';
import { checkPassword, hashPassword, issueStaffToken, STAFF_KEEP_HOURS, passwordProblem, pinMac, sameText, verifyStaffToken, weakPin } from './staffauth';
import { normalizeSettings } from '../lib/settings';
import { checkTarget, newQrCode } from '../lib/qr';
import { validPhoto } from '../lib/dish-photos';
import { openRow, sealRow } from './fieldcrypt';
import type { ActorRole, Entity, Settings, StaffRole } from '../lib/types';

type Ctx = { request: Request; env: AppEnv; exec: ExecutionContext; url: URL; ip: string; params: Record<string, string> };
type Handler = (c: Ctx) => Promise<Response>;

const json = (value: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Cross-Origin-Resource-Policy': 'same-origin', ...headers } });

const uuid = z.string().uuid();
const deviceMode = z.enum(['floor', 'kitchen', 'cashier', 'any']);

async function body<T>(c: Ctx, schema: z.ZodType<T>, max = 1_000_000): Promise<T> {
  if (!(c.request.headers.get('content-type') ?? '').startsWith('application/json')) throw new Fault(415, 'Expected JSON.');
  const length = Number(c.request.headers.get('content-length') ?? 0);
  if (length > max) throw new Fault(413, 'The request is too large.');
  const text = await c.request.text();
  if (text.length > max) throw new Fault(413, 'The request is too large.');
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new Fault(400, 'Invalid JSON.'); }
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new Fault(400, parsed.error.issues[0]?.message ?? 'Check the details and try again.', 'invalid');
  return parsed.data;
}

async function limit(binding: RateLimit, key: string, message = 'Too many requests. Slow down and try again shortly.') {
  try {
    const { success } = await binding.limit({ key });
    if (!success) throw new Fault(429, message, 'rate_limited');
  } catch (e) {
    if (e instanceof Fault) throw e; // binding unavailable locally: fail open, other layers still apply
  }
}

async function clerkUser(c: Ctx, header = 'Authorization') {
  const token = bearer(c.request, header);
  return token && !token.startsWith('atd_') ? verifyClerk(c.env, token) : null;
}
async function requireClerk(c: Ctx) {
  const user = await clerkUser(c);
  if (!user) throw new Fault(401, 'Sign in again to continue.', 'auth_required');
  await limit(c.env.RL_API, 'u:' + user.id);
  return user;
}
async function requireDevice(c: Ctx) {
  const device = await verifyDevice(c.env, bearer(c.request));
  if (!device) throw new Fault(401, 'This device is not paired. Pair it again from the owner’s settings.', 'device_unpaired');
  await limit(c.env.RL_API, 'd:' + device.id);
  return device;
}

interface RestaurantContext { settings: Settings; status: string; name: string; staff: Record<string, { role: StaffRole; active: boolean; deleted: boolean; name: string }> }
async function restaurantContext(env: AppEnv, rid: string): Promise<RestaurantContext> {
  const store = cache(env);
  const key = 'ctx:' + rid;
  const hit = await store.get<RestaurantContext>(key);
  if (hit) return hit;
  const [restaurant] = await select<{ settings: unknown; status: string; name: string }>(env, 'restaurants', `id=eq.${rid}&select=settings,status,name`);
  if (!restaurant) throw new Fault(404, 'Restaurant not found.');
  const staff = await select<{ id: string; role: StaffRole; active: boolean; deleted: boolean; name: string }>(env, 'staff', `restaurant_id=eq.${rid}&select=id,role,active,deleted,name&limit=1000`);
  const value: RestaurantContext = { settings: normalizeSettings(restaurant.settings), status: restaurant.status, name: restaurant.name, staff: Object.fromEntries(staff.map((s) => [s.id, s])) };
  await store.set(key, value, 60);
  return value;
}
const forgetContext = (env: AppEnv, rid: string) => cache(env).del('ctx:' + rid);

function notify(c: Ctx, rid: string, rev: number, origin: string, kinds: string[]) {
  const stub = c.env.HUB.get(c.env.HUB.idFromName(rid));
  c.exec.waitUntil(stub.notify(rev, origin, kinds).catch(() => undefined));
}

function slugify(name: string) {
  const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'restaurant';
  const tail = [...crypto.getRandomValues(new Uint8Array(3))].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 5);
  return `${base.length < 3 ? 'restaurant' : base}-${tail}`;
}

async function issueDevice(env: AppEnv, rid: string, name: string, mode: z.infer<typeof deviceMode>, by: string, restaurantName: string) {
  const token = randomToken('atd_');
  const created = await rpc<{ id: string; series: string; mode: string; name: string }>(env, 'app_device_create', {
    p_restaurant: rid, p_token_hash: await hashToken(env, token), p_name: name, p_mode: mode, p_by: by,
  });
  return { token, id: created.id, restaurant_id: rid, name: created.name, mode: created.mode, series: created.series, restaurant_name: restaurantName, billSeq: 0 };
}

// ---------------------------------------------------------------- handlers

const routes: [string, string, Handler][] = [];
const route = (method: string, path: string, handler: Handler) => routes.push([method, path, handler]);

route('GET', '/health', async () => json({ ok: true, at: new Date().toISOString() }));

route('GET', '/me', async (c) => {
  const user = await requireClerk(c);
  const [list, staff] = await Promise.all([
    memberships(c.env, user, true),
    user.emailVerified && user.email ? rpc<unknown[]>(c.env, 'app_staff_access', { p_email: user.email }) : Promise.resolve([]),
  ]);
  return json({ user: { id: user.id, email: user.email, name: user.name, emailVerified: user.emailVerified }, memberships: list, staff });
});

route('POST', '/restaurants', async (c) => {
  const user = await requireClerk(c);
  if (!user.emailVerified || !user.email) throw new Fault(403, 'Verify your email address first.');
  const store = cache(c.env);
  if ((await store.hit('create:' + user.id, 3600)) > 5) throw new Fault(429, 'Too many workspaces created. Try again later.', 'rate_limited');
  const input = await body(c, z.object({
    name: z.string().trim().min(2, 'Enter your restaurant name.').max(120),
    ownerName: z.string().trim().max(80).optional(),
    deviceName: z.string().trim().min(1).max(60).default('Owner’s device'),
    settings: z.record(z.string(), z.unknown()).optional(),
  }), 30_000);
  const settings = normalizeSettings(input.settings ?? {});
  const created = await rpc<{ id: string; slug: string }>(c.env, 'app_create_restaurant', {
    p_clerk: user.id, p_email: user.email, p_owner_name: input.ownerName || user.name, p_name: input.name, p_slug: slugify(input.name), p_settings: settings,
  });
  await forgetMemberships(c.env, user.id);
  const device = await issueDevice(c.env, created.id, input.deviceName, 'any', user.id, input.name);
  return json({ restaurant: { id: created.id, slug: created.slug, name: input.name }, device }, 201);
});

route('POST', '/restaurants/:rid/devices', async (c) => {
  const user = await requireClerk(c);
  const m = await requireMember(c.env, user, c.params.rid);
  const input = await body(c, z.object({ name: z.string().trim().min(1).max(60), mode: deviceMode.default('any') }));
  return json({ device: await issueDevice(c.env, m.restaurant_id, input.name, input.mode, user!.id, m.name) }, 201);
});

route('PATCH', '/restaurants/:rid', async (c) => {
  const user = await requireClerk(c);
  await requireMember(c.env, user, c.params.rid, ['owner']);
  const input = await body(c, z.object({
    name: z.string().trim().min(2).max(120).optional(),
    settings: z.record(z.string(), z.unknown()).optional(),
    onboarded: z.boolean().optional(),
  }), 60_000);
  const current = await restaurantContext(c.env, c.params.rid);
  const merged = input.settings ? normalizeSettings({ ...current.settings, ...input.settings }) : null;
  const updated = await rpc<{ name: string; settings: Settings; onboarded: boolean }>(c.env, 'app_update_restaurant', {
    p_restaurant: c.params.rid, p_name: input.name ?? '', p_settings: merged, p_onboarded: input.onboarded ?? null,
  });
  await Promise.all([forgetContext(c.env, c.params.rid), forgetMemberships(c.env, user.id)]);
  notify(c, c.params.rid, 0, 'owner', ['restaurant']);
  return json(updated);
});

// Dish photos: the browser resizes to WebP first, so a real photo is well under the cap.
const PHOTO_MAX = 600_000;
route('POST', '/restaurants/:rid/photos', async (c) => {
  const user = await requireClerk(c);
  const member = await requireMember(c.env, user, c.params.rid);
  if (member.role === 'manager' && !(await restaurantContext(c.env, c.params.rid)).settings.manager.menu) throw new Fault(403, 'Only the owner can change the menu.', 'forbidden');
  if (!c.env.PHOTOS) throw new Fault(503, 'Photo uploads are not available right now.', 'unavailable');
  await limit(c.env.RL_AUTH, 'photo:' + user.id, 'Too many uploads. Wait a minute and try again.');
  const type = c.request.headers.get('content-type') ?? '';
  if (type !== 'image/webp' && type !== 'image/jpeg') throw new Fault(415, 'Upload a WebP or JPEG image.');
  if (Number(c.request.headers.get('content-length') ?? 0) > PHOTO_MAX) throw new Fault(413, 'The photo is too large.');
  const data = new Uint8Array(await c.request.arrayBuffer());
  if (data.byteLength > PHOTO_MAX) throw new Fault(413, 'The photo is too large.');
  // Trust the bytes, not the header: RIFF....WEBP or a JPEG start-of-image marker.
  const ascii = (a: number, b: number) => String.fromCharCode(...data.subarray(a, b));
  const isWebp = ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP';
  const isJpeg = data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  if (!(type === 'image/webp' ? isWebp : isJpeg)) throw new Fault(415, 'That file is not a valid image.');
  const ext = isWebp ? 'webp' : 'jpg';
  const key = `${c.params.rid}/${crypto.randomUUID()}.${ext}`;
  await c.env.PHOTOS.put(key, data, { httpMetadata: { contentType: type, cacheControl: 'public, max-age=31536000, immutable' }, customMetadata: { by: user.id } });
  return json({ url: '/photos/' + key }, 201);
});

route('POST', '/restaurants/:rid/pairing', async (c) => {
  const user = await requireClerk(c);
  const m = await requireMember(c.env, user, c.params.rid);
  if (m.role === 'manager' && !(await restaurantContext(c.env, m.restaurant_id)).settings.manager.devices) throw new Fault(403, 'Only the owner can add devices.');
  const input = await body(c, z.object({ name: z.string().trim().min(1).max(60), mode: deviceMode }));
  const code = pairingCode();
  await rpc(c.env, 'app_pair_create', { p_restaurant: m.restaurant_id, p_code_hash: await hashToken(c.env, 'pair:' + code), p_mode: input.mode, p_name: input.name, p_by: user.id });
  return json({ code, expires_at: new Date(Date.now() + 15 * 60_000).toISOString() }, 201);
});

route('POST', '/pair', async (c) => {
  await limit(c.env.RL_AUTH, 'pair:' + c.ip, 'Too many attempts. Wait a minute and try again.');
  const store = cache(c.env);
  const attempts = await store.hit('pair:' + c.ip, 3600);
  if (attempts > 40) {
    if (attempts === 41) c.exec.waitUntil(rpc(c.env, 'app_log_event', { p_level: 'security', p_kind: 'pairing.lockout', p_restaurant: null, p_detail: { ip_hash: (await hashToken(c.env, 'ip:' + c.ip)).slice(0, 16) } }).catch(() => undefined));
    throw new Fault(429, 'Too many attempts from this network. Try again in an hour.', 'rate_limited');
  }
  const input = await body(c, z.object({ code: z.string().trim().min(8).max(12) }), 2_000);
  const token = randomToken('atd_');
  const device = await rpc<{ id: string; series: string; mode: string; name: string; restaurant_id: string } | null>(c.env, 'app_pair_claim', {
    p_code_hash: await hashToken(c.env, 'pair:' + normalizeCode(input.code)), p_token_hash: await hashToken(c.env, token),
  });
  if (!device) throw new Fault(400, 'That code is wrong or has expired. Ask the owner for a new one.', 'bad_code');
  const ctx = await restaurantContext(c.env, device.restaurant_id);
  notify(c, device.restaurant_id, 0, 'pair', ['device']);
  return json({ device: { token, ...device, restaurant_name: ctx.name, billSeq: 0 } }, 201);
});

// ---------------------------------------------------------------- restaurant & staff sign-in

const staffModes: Record<StaffRole, z.infer<typeof deviceMode>> = { kitchen: 'kitchen', cashier: 'cashier', waiter: 'floor', manager: 'any' };
const email = z.string().trim().toLowerCase().email().max(200);

route('POST', '/staff-login', async (c) => {
  await limit(c.env.RL_AUTH, 'login:' + c.ip, 'Too many attempts. Wait a minute and try again.');
  const input = await body(c, z.object({ email, password: z.string().min(1).max(128), remember: z.boolean().optional() }), 4_000);
  const store = cache(c.env);
  if (await store.hit('login:' + input.email, 3600) > 30) throw new Fault(429, 'Too many attempts for this login. Try again in an hour.', 'rate_limited');
  const login = await rpc<{
    id: string; restaurant_id: string; restaurant_name: string; restaurant_status: string; kind: 'restaurant' | 'staff';
    staff_id: string | null; staff_role: StaffRole | null; staff_name: string | null; staff_color: string | null; password_hash: string; enabled: boolean; locked: boolean;
  } | null>(c.env, 'app_login_find', { p_email: input.email });
  const ok = await checkPassword(c.env, input.password, login?.password_hash ?? null);
  const wrong = new Fault(401, 'That email or password is wrong.', 'bad_login');
  if (!login) throw wrong;
  if (login.locked) throw new Fault(429, 'Too many wrong passwords. This login is locked for 15 minutes.', 'locked');
  await rpc(c.env, 'app_login_mark', { p_id: login.id, p_ok: ok });
  if (!ok) {
    c.exec.waitUntil(rpc(c.env, 'app_log_event', { p_level: 'warn', p_kind: 'staff_login.failed', p_restaurant: login.restaurant_id, p_detail: { kind: login.kind, staff_id: login.staff_id } }).catch(() => undefined));
    throw wrong;
  }
  if (!login.enabled) throw new Fault(403, 'The owner has turned off this login.', 'login_disabled');
  if (login.restaurant_status !== 'active') throw new Fault(423, 'This workspace is suspended. Contact the owner.', 'suspended');

  // Reuse this browser's device when it already belongs to the same restaurant.
  const existing = await verifyDevice(c.env, bearer(c.request));
  const mode = login.kind === 'staff' && login.staff_role ? staffModes[login.staff_role] : 'any';
  const name = login.kind === 'staff' ? `${login.staff_name ?? 'Staff'} (sign-in)` : 'Restaurant sign-in';
  const device = existing && existing.restaurant_id === login.restaurant_id
    ? { token: bearer(c.request)!, ...existing, billSeq: 0 }
    : await issueDevice(c.env, login.restaurant_id, name, mode, 'login:' + login.id, login.restaurant_name);
  const staff = login.kind === 'staff' && login.staff_id
    ? { id: login.staff_id, name: login.staff_name, role: login.staff_role, color: login.staff_color, ...(await issueStaffToken(c.env, login.restaurant_id, device.id, login.staff_id, input.remember ? STAFF_KEEP_HOURS : undefined)) }
    : null;
  c.exec.waitUntil(rpc(c.env, 'app_log_event', { p_level: 'info', p_kind: 'staff_login', p_restaurant: login.restaurant_id, p_detail: { kind: login.kind, staff_id: login.staff_id, device_id: device.id } }).catch(() => undefined));
  if (!existing) notify(c, login.restaurant_id, 0, 'pair', ['device']);
  return json({ device, staff }, 201);
});

route('POST', '/staff/unlock', async (c) => {
  const device = await requireDevice(c);
  await limit(c.env.RL_AUTH, 'unlock:' + device.id, 'Too many PIN attempts. Wait a minute.');
  const input = await body(c, z.object({ staff_id: uuid, pin: z.string().regex(/^\d{4,6}$/) }), 2_000);
  const ctx = await restaurantContext(c.env, device.restaurant_id);
  const staff = ctx.staff[input.staff_id];
  if (!staff || !staff.active || staff.deleted) throw new Fault(403, 'This staff profile is not active.', 'staff_inactive');
  const saved = await rpc<{ pin_mac: string; locked: boolean } | null>(c.env, 'app_pin_get', { p_restaurant: device.restaurant_id, p_staff: input.staff_id });
  if (!saved) throw new Fault(409, 'No PIN is set for you yet. Ask the owner to tap Set PIN next to your name in Staff.', 'pin_not_set');
  if (saved.locked) throw new Fault(429, 'Too many wrong PINs. Wait 5 minutes.', 'locked');
  const ok = sameText(saved.pin_mac, await pinMac(c.env, input.staff_id, input.pin));
  await rpc(c.env, 'app_pin_mark', { p_staff: input.staff_id, p_ok: ok });
  if (!ok) throw new Fault(401, 'Wrong PIN. Try again.', 'bad_pin');
  return json(await issueStaffToken(c.env, device.restaurant_id, device.id, input.staff_id));
});

async function requireStaffAdmin(c: Ctx) {
  const user = await requireClerk(c);
  const m = await requireMember(c.env, user, c.params.rid);
  if (m.role === 'manager' && !(await restaurantContext(c.env, m.restaurant_id)).settings.manager.staff) throw new Fault(403, 'Only the owner can manage staff access.');
  return { user, m };
}

route('GET', '/restaurants/:rid/logins', async (c) => {
  const { m } = await requireStaffAdmin(c);
  const [logins, pins] = await Promise.all([
    rpc(c.env, 'app_login_list', { p_restaurant: m.restaurant_id }),
    rpc<string[]>(c.env, 'app_pin_status', { p_restaurant: m.restaurant_id }),
  ]);
  return json({ logins, pins });
});

route('PUT', '/restaurants/:rid/logins', async (c) => {
  const { user, m } = await requireStaffAdmin(c);
  const input = await body(c, z.object({ kind: z.enum(['restaurant', 'staff']), staff_id: uuid.nullable().optional(), email, password: z.string().max(128).optional(), enabled: z.boolean() }), 4_000);
  if (input.kind === 'staff' && !input.staff_id) throw new Fault(400, 'Pick a staff member.');
  if (input.password) { const problem = passwordProblem(input.password); if (problem) throw new Fault(400, problem, 'weak_password'); }
  const saved = await rpc<{ id: string }>(c.env, 'app_login_save', {
    p_restaurant: m.restaurant_id, p_kind: input.kind, p_staff: input.kind === 'staff' ? input.staff_id : null, p_email: input.email,
    p_hash: input.password ? await hashPassword(c.env, input.password) : null, p_enabled: input.enabled, p_by: user.id,
  });
  c.exec.waitUntil(rpc(c.env, 'app_log_event', { p_level: 'security', p_kind: 'staff_login.saved', p_restaurant: m.restaurant_id, p_detail: { kind: input.kind, staff_id: input.staff_id ?? null, enabled: input.enabled, password_changed: !!input.password, by: user.id } }).catch(() => undefined));
  return json(saved);
});

route('DELETE', '/restaurants/:rid/logins/:lid', async (c) => {
  const { user, m } = await requireStaffAdmin(c);
  if (!uuid.safeParse(c.params.lid).success) throw new Fault(400, 'Unknown login.');
  await rpc(c.env, 'app_login_delete', { p_restaurant: m.restaurant_id, p_id: c.params.lid });
  c.exec.waitUntil(rpc(c.env, 'app_log_event', { p_level: 'security', p_kind: 'staff_login.deleted', p_restaurant: m.restaurant_id, p_detail: { id: c.params.lid, by: user.id } }).catch(() => undefined));
  return json({ ok: true });
});

route('POST', '/restaurants/:rid/staff/:sid/pin', async (c) => {
  const { m } = await requireStaffAdmin(c);
  if (!uuid.safeParse(c.params.sid).success) throw new Fault(400, 'Unknown staff member.');
  const input = await body(c, z.object({ pin: z.string().regex(/^\d{4}$/, 'PIN must be exactly 4 digits.') }), 1_000);
  if (weakPin(input.pin)) throw new Fault(400, 'That PIN is too easy to guess. Pick another.', 'weak_pin');
  await rpc(c.env, 'app_pin_set', { p_restaurant: m.restaurant_id, p_staff: c.params.sid, p_mac: await pinMac(c.env, c.params.sid, input.pin) });
  return json({ ok: true });
});

// One request saves the person, their PIN and their own sign-in together, or nothing at all.
const staffSave = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(80),
  role: z.enum(['waiter', 'kitchen', 'cashier', 'manager']),
  color: z.string().regex(/^#[0-9a-f]{6}$/i).default('#52644e'),
  active: z.boolean().default(true),
  pin: z.string().regex(/^\d{4}$/, 'PIN must be exactly 4 digits.').optional(),
  pin_hash: z.string().max(300).regex(/^p1\$\d+\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/).optional(),
  login: z.discriminatedUnion('action', [
    z.object({ action: z.literal('keep') }),
    z.object({ action: z.literal('remove') }),
    z.object({ action: z.literal('set'), email, password: z.string().max(128).optional(), enabled: z.boolean().default(true) }),
  ]).default({ action: 'keep' }),
});
route('PUT', '/restaurants/:rid/staff/:sid', async (c) => {
  const { user, m } = await requireStaffAdmin(c);
  const sid = uuid.safeParse(c.params.sid);
  if (!sid.success) throw new Fault(400, 'Unknown staff member.');
  const input = await body(c, staffSave, 6_000);
  if (input.pin && weakPin(input.pin)) throw new Fault(400, 'That PIN is too easy to guess. Pick another.', 'weak_pin');
  if (!!input.pin !== !!input.pin_hash) throw new Fault(400, 'Send the PIN again.');
  const login = input.login;
  if (login.action === 'set' && login.password) {
    const problem = passwordProblem(login.password)
      ?? (login.email.split('@')[0].length >= 4 && login.password.toLowerCase().includes(login.email.split('@')[0]) ? 'The password must not contain the email name.' : null)
      ?? (input.pin && login.password.includes(input.pin) ? 'The password must not contain the PIN.' : null);
    if (problem) throw new Fault(400, problem, 'weak_password');
  }
  const saved = await rpc<{ id: string; created: boolean; login_id: string | null }>(c.env, 'app_staff_save', {
    p_restaurant: m.restaurant_id, p_id: sid.data, p_name: input.name, p_role: input.role, p_color: input.color, p_active: input.active,
    p_pin_hash: input.pin_hash ?? null, p_mac: input.pin ? await pinMac(c.env, sid.data, input.pin) : null,
    p_login: login.action, p_email: login.action === 'set' ? login.email : null,
    p_hash: login.action === 'set' && login.password ? await hashPassword(c.env, login.password) : null,
    p_login_enabled: login.action === 'set' ? login.enabled : false, p_by: user.id,
  });
  await forgetContext(c.env, m.restaurant_id);
  notify(c, m.restaurant_id, 0, 'owner', ['staff']);
  c.exec.waitUntil(rpc(c.env, 'app_log_event', { p_level: 'security', p_kind: saved.created ? 'staff.created' : 'staff.saved', p_restaurant: m.restaurant_id, p_detail: {
    staff_id: sid.data, role: input.role, active: input.active, pin_changed: !!input.pin, login: login.action, password_changed: login.action === 'set' && !!login.password, by: user.id,
  } }).catch(() => undefined));
  return json(saved, saved.created ? 201 : 200);
});

route('GET', '/device', async (c) => {
  const device = await requireDevice(c);
  // Numbers look like "<series>-000123"; zero padding keeps text order equal to numeric order.
  const latest = (table: string) => select<{ number: string }>(c.env, table, `restaurant_id=eq.${device.restaurant_id}&number=like.${encodeURIComponent(device.series + '-*')}&select=number&order=number.desc&limit=1`);
  const [[last], [lastKot], [lastOrder]] = await Promise.all([latest('bills'), latest('kots'), latest('orders')]);
  const seq = (s?: string) => Number(s?.split('-').pop() || 0) || 0;
  return json({ device: { ...device, billSeq: seq(last?.number), kotSeq: seq(lastKot?.number), orderSeq: seq(lastOrder?.number) } });
});

const opSchema = z.object({
  op_id: uuid,
  entity: z.enum(entityList as [Entity, ...Entity[]]),
  row: z.record(z.string(), z.unknown()),
  at: z.string().max(40).optional(),
});

route('POST', '/sync/push', async (c) => {
  const device = await requireDevice(c);
  const input = await body(c, z.object({ staff_id: uuid.nullable().optional(), ops: z.array(opSchema).max(200) }), 2_000_000);
  const ctx = await restaurantContext(c.env, device.restaurant_id);
  if (ctx.status !== 'active') throw new Fault(423, 'This workspace is suspended. Changes are kept on this device.', 'suspended');

  const user = await clerkUser(c, 'X-Clerk-Authorization');
  const membership = user ? (await memberships(c.env, user)).find((m) => m.restaurant_id === device.restaurant_id) : undefined;
  let role: ActorRole | null = membership?.role ?? null;
  let staffName = membership ? (user?.name || user?.email || 'Owner') : '';
  const staff = input.staff_id ? ctx.staff[input.staff_id] : undefined;
  if (!role && staff && staff.active && !staff.deleted) {
    // Staff identity must be proven with a server-issued session (PIN or password checked here), never just claimed.
    if (!(await verifyStaffToken(c.env, c.request.headers.get('X-Staff-Token'), device, input.staff_id!))) throw new Fault(401, 'Enter your PIN again to sync your changes.', 'pin_required');
    role = staff.role; staffName = staff.name;
  }
  if (!role && device.mode === 'kitchen') { role = 'kitchen'; staffName = 'Kitchen'; }
  if (device.mode === 'kitchen' && role !== 'owner' && role !== 'manager') role = 'kitchen';
  if (!role) throw new Fault(401, 'Sign in with your PIN to sync changes.', 'pin_required');

  const actor: Actor = { role, clerk: membership?.role ?? null, staffId: staff ? input.staff_id ?? null : null, name: staffName };
  const rejected: Rejection[] = [];
  const accepted: z.infer<typeof opSchema>[] = [];
  for (const op of input.ops) {
    const invalid = validateRow(op.entity, op.row)
      ?? (op.entity === 'item' && typeof op.row.image === 'string' && !validPhoto(op.row.image, device.restaurant_id) ? 'image must be a library photo or one uploaded to this restaurant' : null);
    if (invalid) { rejected.push({ op_id: op.op_id, code: 'invalid', error: invalid, retry: false }); continue; }
    const denied = authorize(op.entity, op.row, actor, ctx.settings);
    if (denied) { rejected.push({ op_id: op.op_id, ...denied }); continue; }
    accepted.push(op);
  }
  let acked: string[] = [];
  if (accepted.length) {
    const result = await rpc<{ acked: string[]; rejected: { op_id: string; error: string }[] }>(c.env, 'app_apply_ops', {
      p_restaurant: device.restaurant_id,
      p_ops: await Promise.all(accepted.map(async ({ op_id, entity, row }) => ({ op_id, entity, row: await sealRow(c.env, device.restaurant_id, entity, row) }))),
    });
    acked = result.acked;
    for (const r of result.rejected) rejected.push({ op_id: r.op_id, code: 'invalid', error: r.error, retry: false });
    if (acked.length) {
      const kinds = [...new Set(accepted.filter((o) => acked.includes(o.op_id)).map((o) => o.entity))];
      if (kinds.includes('staff')) await forgetContext(c.env, device.restaurant_id);
      notify(c, device.restaurant_id, 0, device.id, kinds);
    }
  }
  return json({ acked, rejected, actor: { role: actor.role, name: actor.name } });
});

route('GET', '/sync/pull', async (c) => {
  const device = await requireDevice(c);
  const since = Math.max(0, Number(c.url.searchParams.get('since') ?? 0) || 0);
  const lim = Math.min(Math.max(Number(c.url.searchParams.get('limit') ?? 1000) || 1000, 50), 2000);
  const days = Math.min(Math.max(Number(c.url.searchParams.get('days') ?? 2) || 2, 1), 31);
  const result = await rpc<{ rows: { e: string; d: Record<string, unknown> }[]; rev: number; more: boolean }>(c.env, 'app_pull', {
    p_restaurant: device.restaurant_id, p_since: since, p_limit: lim, p_private: false, p_history_days: days,
  });
  result.rows = await Promise.all(result.rows.map(async (r) => ({ e: r.e, d: await openRow(c.env, device.restaurant_id, r.e, r.d) })));
  return json(result);
});

const tables: Record<Entity, string> = { staff: 'staff', area: 'areas', fixture: 'fixtures', category: 'categories', item: 'items', order: 'orders', order_item: 'order_items', kot: 'kots', bill: 'bills', audit: 'audit_log', guest_request: 'guest_requests' };
route('POST', '/sync/rows', async (c) => {
  const device = await requireDevice(c);
  const input = await body(c, z.object({ entity: z.enum(entityList as [Entity, ...Entity[]]), ids: z.array(uuid).min(1).max(100) }), 20_000);
  const rows = await select<Record<string, unknown>>(c.env, tables[input.entity], `restaurant_id=eq.${device.restaurant_id}&id=in.(${input.ids.join(',')})&limit=100`);
  return json({ rows: await Promise.all(rows.map(({ restaurant_id: _r, ...rest }) => openRow(c.env, device.restaurant_id, input.entity, rest))) });
});

route('GET', '/restaurants/:rid/team', async (c) => {
  const user = await requireClerk(c);
  await requireMember(c.env, user, c.params.rid);
  const [members, devices] = await Promise.all([
    select(c.env, 'members', `restaurant_id=eq.${c.params.rid}&deleted=eq.false&select=id,email,name,role,status,clerk_user_id&order=created_at.asc`),
    select(c.env, 'devices', `restaurant_id=eq.${c.params.rid}&select=id,name,mode,series,last_seen_at,revoked_at,created_at&order=created_at.asc`),
  ]);
  return json({ members, devices });
});

route('POST', '/restaurants/:rid/members', async (c) => {
  const user = await requireClerk(c);
  await requireMember(c.env, user, c.params.rid, ['owner']);
  const input = await body(c, z.object({ email: z.string().trim().toLowerCase().email().max(200), name: z.string().trim().max(80).default('') }));
  if (input.email === user.email) throw new Fault(400, 'You are already the owner.');
  return json(await rpc(c.env, 'app_member_invite', { p_restaurant: c.params.rid, p_email: input.email, p_name: input.name, p_role: 'manager' }), 201);
});

route('DELETE', '/restaurants/:rid/members/:mid', async (c) => {
  const user = await requireClerk(c);
  await requireMember(c.env, user, c.params.rid, ['owner']);
  await rpc(c.env, 'app_member_remove', { p_restaurant: c.params.rid, p_member: uuid.parse(c.params.mid) });
  return json({ ok: true });
});

route('PATCH', '/restaurants/:rid/devices/:did', async (c) => {
  const user = await requireClerk(c);
  const m = await requireMember(c.env, user, c.params.rid);
  if (m.role === 'manager' && !(await restaurantContext(c.env, m.restaurant_id)).settings.manager.devices) throw new Fault(403, 'Only the owner can manage devices.');
  const input = await body(c, z.object({ name: z.string().trim().max(60).optional(), mode: deviceMode.optional(), revoke: z.boolean().optional() }));
  const deviceId = uuid.parse(c.params.did);
  await rpc(c.env, 'app_device_update', { p_restaurant: m.restaurant_id, p_device: deviceId, p_name: input.name ?? '', p_mode: input.mode ?? '', p_revoke: input.revoke === true });
  if (input.revoke) {
    const stub = c.env.HUB.get(c.env.HUB.idFromName(m.restaurant_id));
    c.exec.waitUntil(stub.kick(deviceId).catch(() => undefined));
    c.exec.waitUntil(rpc(c.env, 'app_log_event', { p_level: 'security', p_kind: 'device.revoked', p_restaurant: m.restaurant_id, p_detail: { device: deviceId } }).catch(() => undefined));
  }
  return json({ ok: true });
});

route('GET', '/restaurants/:rid/report', async (c) => {
  const user = await requireClerk(c);
  const m = await requireMember(c.env, user, c.params.rid);
  const ctx = await restaurantContext(c.env, m.restaurant_id);
  if (m.role === 'manager' && !ctx.settings.manager.reports) throw new Fault(403, 'Only the owner can view reports.');
  const from = new Date(c.url.searchParams.get('from') ?? Date.now() - 7 * 864e5);
  const to = new Date(c.url.searchParams.get('to') ?? Date.now());
  if (Number.isNaN(+from) || Number.isNaN(+to) || +to - +from > 400 * 864e5 || +to < +from) throw new Fault(400, 'Choose a valid date range (up to 400 days).');
  return json(await rpc(c.env, 'app_report', { p_restaurant: m.restaurant_id, p_from: from.toISOString(), p_to: to.toISOString(), p_tz: pgZone(ctx.settings.timezone) }));
});

// ---------------------------------------------------------------- subscription (AscelTable Pro)

route('GET', '/restaurants/:rid/subscription', async (c) => {
  const user = await requireClerk(c);
  const m = await requireMember(c.env, user, c.params.rid);
  return json(await rpc(c.env, 'app_subscription', { p_restaurant: m.restaurant_id }));
});

// One-click activation for now; a payment provider plugs in here later. Prices are fixed in the database.
route('POST', '/restaurants/:rid/subscribe', async (c) => {
  const user = await requireClerk(c);
  const m = await requireMember(c.env, user, c.params.rid, ['owner']);
  await limit(c.env.RL_AUTH, 'sub:' + user.id);
  const input = await body(c, z.object({ interval: z.enum(['month', 'year']) }));
  const sub = await rpc(c.env, 'app_subscribe', { p_restaurant: m.restaurant_id, p_interval: input.interval, p_by: user.id });
  await forgetContext(c.env, m.restaurant_id);
  return json(sub);
});

// ---------------------------------------------------------------- dynamic QR codes

const qrHost = (env: AppEnv) => new URL(env.QR_ORIGIN || 'https://qr.asceltable.com').hostname;
const qrTarget = (env: AppEnv) => z.string().max(2000).transform((v, ctx) => {
  const r = checkTarget(v, qrHost(env));
  if ('error' in r) { ctx.addIssue({ code: 'custom', message: r.error }); return z.NEVER; }
  return r.url;
});
const qrKind = z.enum(['table', 'menu', 'review', 'social', 'link']);

route('GET', '/restaurants/:rid/qr', async (c) => {
  const user = await requireClerk(c);
  const m = await requireMember(c.env, user, c.params.rid);
  return json({ origin: c.env.QR_ORIGIN || 'https://qr.asceltable.com', codes: await rpc(c.env, 'app_qr_list', { p_restaurant: m.restaurant_id }) });
});

route('POST', '/restaurants/:rid/qr', async (c) => {
  const user = await requireClerk(c);
  const m = await requireMember(c.env, user, c.params.rid);
  const input = await body(c, z.object({
    items: z.array(z.object({ kind: qrKind, label: z.string().trim().max(80), table_id: uuid.nullable().optional(), target: qrTarget(c.env).default('') })).min(1).max(300),
  }), 200_000);
  const items = input.items.map((i) => ({ ...i, table_id: i.kind === 'table' ? i.table_id ?? null : null, code: newQrCode() }));
  const created = await rpc<number>(c.env, 'app_qr_create', { p_restaurant: m.restaurant_id, p_items: items, p_by: user.id });
  return json({ created }, 201);
});

route('PATCH', '/restaurants/:rid/qr/:code', async (c) => {
  const user = await requireClerk(c);
  const m = await requireMember(c.env, user, c.params.rid);
  const input = await body(c, z.object({ label: z.string().trim().max(80).optional(), target: qrTarget(c.env).optional(), active: z.boolean().optional() }));
  const ok = await rpc<boolean>(c.env, 'app_qr_update', { p_restaurant: m.restaurant_id, p_code: c.params.code, p_patch: input });
  if (!ok) throw new Fault(404, 'QR code not found.');
  return json({ ok: true });
});

route('DELETE', '/restaurants/:rid/qr/:code', async (c) => {
  const user = await requireClerk(c);
  const m = await requireMember(c.env, user, c.params.rid, ['owner']);
  const ok = await rpc<boolean>(c.env, 'app_qr_delete', { p_restaurant: m.restaurant_id, p_code: c.params.code });
  if (!ok) throw new Fault(404, 'QR code not found.');
  return json({ ok: true });
});

route('GET', '/live', async (c) => {
  if (c.request.headers.get('Upgrade') !== 'websocket') throw new Fault(426, 'Expected a WebSocket upgrade.');
  const protocols = (c.request.headers.get('Sec-WebSocket-Protocol') ?? '').split(',').map((s) => s.trim());
  const token = protocols.find((p) => p.startsWith('atd_')) ?? null;
  const device: DeviceAuth | null = await verifyDevice(c.env, token);
  if (!device) return new Response('Unauthorized', { status: 401 });
  await limit(c.env.RL_PUBLIC, 'ws:' + device.id);
  const stub = c.env.HUB.get(c.env.HUB.idFromName(device.restaurant_id));
  const headers = new Headers(c.request.headers);
  headers.set('X-Device-Id', device.id);
  return stub.fetch(new Request(c.request.url, { headers }));
});

// ---------------------------------------------------------------- guests at the table (public, from the table QR)

const guestCode = (c: Ctx) => {
  const code = c.params.code.toLowerCase();
  if (!/^[a-z0-9]{4,32}$/.test(code)) throw new Fault(404, 'This QR code is not valid.', 'not_found');
  return code;
};

route('GET', '/guest/:code/menu', async (c) => {
  const code = guestCode(c);
  const store = cache(c.env);
  let menu = await store.get<Record<string, unknown> | { none: true }>('gmenu:' + code);
  if (!menu) {
    menu = (await rpc<Record<string, unknown> | null>(c.env, 'app_guest_menu', { p_code: code })) ?? { none: true };
    await store.set('gmenu:' + code, menu, 30);
  }
  if ('none' in menu) {
    // Guessing codes costs the guesser: a few misses a minute per network, then 429.
    await limit(c.env.RL_AUTH, 'gbad:' + c.ip, 'Too many requests. Wait a minute and try again.');
    throw new Fault(404, 'This table QR code is not active. Please ask the staff.', 'not_found');
  }
  return json(menu);
});

route('POST', '/guest/:code/requests', async (c) => {
  const code = guestCode(c);
  await limit(c.env.RL_AUTH, 'guest:' + c.ip, 'Too many requests. Wait a minute and try again.');
  const store = cache(c.env);
  if (await store.hit('guest:' + code, 3600) > 60) throw new Fault(429, 'This table has sent many requests. Please call your waiter.', 'rate_limited');
  const input = await body(c, z.object({
    id: uuid,
    kind: z.enum(['order', 'call', 'bill']),
    note: z.string().trim().max(300).default(''),
    lines: z.array(z.object({ item_id: uuid, qty: z.number().int().min(1).max(20), options: z.array(z.string().max(60)).max(20).default([]), note: z.string().max(140).default('') })).max(30).default([]),
  }), 20_000);
  const created = await rpc<{ id: string; restaurant_id: string; repeat: boolean }>(c.env, 'app_guest_request', {
    p_code: code, p_id: input.id, p_kind: input.kind, p_lines: input.lines, p_note: input.note,
  });
  if (!created.repeat) notify(c, created.restaurant_id, 0, 'guest', ['guest_request']);
  return json({ id: created.id }, created.repeat ? 200 : 201);
});

route('GET', '/guest/:code/status', async (c) => {
  const code = guestCode(c);
  const ids = (c.url.searchParams.get('ids') ?? '').split(',').filter((id) => uuid.safeParse(id).success).slice(0, 20);
  if (!ids.length) return json({ requests: [] });
  return json({ requests: await rpc(c.env, 'app_guest_status', { p_code: code, p_ids: ids }) });
});

// ---------------------------------------------------------------- dispatch

const compiled = routes.map(([method, path, handler]) => {
  const keys: string[] = [];
  const pattern = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  return { method, pattern, keys, handler };
});

export async function handleApi(request: Request, env: AppEnv, exec: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/v1/, '') || '/';
  const ip = request.headers.get('CF-Connecting-IP') ?? '127.0.0.1';
  const allowed = origins(env);
  const origin = request.headers.get('Origin');
  const cors: Record<string, string> = origin && allowed.includes(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
  try {
    if (request.method === 'OPTIONS') {
      if (!cors['Access-Control-Allow-Origin']) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE', 'Access-Control-Allow-Headers': 'Authorization,Content-Type,X-Clerk-Authorization', 'Access-Control-Max-Age': '600' } });
    }
    // Browsers attach Origin to cross-site requests; only our own origins may call the API from a page.
    if (origin && !allowed.includes(origin)) throw new Fault(403, 'Requests must come from AscelTable.', 'bad_origin');
    // Two windows per source IP: a 10-second burst cap and a per-minute ceiling.
    await limit(env.RL_BURST, 'ip:' + ip);
    await limit(env.RL_IP, 'ip:' + ip);
    if (path.startsWith('/guest/')) await limit(env.RL_PUBLIC, 'g:' + ip, 'Too many requests. Wait a minute and try again.');
    for (const r of compiled) {
      if (r.method !== request.method) continue;
      const m = r.pattern.exec(path);
      if (!m) continue;
      const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      if (params.rid && !uuid.safeParse(params.rid).success) throw new Fault(404, 'Not found.');
      const response = await r.handler({ request, env, exec, url, ip, params });
      if (response.status !== 101) for (const [k, v] of Object.entries(cors)) response.headers.set(k, v);
      return response;
    }
    throw new Fault(404, 'Not found.', 'not_found');
  } catch (error) {
    if (error instanceof Fault) {
      // Security-relevant refusals go to Workers Logs; the IP is stored only as a short keyed hash.
      if (error.status === 429 || error.code === 'bad_origin') {
        const who = await hashToken(env, 'ip:' + ip).then((h) => h.slice(0, 12), () => 'n/a');
        console.warn(JSON.stringify({ event: error.code, method: request.method, path: path.replace(/[0-9a-f-]{36}/g, ':id'), ip: who }));
      }
      const retry: Record<string, string> = error.status === 429 ? { 'Retry-After': '60' } : {};
      return json({ error: error.message, code: error.code }, error.status, { ...cors, ...retry });
    }
    console.error('api error', path, error instanceof Error ? error.stack : error);
    return json({ error: 'Something went wrong on our side. Try again.', code: 'server_error' }, 500, cors);
  }
}

export async function housekeeping(env: AppEnv) {
  const result = await rpc(env, 'app_housekeeping', {});
  console.log('housekeeping', JSON.stringify(result));
}

export type { ClerkUser };

// Browsers still report some legacy IANA aliases that PostgreSQL rejects.
const zoneAliases: Record<string, string> = { 'Asia/Calcutta': 'Asia/Kolkata', 'Asia/Katmandu': 'Asia/Kathmandu', 'Asia/Saigon': 'Asia/Ho_Chi_Minh', 'Asia/Rangoon': 'Asia/Yangon', 'Europe/Kiev': 'Europe/Kyiv', 'America/Buenos_Aires': 'America/Argentina/Buenos_Aires' };
const pgZone = (tz?: string) => (tz && /^[A-Za-z_]+(\/[A-Za-z_+-]+){0,2}$|^UTC$/.test(tz) ? zoneAliases[tz] ?? tz : 'UTC');
