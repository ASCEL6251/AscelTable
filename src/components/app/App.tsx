import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, isDemo, saveDevice, savedDevice } from '../../client/api';
import { demoRole, enterDemo, joinDemo, wantsDemo } from '../../client/demo';
import { loadClerk, type ClerkLike } from '../../client/clerk';
import { deleteDatabase, useDatabase } from '../../client/db';
import { getSession, lock, rememberedProfile, rememberedStaff, setDevice, setOwner, signInStaff, useSession } from '../../client/session';
import { loadState, getState, seedSequences, useData } from '../../client/store';
import { startSync, stopSync, syncNow, useSync } from '../../client/sync';
import type { DeviceSession, Me } from '../../lib/types';
import { Toasts } from './ui';
import { Welcome } from './Welcome';
import { LockScreen } from './LockScreen';
import { Workspace } from './Workspace';
import '../../styles/app.css';

const Onboarding = lazy(() => import('./Onboarding'));
const PlanPicker = lazy(() => import('./PlanPicker'));
import type { Subscription } from './PlanPicker';
import { AppSkeleton } from './Skeleton';

type Boot = { phase: 'loading' } | { phase: 'welcome' } | { phase: 'ready' };

export interface OwnerContext { clerk: ClerkLike | null; me: Me | null; refreshMe: () => Promise<Me | null> }

export default function App() {
  const [boot, setBoot] = useState<Boot>({ phase: 'loading' });
  const [clerk, setClerk] = useState<ClerkLike | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [sub, setSub] = useState<Subscription | null>(null);
  const session = useSession();
  const sync = useSync();
  const restaurant = useData((s) => s.restaurant);

  const refreshMe = useCallback(async () => {
    const c = await loadClerk();
    setClerk(c);
    if (!c?.user) { setMe(null); return null; }
    try {
      const data = await api<Me>('/me', { auth: 'clerk' });
      setMe(data);
      return data;
    } catch (e) {
      if ((e as ApiError).status === 401) setMe(null);
      return null;
    }
  }, []);

  const enterDevice = useCallback(async (device: DeviceSession) => {
    saveDevice(device);
    useDatabase(device.restaurant_id);
    setDevice(device);
    await loadState();
    startSync();
    setBoot({ phase: 'ready' });
    // Refresh device details and number sequences when online.
    api<{ device: DeviceSession & { kotSeq: number; orderSeq: number } }>('/device').then(async ({ device: fresh }) => {
      const merged = { ...device, ...fresh, token: device.token };
      saveDevice(merged);
      setDevice(merged);
      await seedSequences({ billSeq: fresh.billSeq, kotSeq: fresh.kotSeq, orderSeq: fresh.orderSeq });
    }).catch(() => undefined);
  }, []);

  // Boot: a paired device starts straight from local data, online or not.
  useEffect(() => {
    if (wantsDemo()) {
      const role = demoRole();
      void (role ? joinDemo(role) : enterDemo()).then(() => setBoot({ phase: 'ready' })).catch(() => setBoot({ phase: 'welcome' }));
      return;
    }
    const device = savedDevice();
    if (device) {
      void enterDevice(device).then(() => {
        const staffId = rememberedStaff();
        const staff = staffId ? getState().staff.get(staffId) : undefined;
        if (staff && staff.active && !staff.deleted) signInStaff(staff);
        else if (!staff) { const profile = rememberedProfile(); if (profile && profile.id === staffId) signInStaff(profile); }
      });
    } else setBoot({ phase: 'welcome' });
    if (navigator.onLine) void refreshMe();
    if ('serviceWorker' in navigator && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
  }, [enterDevice, refreshMe]);

  // Owner mode: the Clerk user is an owner/manager of this device's restaurant.
  useEffect(() => {
    const device = session.device;
    const m = me?.memberships.find((x) => x.restaurant_id === device?.restaurant_id);
    if (m && me) setOwner({ name: me.user.name, email: me.user.email, role: m.role });
    else if (getSession().owner) setOwner(null);
  }, [me, session.device]);

  // AscelTable Pro: the owner picks a plan after signing in (skipped offline so service never stops).
  const ownerRid = session.owner?.role === 'owner' ? session.device?.restaurant_id : undefined;
  useEffect(() => {
    setSub(null);
    if (!ownerRid || isDemo() || !navigator.onLine) return;
    api<Subscription>(`/restaurants/${ownerRid}/subscription`, { auth: 'clerk' }).then(setSub).catch(() => setSub(null));
  }, [ownerRid]);

  const unpair = useCallback(async () => {
    const device = savedDevice();
    stopSync();
    saveDevice(null);
    if (device) await deleteDatabase(device.restaurant_id);
    location.assign('/app');
  }, []);
  useEffect(() => { const on = () => void unpair(); addEventListener('asceltable:unpair', on); return () => removeEventListener('asceltable:unpair', on); }, [unpair]);

  // "Restaurant & staff" sign-in from a device already set up: offer staff sign-in instead of opening the workspace.
  const [staffSwitch, setStaffSwitch] = useState(() => new URLSearchParams(location.search).has('staff') && !!savedDevice());
  const switchDevice = useCallback(async (d: DeviceSession) => {
    const old = savedDevice();
    if (old && old.restaurant_id !== d.restaurant_id) { stopSync(); await deleteDatabase(old.restaurant_id); }
    else if (old) stopSync();
    history.replaceState(null, '', '/app');
    lock();
    setStaffSwitch(false);
    await enterDevice(d);
  }, [enterDevice]);

  if (boot.phase === 'loading') return <AppSkeleton />;
  if (staffSwitch && session.device && !isDemo()) return <><Welcome clerk={clerk} me={me} refreshMe={refreshMe} onDevice={switchDevice}
    notice="This device is already set up for a restaurant. Signing in here switches it to the restaurant you sign in to."
    onCancel={() => { history.replaceState(null, '', '/app'); setStaffSwitch(false); }} /><Toasts /></>;
  if (boot.phase === 'welcome' || !session.device) return <><Welcome clerk={clerk} me={me} refreshMe={refreshMe} onDevice={enterDevice} /><Toasts /></>;

  if (sync.fatal === 'unpaired') return <><Welcome clerk={clerk} me={me} refreshMe={refreshMe} onDevice={async (d) => { await unpair(); await enterDevice(d); }} notice={sync.problem ?? 'This device needs to be paired again.'} onReset={unpair} /><Toasts /></>;

  if (!restaurant) return <><AppSkeleton caption={<><p>{sync.network === 'offline' ? 'Waiting for a connection to download your restaurant…' : 'Downloading your restaurant…'}</p>{sync.problem && <button className="btn btn-soft" onClick={() => void syncNow()}>Retry</button>}</>} /><Toasts /></>;

  const isOwnerHere = session.owner?.role === 'owner';
  if (isOwnerHere && sub && !sub.active && session.device) {
    return <><Suspense fallback={<AppSkeleton />}><PlanPicker rid={session.device.restaurant_id} restaurantName={restaurant.name} renewal={sub.status !== 'none' && sub.plan === 'pro'} onDone={setSub} /></Suspense><Toasts /></>;
  }
  if (!restaurant.onboarded && isOwnerHere) {
    return <><Suspense fallback={<AppSkeleton />}><Onboarding /></Suspense><Toasts /></>;
  }
  if (!session.actor) return <><LockScreen owner={{ clerk, me, refreshMe }} onReset={unpair} /><Toasts /></>;
  return <>{isDemo() && <DemoBar />}<Workspace owner={{ clerk, me, refreshMe }} onUnpair={unpair} /><Toasts /></>;
}

/** Demo controls: a small floating button the visitor can drag anywhere; tapping it opens Start / Exit. */
function DemoBar() {
  const size = 52, margin = 12;
  const clampPos = (x: number, y: number) => ({ x: Math.min(Math.max(margin, x), innerWidth - size - margin), y: Math.min(Math.max(margin, y), innerHeight - size - margin) });
  const [pos, setPos] = useState(() => {
    try { const saved = JSON.parse(localStorage.getItem('asceltable.demo.fab') ?? ''); if (typeof saved?.x === 'number') return clampPos(saved.x, saved.y); } catch { /* first visit */ }
    return clampPos(innerWidth - size - 16, innerHeight - size - (innerWidth < 900 ? 96 : 24));
  });
  const [open, setOpen] = useState(false);
  const drag = useRef<{ dx: number; dy: number; sx: number; sy: number; moved: boolean } | null>(null);
  useEffect(() => { const on = () => setPos((p) => clampPos(p.x, p.y)); addEventListener('resize', on); return () => removeEventListener('resize', on); }, []);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    addEventListener('keydown', close); return () => removeEventListener('keydown', close);
  }, [open]);
  const right = pos.x > innerWidth / 2, below = pos.y < innerHeight / 2;
  return <>
    {open && <div className="demo-scrim" onClick={() => setOpen(false)} />}
    <button type="button" className={'demo-fab' + (open ? ' on' : '')} style={{ left: pos.x, top: pos.y }} aria-expanded={open} aria-label="Demo restaurant: options"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y, sx: e.clientX, sy: e.clientY, moved: false }; }}
      onPointerMove={(e) => { const d = drag.current; if (!d) return; if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 6) return; d.moved = true; setOpen(false); setPos(clampPos(e.clientX - d.dx, e.clientY - d.dy)); }}
      onPointerUp={() => { const d = drag.current; drag.current = null; if (!d) return; if (d.moved) { try { localStorage.setItem('asceltable.demo.fab', JSON.stringify(pos)); } catch { /* private mode */ } } else setOpen((o) => !o); }}
      onPointerCancel={() => { drag.current = null; }}>
      <img src="/mark.svg" alt="" width={26} height={26} draggable={false} /><span className="demo-fab-tag">Demo</span>
    </button>
    {open && <div className="demo-pop" role="dialog" aria-label="Demo restaurant" style={{
      [right ? 'right' : 'left']: right ? innerWidth - pos.x - size : pos.x,
      [below ? 'top' : 'bottom']: below ? pos.y + size + 10 : innerHeight - pos.y + 10,
    }}>
      <strong>You are in the demo</strong>
      <p>Seat tables, send orders and bill. Everything stays in this browser.</p>
      <a className="btn btn-primary" href="/sign-up">Start your restaurant</a>
      <a className="btn btn-ghost" href="/">Exit demo</a>
    </div>}
  </>;
}
