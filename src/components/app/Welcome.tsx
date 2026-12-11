import { useEffect, useState } from 'react';
import { ArrowRight, Building2, ChefHat, KeyRound, LogIn, Mail, Plus, ShieldCheck, Smartphone, Store, UserPlus } from 'lucide-react';
import { api } from '../../client/api';
import { keepStaff, rememberStaff, saveStaffToken, signInStaff } from '../../client/session';
import { staffLogin } from '../../client/staffAccess';
import type { ClerkLike } from '../../client/clerk';
import type { DeviceSession, Me, StaffAccess } from '../../lib/types';
import { roleLabels } from '../../lib/settings';
import { Btn, cx, Field, toast, useAction } from './ui';

export function Welcome({ clerk, me, refreshMe, onDevice, notice, onReset, onCancel }: { clerk: ClerkLike | null; me: Me | null; refreshMe: () => Promise<Me | null>; onDevice: (d: DeviceSession) => Promise<void>; notice?: string; onReset?: () => void; onCancel?: () => void }) {
  const params = new URLSearchParams(location.search);
  const [code, setCode] = useState(params.get('code') ?? '');
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [tab, setTab] = useState<'owner' | 'staff'>(params.has('staff') || params.has('code') ? 'staff' : 'owner');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [picked, setPicked] = useState<StaffAccess | null>(null);
  const [keep, setKeep] = useState(true);
  const [showShared, setShowShared] = useState(params.has('staff'));
  const [busy, run] = useAction();
  const signedIn = !!clerk?.user;

  useEffect(() => { if (params.get('code')) document.getElementById('pair-code')?.focus(); }, []);

  const pair = () => run(async () => {
    const { device } = await api<{ device: DeviceSession }>('/pair', { method: 'POST', auth: 'none', body: { code } });
    history.replaceState(null, '', '/app');
    await onDevice(device);
    toast(`Paired with ${device.restaurant_name}`);
  });
  const loginStaff = (asEmail = email.trim()) => run(async () => {
    const { device, staff } = await staffLogin(asEmail, password, keep);
    history.replaceState(null, '', '/app');
    // Saved before switching devices: switching may reload the page.
    if (staff) { saveStaffToken(staff.id, { token: staff.token, expires_at: staff.expires_at }); rememberStaff(staff); if (keep) keepStaff(staff); }
    await onDevice(device);
    if (staff) { signInStaff(staff); if (keep) keepStaff(staff); toast(`Signed in as ${staff.name}`); }
    else toast(`Signed in to ${device.restaurant_name}`);
  });
  const useHere = (restaurantId: string) => run(async () => {
    const { device } = await api<{ device: DeviceSession }>(`/restaurants/${restaurantId}/devices`, { method: 'POST', auth: 'clerk', body: { name: deviceLabel(), mode: 'any' } });
    await onDevice(device);
  });
  const create = () => run(async () => {
    const raw = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const tz = raw === 'Asia/Calcutta' ? 'Asia/Kolkata' : raw;
    const india = /Calcutta|Kolkata/.test(tz);
    const { device } = await api<{ device: DeviceSession }>('/restaurants', {
      method: 'POST', auth: 'clerk',
      body: { name, deviceName: deviceLabel(), settings: { timezone: tz, ...(india ? {} : { currency: guessCurrency(tz), locale: navigator.language, tax: { mode: 'exclusive', defaultRate: 0, split: false, splitNames: ['CGST', 'SGST'], label: 'Tax' }, taxIdLabel: 'Tax ID' }) } },
    });
    await refreshMe();
    await onDevice(device);
  });

  return <div className="welcome">
    <div className="welcome-art" aria-hidden="true"><img className="brand-watermark" src="/brand/ascelstack-light.svg" alt="" />
      <div className="auth-art-copy">
        <p className="auth-kicker"><i />Restaurant operations, in sync</p>
        <h2>Every table.<em>In service.</em></h2>
        <ul className="auth-points"><li>Orders, kitchen tickets and bills stay in step</li><li>Keeps working offline, syncs when you are back</li><li>Staff only see the screens for their role</li></ul>
      </div>
    </div>
    <main className="welcome-panel">
      <a href="/" className="brand-row"><img src="/mark.svg" width="34" height="34" alt="" /><span>Ascel<b>Table</b></span></a>
      {notice && <div className="notice notice-warn">{notice}{onReset && <button className="link" onClick={onReset}>Reset this device</button>}</div>}

      {signedIn && me ? <section className="welcome-section">
        <h1>Hello{me.user.name ? ', ' + me.user.name.split(' ')[0] : ''}</h1>
        <p className="lede">Choose where to work on this device.</p>
        {!!me.memberships.length && <div className="choice-group"><h2 className="choice-title">Your restaurants</h2><div className="choice-list">
          {me.memberships.map((m) => <button key={m.restaurant_id} className="choice" disabled={busy} onClick={() => useHere(m.restaurant_id)}>
            <Building2 size={20} /><span><strong>{m.name}</strong><small>{m.role === 'owner' ? 'Owner' : 'Manager'}{m.onboarded ? '' : ' · setup not finished'}</small></span><ArrowRight size={18} />
          </button>)}
        </div></div>}
        {!!me.staff?.length && <div className="choice-group"><h2 className="choice-title">Where you work</h2><div className="choice-list">
          {me.staff.map((a) => <div key={a.staff_id} className={cx('choice-wrap', picked?.staff_id === a.staff_id && 'open')}>
            <button className="choice" disabled={busy} onClick={() => { setPicked(picked?.staff_id === a.staff_id ? null : a); setPassword(''); }}>
              {a.role === 'kitchen' ? <ChefHat size={20} /> : <Store size={20} />}<span><strong>{a.restaurant_name}</strong><small>{a.staff_name} · {roleLabels[a.role]}</small></span><ArrowRight size={18} />
            </button>
            {picked?.staff_id === a.staff_id && <form className="choice-pass" onSubmit={(e) => { e.preventDefault(); void loginStaff(me.user.email); }}>
              <Field label={`Password for ${a.restaurant_name}`} hint="The password the owner set for you."><input type="password" autoFocus autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} maxLength={128} /></Field>
              <label className="keep-check"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /><span><b>Keep me signed in on this device</b><small>For your own phone. Leave off on shared tablets.</small></span></label>
            <Btn variant="primary" type="submit" busy={busy} disabled={!password}><LogIn size={16} /> Open {roleLabels[a.role].toLowerCase()} screens</Btn>
            </form>}
          </div>)}
        </div></div>}
        {!me.memberships.length && !me.staff?.length && <div className="notice">
          <b>No restaurant has given {me.user.email} access yet.</b> Ask the owner to add this email under <b>Staff → Own sign-in</b>, then reload this page. Starting your own restaurant? Create it below.
        </div>}
        {(creating || (!me.memberships.length && !me.staff?.length)) ? <form className="create-form" onSubmit={(e) => { e.preventDefault(); void create(); }}>
          <h2>{me.memberships.length ? 'Add another restaurant' : 'Set up your own restaurant'}</h2>
          <Field label="Restaurant name"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Juniper House" maxLength={120} required /></Field>
          <Btn variant="primary" size="lg" type="submit" busy={busy} disabled={name.trim().length < 2}>Create workspace <ArrowRight size={18} /></Btn>
        </form> : <Btn variant="ghost" onClick={() => setCreating(true)}><Plus size={16} /> Add a restaurant you own</Btn>}
        {showShared ? <div className="pair-box"><h2><KeyRound size={18} /> Restaurant or staff password</h2>
          <form className="staff-login" onSubmit={(e) => { e.preventDefault(); void loginStaff(); }}>
            <Field label="Email"><input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@restaurant.com" required maxLength={200} /></Field>
            <Field label="Password"><input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required maxLength={128} /></Field>
            <label className="keep-check"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /><span><b>Keep me signed in on this device</b><small>For your own phone. Leave off on shared tablets.</small></span></label>
            <Btn variant="primary" size="lg" type="submit" busy={busy} disabled={!email.includes('@') || !password}><Mail size={18} /> Sign in</Btn>
          </form></div>
          : <button className="link small" onClick={() => setShowShared(true)}>Use a restaurant or staff password instead</button>}
        <div className="welcome-foot">
          {onCancel && <button className="link small" onClick={onCancel}>Cancel and go back</button>}
          <button className="link small" onClick={() => clerk?.signOut({ redirectUrl: '/app' })}>Sign out of {me.user.email}</button>
        </div>
      </section> : <section className="welcome-section">
        <h1>Run your restaurant, <i>even offline.</i></h1>
        <div className="sign-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'owner'} className={cx(tab === 'owner' && 'on')} onClick={() => setTab('owner')}><ShieldCheck size={16} /> Account</button>
          <button role="tab" aria-selected={tab === 'staff'} className={cx(tab === 'staff' && 'on')} onClick={() => setTab('staff')}><Store size={16} /> Restaurant &amp; staff</button>
        </div>
        {tab === 'owner' ? <>
          <p className="lede">Owners, managers and staff sign in here. New? Create an account with the email your owner gave you, or start your own restaurant.</p>
          <div className="welcome-actions">
            <a className="btn btn-primary btn-lg" href="/sign-up?redirect_url=/app"><UserPlus size={18} /> Create account</a>
            <a className="btn btn-soft btn-lg" href="/sign-in?redirect_url=/app"><LogIn size={18} /> Sign in</a>
          </div>
        </> : <>
          <p className="lede">Staff can also <a href="/sign-in?redirect_url=/app">sign in with Google or email</a> using the address the owner added. Or use the restaurant or staff password below.</p>
          <form className="staff-login" onSubmit={(e) => { e.preventDefault(); void loginStaff(); }}>
            <Field label="Email"><input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@restaurant.com" required maxLength={200} /></Field>
            <Field label="Password"><input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required maxLength={128} /></Field>
            <label className="keep-check"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /><span><b>Keep me signed in on this device</b><small>For your own phone. Leave off on shared tablets.</small></span></label>
            <Btn variant="primary" size="lg" type="submit" busy={busy} disabled={!email.includes('@') || !password}><Mail size={18} /> Sign in</Btn>
          </form>
          <div className="pair-box">
            <h2><Smartphone size={18} /> Or pair with a code</h2>
            <p>In <b>Settings → Devices</b>, the owner creates a code for this tablet or phone.</p>
            <form className="pair-form" onSubmit={(e) => { e.preventDefault(); void pair(); }}>
              <input id="pair-code" className="code-input" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="XXXX-XXXX" maxLength={9} autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} aria-label="Pairing code" />
              <Btn variant="soft" type="submit" busy={busy} disabled={code.replace(/[^A-Z0-9]/g, '').length !== 8}><KeyRound size={16} /> Pair</Btn>
            </form>
          </div>
        </>}
        {onCancel && <button className="link small" onClick={onCancel}>Cancel and go back</button>}
        {!clerk && !navigator.onLine && <p className="fine">You are offline. Signing in needs a connection; a signed-in device keeps working offline.</p>}
      </section>}
    </main>
  </div>;
}

function deviceLabel() {
  const ua = navigator.userAgent;
  const kind = /iPad|Tablet/i.test(ua) ? 'Tablet' : /Mobi|iPhone|Android/i.test(ua) ? 'Phone' : 'Computer';
  return `Owner’s ${kind}`;
}
function guessCurrency(tz: string) {
  if (/Dhaka/.test(tz)) return 'BDT';
  if (/Dubai/.test(tz)) return 'AED';
  if (/London/.test(tz)) return 'GBP';
  if (/Singapore/.test(tz)) return 'SGD';
  if (/Europe/.test(tz)) return 'EUR';
  if (/Kathmandu/.test(tz)) return 'NPR';
  if (/Colombo/.test(tz)) return 'LKR';
  return 'USD';
}
