import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChefHat, ConciergeBell, Copy, Dices, Eye, EyeOff, KeyRound, Lock, Mail, Pencil, Plus, Receipt, Share2, ShieldCheck, Smartphone, Store, Trash2, UserPlus, Users } from 'lucide-react';
import { isDemo, type ApiError } from '../../client/api';
import { saveRow } from '../../client/actions';
import { hashPin, useSession, validPin } from '../../client/session';
import { deleteLogin, listLogins, randomPassword, randomPin, saveLogin, saveStaff, setServerPin, weakPin, type LoginChange, type StaffLogin } from '../../client/staffAccess';
import { live, settingsOf, sortBy, uid, useData } from '../../client/store';
import { roleLabels } from '../../lib/settings';
import type { Staff, StaffRole } from '../../lib/types';
import { initials } from './LockScreen';
import { updateRestaurant } from './SettingsView';
import { Btn, Confirm, cx, Empty, Field, Modal, Toggle, toast, useAction } from './ui';

const colors = ['#254a37', '#7a4b2a', '#467758', '#8c3b4a', '#548164', '#2f6f73', '#9a6b16', '#4a5d23'];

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
  const [editKey, setEditKey] = useState(0);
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
    {edit && <StaffEditor key={editKey} staff={edit} login={loginOf(edit.id)} access={access.can ? access : null} onClose={() => setEdit(null)} onAnother={(role) => { setEdit({ role, active: true }); setEditKey((k) => k + 1); }} />}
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

type Issued = { name: string; role: StaffRole; pin?: string; email?: string; password?: string };
const roleIcons: Record<StaffRole, typeof ChefHat> = { waiter: ConciergeBell, kitchen: ChefHat, cashier: Receipt, manager: ShieldCheck };

export function StaffEditor({ staff, login, access, onClose, onAnother }: { staff: Partial<Staff>; login?: StaffLogin; access?: ReturnType<typeof useLogins> | null; onClose: () => void; onAnother?: (role: StaffRole) => void }) {
  const settings = useData(settingsOf);
  const rid = useData((s) => s.restaurant?.id);
  const isNew = !staff.id;
  const [id] = useState(() => staff.id ?? uid());
  const [name, setName] = useState(staff.name ?? '');
  const [role, setRole] = useState<StaffRole>(staff.role ?? 'waiter');
  const [color, setColor] = useState(staff.color ?? colors[Math.floor(Math.random() * colors.length)]);
  const [active, setActive] = useState(staff.active ?? true);
  // New people get a random PIN at once: one less thing to type, and never an easy one.
  const [pin, setPin] = useState(() => (isNew ? randomPin() : ''));
  const [showPin, setShowPin] = useState(isNew);
  const [ownLogin, setOwnLogin] = useState(!!login);
  const [email, setEmail] = useState(login?.email ?? '');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [canSignIn, setCanSignIn] = useState(login?.enabled ?? true);
  const [enableDesk, setEnableDesk] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [issued, setIssued] = useState<Issued | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  // The dialog takes focus when it opens; hand it to the name box straight after.
  useEffect(() => { if (isNew) { const t = setTimeout(() => nameRef.current?.focus(), 30); return () => clearTimeout(t); } }, [isNew]);
  const deskOff = role === 'cashier' && !settings.features.cashierDesk;
  const [busy, run] = useAction();
  const hasPin = staff.id && access?.pins ? access.pins.has(staff.id) : undefined;
  const online = !!access && !isDemo();
  const newLogin = ownLogin && !login;

  const check = () => {
    const e: Record<string, string> = {};
    if (!name.trim()) e.name = 'Enter a name.';
    if ((isNew || pin) && !validPin(pin)) e.pin = 'Use exactly 4 digits.';
    else if (pin && weakPin(pin)) e.pin = 'Too easy to guess. Tap the dice for a random PIN.';
    if (online && ownLogin) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) e.email = 'Enter a valid email.';
      if (newLogin && !password) e.password = 'Set a password, or tap the dice to make one.';
      else if (password && password.length < 8) e.password = 'Use at least 8 characters.';
      else if (password && pin && password.includes(pin)) e.password = 'The password must not contain the PIN.';
    }
    setErrors(e);
    return !Object.keys(e).length;
  };

  const save = () => run(async () => {
    if (!check()) return;
    if (deskOff && !enableDesk) { setErrors({ role: 'A cashier has no screens while the cashier desk is off. Turn it on or pick another role.' }); return; }
    const pinHash = pin ? await hashPin(pin) : undefined;
    const loginChange: LoginChange = !online ? { action: 'keep' }
      : ownLogin ? { action: 'set', email: email.trim().toLowerCase(), password: password || undefined, enabled: canSignIn }
        : login ? { action: 'remove' } : { action: 'keep' };
    if (online) {
      try {
        await saveStaff(access!.rid, id, { name: name.trim(), role, color, active, pin: pin || undefined, pin_hash: pinHash, login: loginChange });
      } catch (err) {
        const code = (err as ApiError).code;
        const field = code === 'email_in_use' ? 'email' : code === 'weak_password' || code === 'password_required' ? 'password' : code === 'weak_pin' || code === 'pin_required' ? 'pin' : '';
        if (field) { setErrors({ [field]: (err as Error).message }); return; }
        throw err;
      }
    }
    // Show it here at once; the server already has it, so the sync is only a confirmation.
    const row: Record<string, unknown> & { id: string } = { id, name: name.trim(), role, color, active };
    if (pinHash) row.pin_hash = pinHash;
    if (isNew) Object.assign(row, { sort: 0, deleted: false });
    await saveRow('staff', row);
    if (deskOff && enableDesk && rid) await updateRestaurant(rid, { settings: { features: { ...settings.features, cashierDesk: true } } });
    await access?.reload();
    const loginSet = loginChange.action === 'set';
    if (isNew || pin || (loginSet && password)) {
      setIssued({ name: name.trim(), role, pin: pin || undefined, email: loginSet ? loginChange.email : undefined, password: loginSet ? password || undefined : undefined });
    } else { toast('Saved'); onClose(); }
  });

  const remove = () => run(async () => {
    if (online && staff.id) await saveStaff(access!.rid, staff.id, { name: staff.name ?? name, role, color, active: false, login: login ? { action: 'remove' } : { action: 'keep' } });
    await saveRow('staff', { id: staff.id!, deleted: true, active: false });
    await access?.reload();
    onClose();
  }, 'Removed');

  if (issued) return <IssuedCard issued={issued} isNew={isNew} onDone={onClose} onAnother={isNew && onAnother ? () => onAnother(issued.role) : undefined} />;

  const roleHints: Record<StaffRole, string> = { waiter: 'Orders and KOTs' + (settings.permissions.waiter.generateBill ? ', bills' : ''), kitchen: 'Kitchen display', cashier: settings.features.cashierDesk ? 'Bills and payments' : 'Needs the cashier desk', manager: 'All floor screens' };
  return <Modal className="staff-modal" title={isNew ? 'Add staff' : `Edit ${staff.name}`} subtitle={isNew ? 'Name, role, done. A PIN is ready for them.' : undefined} onClose={onClose} footer={<>
    {!isNew && <Btn variant="danger" onClick={() => setConfirmRemove(true)}><Trash2 size={15} /> Remove</Btn>}
    <span className="grow" /><Btn variant="ghost" onClick={onClose}>Cancel</Btn>
    <Btn variant="primary" busy={busy} onClick={save}>{isNew ? <><UserPlus size={16} /> Add {name.trim().split(' ')[0] || 'person'}</> : 'Save'}</Btn>
  </>}>
    <form className="staff-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className="sf-who">
        <span className="avatar xl" style={{ background: color }}>{initials(name || '?')}</span>
        <div className="sf-name">
          <Field label="Name" error={errors.name}><input ref={nameRef} value={name} maxLength={80} autoComplete="off" placeholder="e.g. Riya Das" onChange={(e) => { setName(e.target.value); setErrors((x) => ({ ...x, name: '' })); }} /></Field>
          <div className="swatches sm" role="radiogroup" aria-label="Colour">{colors.map((c) => <button type="button" key={c} role="radio" aria-checked={color === c} className={cx('swatch', color === c && 'on')} style={{ background: c }} onClick={() => setColor(c)} aria-label={`Colour ${c}`} />)}</div>
        </div>
      </div>

      <div className="sf-roles" role="radiogroup" aria-label="Role">
        {(['waiter', 'kitchen', 'cashier', 'manager'] as StaffRole[]).map((r) => { const Icon = roleIcons[r]; return <button type="button" key={r} role="radio" aria-checked={role === r} className={cx('sf-role', role === r && 'on')} onClick={() => { setRole(r); setErrors((x) => ({ ...x, role: '' })); }}>
          <Icon size={20} /><b>{roleLabels[r]}</b><small>{roleHints[r]}</small></button>; })}
      </div>
      {errors.role && <p className="field-error">{errors.role}</p>}
      {deskOff && <div className="alert warn"><span><b>The cashier desk is off.</b> A cashier has no screens without it.</span>
        <Toggle checked={enableDesk} onChange={setEnableDesk} label="Turn it on when I save" /></div>}

      <Field label={isNew ? 'PIN' : hasPin === false ? 'PIN (not set yet)' : 'New PIN'} error={errors.pin}
        hint={isNew ? 'Unlocks the app on any device. You can change it.' : hasPin === false ? 'They can’t unlock the app until you set one.' : 'Leave empty to keep the current PIN.'}>
        <div className="secret-row">
          <input className="pin-input" inputMode="numeric" autoComplete="off" maxLength={4} type={showPin ? 'text' : 'password'} value={pin} placeholder="••••"
            onChange={(e) => { setPin(e.target.value.replace(/\D/g, '')); setErrors((x) => ({ ...x, pin: '' })); }} aria-label="PIN" />
          <button type="button" className="icon-btn" aria-label={showPin ? 'Hide PIN' : 'Show PIN'} onClick={() => setShowPin(!showPin)}>{showPin ? <EyeOff size={16} /> : <Eye size={16} />}</button>
          <button type="button" className="icon-btn" aria-label="Random PIN" title="Random PIN" onClick={() => { setPin(randomPin()); setShowPin(true); setErrors((x) => ({ ...x, pin: '' })); }}><Dices size={16} /></button>
        </div>
      </Field>

      {online && <div className={cx('sf-login', ownLogin && 'on')}>
        <Toggle checked={ownLogin} onChange={(v) => { setOwnLogin(v); setErrors({}); }} label={<><Smartphone size={15} /> Sign in on their own phone</>}
          hint={ownLogin ? 'They sign in once with this email and stay signed in. Only their role’s screens open.' : 'Optional. Without it they use a shared tablet and their PIN.'} />
        {ownLogin && <div className="sf-login-fields">
          <Field label="Email" error={errors.email}><input type="email" autoComplete="off" value={email} maxLength={200} placeholder="name@gmail.com" onChange={(e) => { setEmail(e.target.value); setErrors((x) => ({ ...x, email: '' })); }} /></Field>
          <Field label={login ? 'New password' : 'Password'} error={errors.password} hint={login ? 'Leave empty to keep it. Nobody can read a saved password.' : 'At least 8 characters. Tap the dice for a strong one.'}>
            <div className="secret-row">
              <input type={showPw ? 'text' : 'password'} autoComplete="new-password" value={password} maxLength={128} onChange={(e) => { setPassword(e.target.value); setErrors((x) => ({ ...x, password: '' })); }} />
              <button type="button" className="icon-btn" aria-label={showPw ? 'Hide password' : 'Show password'} onClick={() => setShowPw(!showPw)}>{showPw ? <EyeOff size={16} /> : <Eye size={16} />}</button>
              <button type="button" className="icon-btn" aria-label="Random password" title="Strong random password" onClick={() => { setPassword(randomPassword()); setShowPw(true); setErrors((x) => ({ ...x, password: '' })); }}><Dices size={16} /></button>
            </div>
          </Field>
          {login && <Toggle checked={canSignIn} onChange={setCanSignIn} label="Allow sign-in" hint={login.locked ? 'Locked for 15 minutes after wrong passwords. A new password unlocks it.' : 'Turn off to block them at once.'} />}
        </div>}
      </div>}

      {!isNew && <Toggle checked={active} onChange={setActive} label="Active" hint="Inactive staff can’t unlock or sign in." />}
      <button type="submit" hidden />
    </form>
    {confirmRemove && <Confirm danger title={`Remove ${staff.name}?`} body="They can no longer unlock the app or sign in. Their past orders and bills stay." confirm="Remove" onConfirm={remove} onClose={() => setConfirmRemove(false)} />}
  </Modal>;
}

function IssuedCard({ issued, isNew, onDone, onAnother }: { issued: Issued; isNew: boolean; onDone: () => void; onAnother?: () => void }) {
  const restaurant = useData((s) => s.restaurant?.name ?? 'AscelTable');
  const [copied, setCopied] = useState(false);
  const link = `${location.origin}/app`;
  const text = [`${restaurant} on AscelTable`, `Name: ${issued.name} (${roleLabels[issued.role]})`, issued.pin && `PIN: ${issued.pin}`,
    issued.email && `Sign in: ${link}`, issued.email && `Email: ${issued.email}`, issued.password && `Password: ${issued.password}`].filter(Boolean).join('\n');
  const copy = async () => { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); };
  const share = async () => { try { await navigator.share({ title: `${restaurant} sign-in`, text }); } catch { /* closed */ } };
  return <Modal className="staff-modal" title={isNew ? `${issued.name} is ready` : 'Saved'} onClose={onDone} footer={<>
    {onAnother && <Btn variant="ghost" onClick={onAnother}><UserPlus size={16} /> Add another</Btn>}
    <span className="grow" /><Btn variant="primary" onClick={onDone}>Done</Btn>
  </>}>
    <div className="issued">
      <span className="issued-check"><Check size={22} /></span>
      <p>Give these to {issued.name.split(' ')[0]} in person or in a private message. <b>You won’t see them again</b>; you can always set new ones.</p>
      <dl className="issued-list">
        <div><dt>Role</dt><dd>{roleLabels[issued.role]}</dd></div>
        {issued.pin && <div><dt>PIN</dt><dd className="mono big">{issued.pin}</dd></div>}
        {issued.email && <div><dt>Email</dt><dd>{issued.email}</dd></div>}
        {issued.password && <div><dt>Password</dt><dd className="mono">{issued.password}</dd></div>}
        {issued.email && <div><dt>Sign in at</dt><dd>{link.replace(/^https?:\/\//, '')}</dd></div>}
      </dl>
      <div className="issued-actions">
        <Btn onClick={copy}>{copied ? <><Check size={15} /> Copied</> : <><Copy size={15} /> Copy</>}</Btn>
        {'share' in navigator && <Btn onClick={share}><Share2 size={15} /> Share</Btn>}
      </div>
    </div>
  </Modal>;
}

function PinModal({ staff, rid, onClose }: { staff: Staff; rid: string; onClose: () => void }) {
  const [pin, setPin] = useState('');
  const [again, setAgain] = useState('');
  const [busy, run] = useAction();
  const save = () => run(async () => {
    if (!validPin(pin)) throw new Error('PIN must be exactly 4 digits.');
    if (weakPin(pin)) throw new Error('That PIN is too easy to guess. Pick another.');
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
