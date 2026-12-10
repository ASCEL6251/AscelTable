import { useCallback, useEffect, useState } from 'react';
import { KeyRound, Lock, Mail, Pencil, Plus, ShieldCheck, Store, Trash2, Users } from 'lucide-react';
import { isDemo } from '../../client/api';
import { syncNow } from '../../client/sync';
import { saveRow } from '../../client/actions';
import { hashPin, useSession, validPin } from '../../client/session';
import { deleteLogin, listLogins, saveLogin, setServerPin, type StaffLogin } from '../../client/staffAccess';
import { live, settingsOf, sortBy, uid, useData } from '../../client/store';
import { roleLabels } from '../../lib/settings';
import type { Staff, StaffRole } from '../../lib/types';
import { initials } from './LockScreen';
import { updateRestaurant } from './SettingsView';
import { Btn, cx, Empty, Field, Modal, Toggle, toast, useAction } from './ui';

const colors = ['#254a37', '#7a4b2a', '#3d5a80', '#8c3b4a', '#5b4b8a', '#2f6f73', '#9a6b16', '#4a5d23'];

function useLogins() {
  const rid = useData((s) => s.restaurant?.id);
  const session = useSession();
  const [logins, setLogins] = useState<StaffLogin[] | null>(null);
  const [pins, setPins] = useState<Set<string> | null>(null);
  const [error, setError] = useState('');
  const can = !!rid && !!session.owner && !isDemo();
  const reload = useCallback(async () => {
    if (!can) return;
    try { const r = await listLogins(rid!); setLogins(r.logins); setPins(new Set(r.pins ?? [])); setError(''); } catch (e) { setError((e as Error).message); }
  }, [can, rid]);
  useEffect(() => { void reload(); }, [reload]);
  return { rid: rid!, can, logins, pins, error, reload };
}

export default function StaffManager() {
  const staff = useData((s) => sortBy(live(s.staff), (x) => (x.active ? '0' : '1') + x.role + x.name));
  const settings = useData(settingsOf);
  const access = useLogins();
  const [edit, setEdit] = useState<Partial<Staff> | null>(null);
  const [pinFor, setPinFor] = useState<Staff | null>(null);
  const loginOf = (id?: string) => access.logins?.find((l) => l.kind === 'staff' && l.staff_id === id);
  return <div className="view">
    <header className="view-head">
      <div><h1>Staff</h1><p className="muted">Give each person a role, a PIN for shared devices and, if you like, their own sign-in email. Only you, the owner, can change this.</p></div>
      <div className="head-actions"><Btn variant="primary" onClick={() => setEdit({ role: 'waiter', active: true })}><Plus size={16} /> Add staff</Btn></div>
    </header>
    {!staff.length ? <Empty icon={<Users size={28} />} title="No staff yet"><Btn variant="primary" onClick={() => setEdit({ role: 'waiter', active: true })}>Add the first person</Btn></Empty> :
      <div className="staff-grid">{staff.map((s) => {
        const login = loginOf(s.id);
        const noPin = access.pins && !access.pins.has(s.id);
        return <div key={s.id} className={cx('staff-card', !s.active && 'inactive', noPin && s.active && 'needs-pin')}>
          <button className="staff-card-main" onClick={() => setEdit(s)}>
            <span className="avatar" style={{ background: s.color }}>{initials(s.name)}</span>
            <span><strong>{s.name}</strong><small>{roleLabels[s.role]}{!s.active && ' · inactive'}{s.role === 'cashier' && !settings.features.cashierDesk && ' · cashier desk is off'}</small>
              {login && <small className={cx('login-tag', !login.enabled && 'off')}><Mail size={12} /> {login.email}{!login.enabled && ' · sign-in off'}{login.locked && ' · locked'}</small>}</span>
            <Pencil size={15} className="muted" />
          </button>
          {access.pins && <div className="staff-card-foot">
            <span className={cx('pin-state', noPin && 'missing')}><KeyRound size={13} /> {noPin ? 'PIN not set' : 'PIN set'}</span>
            <button className="link small" onClick={() => setPinFor(s)}>{noPin ? 'Set PIN' : 'Change PIN'}</button>
          </div>}
        </div>;
      })}</div>}
    {access.can && <RestaurantLogin access={access} />}
    {access.can && <SecurityCard />}
    {access.error && <p className="alert warn">{access.error}</p>}
    {pinFor && <PinModal staff={pinFor} rid={access.rid} onClose={() => { setPinFor(null); void access.reload(); }} />}
    {edit && <StaffEditor staff={edit} login={loginOf(edit.id)} access={access.can ? access : null} onClose={() => setEdit(null)} />}
  </div>;
}

function RestaurantLogin({ access }: { access: ReturnType<typeof useLogins> }) {
  const current = access.logins?.find((l) => l.kind === 'restaurant');
  const [open, setOpen] = useState(false);
  return <section className="card access-card">
    <div className="card-head"><div><h2><Store size={16} /> Restaurant sign-in</h2><p className="muted small">One shared email and password for the restaurant’s tablets. After signing in, each person picks their name and enters their own PIN. It never opens the owner dashboard.</p></div>
      <Btn variant={current ? 'soft' : 'primary'} size="sm" onClick={() => setOpen(true)}>{current ? 'Change' : 'Set up'}</Btn></div>
    {current ? <p className="access-line"><Mail size={14} /> <b>{current.email}</b> <span className={cx('st-chip', current.enabled ? 'ok' : 'off')}>{current.enabled ? 'On' : 'Off'}</span>{current.locked && <span className="st-chip off">Locked after wrong passwords</span>}
      {current.last_login_at && <span className="muted small">Last used {new Date(current.last_login_at).toLocaleString()}</span>}</p>
      : <p className="muted small">Not set up. Devices can still join with a pairing code from Settings → Devices.</p>}
    {open && <LoginModal title="Restaurant sign-in" kind="restaurant" rid={access.rid} login={current} onClose={() => setOpen(false)} onSaved={access.reload} />}
  </section>;
}

function LoginModal({ title, kind, rid, staffId, login, onClose, onSaved }: { title: string; kind: 'restaurant' | 'staff'; rid: string; staffId?: string; login?: StaffLogin; onClose: () => void; onSaved: () => Promise<void> }) {
  const [email, setEmail] = useState(login?.email ?? '');
  const [password, setPassword] = useState('');
  const [enabled, setEnabled] = useState(login?.enabled ?? true);
  const [busy, run] = useAction();
  const save = () => run(async () => {
    if (!login && !password) throw new Error('Set a password.');
    await saveLogin(rid, { kind, staff_id: staffId, email, password: password || undefined, enabled });
    await onSaved(); onClose();
  }, 'Sign-in saved');
  const remove = () => run(async () => { await deleteLogin(rid, login!.id); await onSaved(); onClose(); }, 'Sign-in removed');
  return <Modal title={title} onClose={onClose} footer={<>
    {login && <Btn variant="danger" onClick={remove}><Trash2 size={15} /> Remove</Btn>}
    <span className="grow" /><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn variant="primary" busy={busy} onClick={save}>Save</Btn>
  </>}>
    <Field label="Sign-in email"><input type="email" autoComplete="off" value={email} maxLength={200} onChange={(e) => setEmail(e.target.value)} placeholder={kind === 'restaurant' ? 'tablets@yourrestaurant.com' : 'name@example.com'} /></Field>
    <Field label={login ? 'New password' : 'Password'} hint={login ? 'Leave empty to keep the current password. Passwords are stored encrypted, so nobody can read them, not even you.' : 'At least 8 characters. Share it privately.'}>
      <input type="password" autoComplete="new-password" value={password} maxLength={128} onChange={(e) => setPassword(e.target.value)} />
    </Field>
    <Toggle checked={enabled} onChange={setEnabled} label="Allow sign-in" hint="Turn off to stop this login at once. Five wrong passwords lock it for 15 minutes." />
  </Modal>;
}

function SecurityCard() {
  const settings = useData(settingsOf);
  const restaurant = useData((s) => s.restaurant);
  const [busy, run] = useAction();
  const setLock = (lockAfterMinutes: number) => run(async () => { await updateRestaurant(restaurant!.id, { settings: { ...settings, lockAfterMinutes } }); }, 'Saved');
  return <section className="card access-card">
    <div className="card-head"><div><h2><ShieldCheck size={16} /> Security</h2><p className="muted small">What staff can and cannot do is checked by the server, not only on the device.</p></div></div>
    <ul className="access-rules">
      <li><Lock size={14} /> Staff never see the owner dashboard: menu, floor plan, staff, settings and reports need your owner account.</li>
      <li><KeyRound size={14} /> PINs and passwords are checked by the server. Five wrong PINs lock that person for 5 minutes.</li>
      <li><ShieldCheck size={14} /> Each change is signed with the person who made it. A device can’t pretend to be someone else.</li>
    </ul>
    <Field label="Lock shared devices after inactivity" hint="Staff must enter their PIN again after this time.">
      <select disabled={busy} value={settings.lockAfterMinutes} onChange={(e) => setLock(Number(e.target.value))}>
        <option value={0}>Never</option><option value={2}>2 minutes</option><option value={5}>5 minutes</option><option value={15}>15 minutes</option><option value={60}>1 hour</option>
      </select>
    </Field>
  </section>;
}

export function StaffEditor({ staff, login, access, onClose }: { staff: Partial<Staff>; login?: StaffLogin; access?: ReturnType<typeof useLogins> | null; onClose: () => void }) {
  const settings = useData(settingsOf);
  const rid = useData((s) => s.restaurant?.id);
  const [name, setName] = useState(staff.name ?? '');
  const [role, setRole] = useState<StaffRole>(staff.role ?? 'waiter');
  const [color, setColor] = useState(staff.color ?? colors[Math.floor(Math.random() * colors.length)]);
  const [active, setActive] = useState(staff.active ?? true);
  const [pin, setPin] = useState('');
  const [email, setEmail] = useState(login?.email ?? '');
  const [password, setPassword] = useState('');
  const [canSignIn, setCanSignIn] = useState(login?.enabled ?? true);
  const [enableDesk, setEnableDesk] = useState(true);
  const deskOff = role === 'cashier' && !settings.features.cashierDesk;
  const [busy, run] = useAction();
  const isNew = !staff.id;
  const hasPin = staff.id && access?.pins ? access.pins.has(staff.id) : undefined;
  const save = () => run(async () => {
    if (!name.trim()) throw new Error('Enter a name.');
    if ((isNew || pin) && !validPin(pin)) throw new Error('PIN must be exactly 4 digits.');
    if (pin && /^(\d)\1{3}$|^(0123|1234|2345|3456|4567|5678|6789)$/.test(pin)) throw new Error('Choose a less obvious PIN.');
    if (access && email.trim() && !login && !password) throw new Error('Set a password for this person’s sign-in.');
    if (deskOff && !enableDesk) throw new Error('A cashier has no screens while the cashier desk is off. Turn it on or pick another role.');
    const row: Record<string, unknown> & { id: string } = { id: staff.id ?? uid(), name: name.trim(), role, color, active };
    if (pin) row.pin_hash = await hashPin(pin);
    if (isNew) Object.assign(row, { sort: 0, deleted: false });
    await saveRow('staff', row);
    if (pin && rid && !isDemo()) {
      await setServerPin(rid, row.id, pin).catch(() => { throw new Error('Saved, but the PIN could not reach the server. Connect to the internet and set the PIN again.'); });
    }
    if (pin) await access?.reload();
    if (deskOff && enableDesk && rid) await updateRestaurant(rid, { settings: { features: { ...settings.features, cashierDesk: true } } });
    if (access) {
      if (email.trim()) {
        if (email.trim().toLowerCase() !== login?.email || password || canSignIn !== login?.enabled) {
          const input = { kind: 'staff' as const, staff_id: row.id, email: email.trim(), password: password || undefined, enabled: canSignIn && active };
          // A new person must reach the server before their sign-in can point at them.
          if (isNew) await syncNow();
          try { await saveLogin(access.rid, input); }
          catch (e) {
            if (!isNew || !/staff/i.test((e as Error).message)) throw e;
            await new Promise((r) => setTimeout(r, 1500)); await syncNow(); await saveLogin(access.rid, input);
          }
        }
      } else if (login) await deleteLogin(access.rid, login.id);
      await access.reload();
    }
    onClose();
  }, isNew ? 'Staff added' : 'Saved');
  const remove = () => run(async () => {
    await saveRow('staff', { id: staff.id!, deleted: true, active: false });
    if (login && access) { await deleteLogin(access.rid, login.id).catch(() => toast('The sign-in could not be removed. Try again online.', 'error')); await access.reload(); }
    onClose();
  }, 'Removed');
  const roles: [StaffRole, string][] = [['waiter', 'Takes orders, sends KOTs' + (settings.permissions.waiter.generateBill ? ', can bill' : '')], ['kitchen', 'Kitchen display: sees orders, marks them cooking and ready'], ['cashier', settings.features.cashierDesk ? 'Bills and payments' : 'Turn on the cashier desk in Settings'], ['manager', 'Everything on the floor, not the owner dashboard']];
  return <Modal title={isNew ? 'Add staff' : `Edit ${staff.name}`} onClose={onClose} footer={<>
    {!isNew && <Btn variant="danger" onClick={remove}>Remove</Btn>}
    <span className="grow" /><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn variant="primary" busy={busy} onClick={save}>Save</Btn>
  </>}>
    <Field label="Name"><input autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
    <fieldset className="role-pick"><legend>Role</legend>
      {roles.map(([r, hint]) => <label key={r} className={cx('opt', role === r && 'on')}><input type="radio" name="role" checked={role === r} onChange={() => setRole(r)} /><span><b>{roleLabels[r]}</b><small>{hint}</small></span></label>)}
    </fieldset>
    {deskOff && <div className="alert warn"><span><b>The cashier desk is turned off.</b> A cashier has no screens without it.</span>
      <Toggle checked={enableDesk} onChange={setEnableDesk} label="Turn on the cashier desk when I save" /></div>}
    <Field label={isNew ? '4-digit PIN' : hasPin === false ? 'Set a 4-digit PIN (required to unlock)' : 'Change PIN'} hint={isNew ? 'Used to unlock the app on any device. Share it privately.' : hasPin === false ? 'This person can’t unlock the app until you set a PIN.' : 'Leave empty to keep the current PIN.'}>
      <div className="row"><KeyRound size={16} className="muted" /><input inputMode="numeric" autoComplete="off" maxLength={4} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} className="pin-input" placeholder="••••" /></div>
    </Field>
    {access && <fieldset className="signin-box"><legend><Mail size={14} /> Own sign-in (optional)</legend>
      <p className="muted small">Lets {name || 'this person'} sign in on any phone or tablet with an email and password. They only get their role’s screens.</p>
      <Field label="Email"><input type="email" autoComplete="off" value={email} maxLength={200} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" /></Field>
      {email.trim() && <>
        <Field label={login ? 'New password' : 'Password'} hint={login ? 'Leave empty to keep it. Nobody can read a saved password.' : 'At least 8 characters.'}><input type="password" autoComplete="new-password" value={password} maxLength={128} onChange={(e) => setPassword(e.target.value)} /></Field>
        <Toggle checked={canSignIn} onChange={setCanSignIn} label="Allow sign-in" hint={login?.locked ? 'Locked for 15 minutes after wrong passwords. Setting a new password unlocks it.' : 'Turn off to block this person at once.'} />
      </>}
    </fieldset>}
    <Field label="Colour"><div className="swatches">{colors.map((c) => <button key={c} className={cx('swatch', color === c && 'on')} style={{ background: c }} onClick={() => setColor(c)} aria-label={c} />)}</div></Field>
    {!isNew && <Toggle checked={active} onChange={setActive} label="Active" hint="Inactive staff cannot sign in." />}
  </Modal>;
}

function PinModal({ staff, rid, onClose }: { staff: Staff; rid: string; onClose: () => void }) {
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [busy, run] = useAction();
  const save = () => run(async () => {
    if (!validPin(pin)) throw new Error('PIN must be exactly 4 digits.');
    if (/^(\d)\1{3}$|^(0123|1234|2345|3456|4567|5678|6789)$/.test(pin)) throw new Error('Choose a less obvious PIN.');
    if (pin !== again) throw new Error('The two PINs don’t match.');
    await saveRow('staff', { id: staff.id, pin_hash: await hashPin(pin) });
    await setServerPin(rid, staff.id, pin);
    onClose();
  }, `PIN saved for ${staff.name}`);
  return <Modal title={`PIN for ${staff.name}`} onClose={onClose} footer={<><span className="grow" /><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn variant="primary" busy={busy} disabled={pin.length !== 4 || again.length !== 4} onClick={save}>Save PIN</Btn></>}>
    <p className="muted small">{staff.name} enters this 4-digit PIN to unlock the app on their phone or a shared tablet. Tell them privately. Setting a new PIN also clears any lock from wrong tries.</p>
    <Field label="New PIN"><input autoFocus inputMode="numeric" autoComplete="off" maxLength={4} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} className="pin-input" placeholder="••••" /></Field>
    <Field label="Repeat PIN"><input inputMode="numeric" autoComplete="off" maxLength={4} value={again} onChange={(e) => setAgain(e.target.value.replace(/\D/g, ''))} className="pin-input" placeholder="••••" onKeyDown={(e) => { if (e.key === 'Enter') void save(); }} /></Field>
  </Modal>;
}
