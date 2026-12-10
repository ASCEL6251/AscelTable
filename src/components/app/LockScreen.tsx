import { useEffect, useState, type CSSProperties } from 'react';
import { ArrowLeft, ChefHat, ChevronRight, ConciergeBell, Delete, Info, KeyRound, LogIn, Receipt, ShieldCheck, WifiOff } from 'lucide-react';
import { actAsOwner, signInKitchen, unlockStaff, useSession } from '../../client/session';
import { live, settingsOf, sortBy, useData } from '../../client/store';
import { useSync } from '../../client/sync';
import { roleLabels } from '../../lib/settings';
import type { Staff, StaffRole } from '../../lib/types';
import type { OwnerContext } from './App';
import { Btn, cx } from './ui';

export function LockScreen({ owner, onReset }: { owner: OwnerContext; onReset: () => void }) {
  const session = useSession();
  const sync = useSync();
  const restaurant = useData((s) => s.restaurant);
  const settings = useData(settingsOf);
  const staff = useData((s) => sortBy(live(s.staff).filter((x) => x.active), (x) => x.sort * 1000 + x.name.charCodeAt(0)));
  const mode = session.device?.mode ?? 'any';
  const visible = staff.filter((s) => mode === 'any' || (mode === 'floor' && s.role !== 'kitchen') || (mode === 'cashier' && (s.role === 'cashier' || s.role === 'manager')) || (mode === 'kitchen' && (s.role === 'kitchen' || s.role === 'manager')));
  const [picked, setPicked] = useState<Staff | null>(() => {
    // Owner chose a person from their profile menu: open straight on that person's PIN.
    const want = sessionStorage.getItem('asceltable.pick'); sessionStorage.removeItem('asceltable.pick');
    return want ? staff.find((x) => x.id === want) ?? null : null;
  });
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [blockedUntil, setBlockedUntil] = useState(0);

  useEffect(() => { if (visible.length === 1 && !picked) setPicked(visible[0]); }, [visible.length]);
  const now = useClock();
  const hour = now.getHours();
  const greet = hour < 5 ? 'Late shift' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  const press = async (digit: string) => {
    if (!picked || checking || Date.now() < blockedUntil) return;
    const next = (pin + digit).slice(0, 6);
    setPin(next); setError('');
    if (next.length < 4) return;
    setChecking(true);
    const result = await unlockStaff(picked, next).catch(() => 'Could not check the PIN. Try again.');
    setChecking(false);
    if (result === 'ok') return;
    if (result !== 'wrong') { setPin(''); setError(result); return; }
    if (next.length >= 6 || next.length === pinLength(picked)) {
      const n = attempts + 1;
      setAttempts(n); setPin('');
      if (n >= 5) { setBlockedUntil(Date.now() + 30_000); setAttempts(0); setError('Too many tries. Wait 30 seconds.'); }
      else setError('Wrong PIN. Try again.');
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (/^\d$/.test(e.key)) void press(e.key); else if (e.key === 'Backspace') setPin((p) => p.slice(0, -1)); };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  return <div className="lock">
    <header className="lock-head">
      <div className="brand-row"><span className="lock-mark"><img src="/mark.svg" width="22" height="22" alt="" /></span><span>{restaurant?.name}</span></div>
      <span className={cx('net-pill', sync.network === 'offline' && 'off')}>{sync.network === 'offline' ? <><WifiOff size={14} /> Offline</> : <><i /> {session.device?.name}</>}</span>
    </header>
    <div className={cx('lock-hero', picked && 'has-pick')}>
      <p className="lock-time"><b>{now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</b><span>{greet} · {now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' })}</span></p>
      <h1>Who’s on shift?</h1>
      <p className="lock-sub">Tap your name, then enter your PIN.</p>
    </div>
    <main className={cx('lock-main', picked && 'has-pick')}>
      <section className="lock-people">
        {owner.me && !session.owner && !owner.me.staff?.some((a) => a.restaurant_id === restaurant?.id) && <div className="alert warn" role="status"><Info size={16} /><span><b>{owner.me.user.email} has no access to {restaurant?.name}.</b> This device belongs to another restaurant. Switch to run your own restaurant here.</span><span className="spacer" />
          <button className="btn btn-primary btn-sm" onClick={() => { if (confirm(`Remove ${restaurant?.name ?? 'this restaurant'} from this device? Unsynced changes on it will be lost.`)) onReset(); }}>Switch restaurant</button>
          <button className="btn btn-soft btn-sm" onClick={() => owner.clerk?.signOut({ redirectUrl: '/app' })}>Sign out</button></div>}
        {visible.length ? <div className="people-grid">
          {visible.map((s) => { const Icon = roleIcons[s.role]; return <button key={s.id} className={cx('person', picked?.id === s.id && 'on')} style={{ '--pc': s.color } as CSSProperties} onClick={() => { setPicked(s); setPin(''); setError(''); }}>
            <span className="avatar" style={{ background: s.color }}>{initials(s.name)}</span>
            <span className="person-text"><strong>{s.name}</strong><small><Icon size={13} /> {roleLabels[s.role]}</small></span>
            <ChevronRight size={18} className="person-go" />
          </button>; })}
        </div> : <p className="muted">No staff profiles yet. The owner adds them in Settings → Staff.</p>}
        <div className="lock-alt">
          {mode === 'kitchen' && settings.features.kitchenDisplay && <Btn variant="accent" size="lg" onClick={signInKitchen}><ChefHat size={18} /> Open kitchen display</Btn>}
          {session.owner && <Btn variant="primary" onClick={actAsOwner}><ShieldCheck size={16} /> Continue as {session.owner.role === 'owner' ? 'owner' : 'manager'}</Btn>}
        </div>
      </section>
      {picked ? <section className="pinpad" aria-label={`PIN for ${picked.name}`}>
        <button className="pinpad-back" onClick={() => { setPicked(null); setPin(''); setError(''); }} aria-label="Choose someone else"><ArrowLeft size={18} /></button>
        <span className="avatar pinpad-avatar" style={{ background: picked.color }}>{initials(picked.name)}</span>
        <p className="pinpad-name"><b>{picked.name}</b><small>{roleLabels[picked.role]}</small></p>
        <div className={cx('pin-dots', error && 'shake')}>{Array.from({ length: Math.max(4, pinLength(picked)) }, (_, i) => <i key={i} className={i < pin.length ? 'on' : ''} />)}</div>
        <p className="pin-error" role="alert">{error}</p>
        <div className="keys">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} onClick={() => void press(d)}>{d}</button>)}
          <button className="key-muted" onClick={() => { setPin(''); setError(''); }}>Clear</button>
          <button onClick={() => void press('0')}>0</button>
          <button className="key-muted" aria-label="Delete" onClick={() => setPin((p) => p.slice(0, -1))}><Delete size={20} /></button>
        </div>
      </section> : <section className="pinpad pinpad-idle" aria-hidden="true">
        <span className="pinpad-lock"><KeyRound size={26} /></span>
        <p className="pinpad-name"><b>Locked</b><small>Choose your name to unlock</small></p>
        <div className="pin-dots">{[0, 1, 2, 3].map((i) => <i key={i} />)}</div>
      </section>}
    </main>
    <footer className="lock-foot">{!session.owner && !owner.me && <a className="lock-owner" href="/sign-in?redirect_url=/app"><LogIn size={15} /> Owner sign in</a>}<button className="link small" onClick={() => { if (confirm('Remove this device from the restaurant? Unsynced changes on it will be lost.')) onReset(); }}>Unpair this device</button>{owner.me && <span className="muted small">Signed in as {owner.me.user.email}</span>}</footer>
  </div>;
}

const roleIcons: Record<StaffRole, typeof ChefHat> = { waiter: ConciergeBell, kitchen: ChefHat, cashier: Receipt, manager: ShieldCheck };
function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15_000); return () => clearInterval(t); }, []);
  return now;
}

const initials = (name: string) => name.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();
// The stored hash does not reveal the length; most venues use 4 digits.
const pinLength = (_s: Staff) => 4;
export { initials };
