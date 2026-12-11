import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BarChart3, ChefHat, ChevronDown, KeyRound, ShieldCheck, CloudOff, Download, LogOut, Share, X, CloudUpload, LayoutGrid, Lock, Map as MapIcon, Moon, ReceiptText, RefreshCw, Settings as SettingsIcon, ShoppingBag, Sun, Users, UtensilsCrossed, Wallet, AlertTriangle } from 'lucide-react';
import { actAsOwner, clearStaffTokens, isPersonalDevice, lock, useSession } from '../../client/session';
import { live, settingsOf, sortBy, useData } from '../../client/store';
import { syncNow, useSync } from '../../client/sync';
import { can, roleLabels } from '../../lib/settings';
import type { OwnerContext } from './App';
import { initials } from './LockScreen';
import { Confirm, cx, Modal, toast } from './ui';
import { useInstall } from '../../client/install';
import { FloorView } from './FloorView';
import { OrderPanel } from './OrderPanel';
import { KitchenView } from './KitchenView';
import { CashierView } from './CashierView';
import { BillsView } from './BillsView';
import { OrdersView } from './OrdersView';
import { useGuestAlerts } from './GuestInbox';
import { ViewSkeleton } from './Skeleton';

const Dashboard = lazy(() => import('./Dashboard'));
const MenuManager = lazy(() => import('./MenuManager'));
const FloorDesigner = lazy(() => import('./FloorDesigner'));
const StaffManager = lazy(() => import('./StaffManager'));
const SettingsView = lazy(() => import('./SettingsView'));

export type View = 'floor' | 'orders' | 'kitchen' | 'cashier' | 'bills' | 'dashboard' | 'menu' | 'layout' | 'staff' | 'settings';

export function navigate(view: View, params: Record<string, string> = {}) {
  const q = new URLSearchParams(params).toString();
  history.pushState(null, '', `/app/${view}${q ? '?' + q : ''}`);
  dispatchEvent(new PopStateEvent('popstate'));
}
export function openOrder(id: string | null) {
  const url = new URL(location.href);
  if (id) url.searchParams.set('order', id); else url.searchParams.delete('order');
  history.pushState(null, '', url);
  dispatchEvent(new PopStateEvent('popstate'));
}
function useLocation() {
  const [loc, setLoc] = useState(() => ({ path: location.pathname, search: location.search }));
  useEffect(() => {
    const on = () => setLoc({ path: location.pathname, search: location.search });
    addEventListener('popstate', on);
    return () => removeEventListener('popstate', on);
  }, []);
  return loc;
}

export function Workspace({ owner, onUnpair }: { owner: OwnerContext; onUnpair: () => void }) {
  const session = useSession();
  const settings = useData(settingsOf);
  const restaurant = useData((s) => s.restaurant)!;
  const billingQueue = useData((s) => [...s.order.values()].filter((o) => o.status === 'billing' && !o.deleted).length);
  const guestQueue = useData((s) => [...s.guest_request.values()].filter((r) => r.status === 'new' && !r.deleted).length);
  const kitchenQueue = useData((s) => [...s.order_item.values()].filter((i) => (i.status === 'sent' || i.status === 'preparing') && !i.deleted).length);
  const loc = useLocation();
  const actor = session.actor!;
  const [signingOut, setSigningOut] = useState(false);
  const role = actor.role;
  const mode = session.device?.mode ?? 'any';
  const ownerish = actor.kind === 'owner';
  const mgr = (flag: keyof typeof settings.manager) => role === 'owner' || (ownerish && role === 'manager' && settings.manager[flag]);

  const nav = useMemo(() => {
    const items: { view: View; label: string; icon: ReactNode; badge?: number; group: 'service' | 'manage' }[] = [];
    const service = mode !== 'kitchen';
    if (service && (can(settings, role, 'takeOrders') || can(settings, role, 'generateBill'))) items.push({ view: 'floor', label: 'Tables', icon: <LayoutGrid size={19} />, badge: can(settings, role, 'takeOrders') ? guestQueue : 0, group: 'service' });
    if (service && can(settings, role, 'takeOrders')) items.push({ view: 'orders', label: 'Orders', icon: <ShoppingBag size={19} />, group: 'service' });
    if (settings.features.kitchenDisplay && (can(settings, role, 'kitchenView') || ownerish) && (mode === 'kitchen' || mode === 'any' || ownerish)) items.push({ view: 'kitchen', label: 'Kitchen', icon: <ChefHat size={19} />, badge: kitchenQueue, group: 'service' });
    if (settings.features.cashierDesk && can(settings, role, 'settleBill') && mode !== 'kitchen') items.push({ view: 'cashier', label: 'Cashier desk', icon: <Wallet size={19} />, badge: billingQueue, group: 'service' });
    if (mode !== 'kitchen' && (can(settings, role, 'generateBill') || can(settings, role, 'settleBill') || can(settings, role, 'reprintBill'))) items.push({ view: 'bills', label: 'Bills', icon: <ReceiptText size={19} />, group: 'service' });
    if (ownerish ? mgr('reports') : can(settings, role, 'viewSales')) items.push({ view: 'dashboard', label: ownerish ? 'Dashboard' : 'Today', icon: <BarChart3 size={19} />, group: 'manage' });
    if (ownerish && mgr('menu')) items.push({ view: 'menu', label: 'Menu', icon: <UtensilsCrossed size={19} />, group: 'manage' });
    if (ownerish && mgr('floor')) items.push({ view: 'layout', label: 'Floor plan', icon: <MapIcon size={19} />, group: 'manage' });
    if (ownerish && mgr('staff')) items.push({ view: 'staff', label: 'Staff', icon: <Users size={19} />, group: 'manage' });
    if (ownerish) items.push({ view: 'settings', label: 'Settings', icon: <SettingsIcon size={19} />, group: 'manage' });
    return items;
  }, [settings, role, mode, ownerish, billingQueue, kitchenQueue, guestQueue]);
  useGuestAlerts(mode !== 'kitchen' && can(settings, role, 'takeOrders'));

  const requested = loc.path.replace(/^\/app\/?/, '').split('/')[0] as View;
  const home: View | undefined = role === 'cashier' ? 'cashier' : role === 'kitchen' ? 'kitchen' : undefined;
  const view: View = nav.find((n) => n.view === requested)?.view ?? nav.find((n) => n.view === home)?.view ?? nav[0]?.view ?? 'floor';
  const orderId = new URLSearchParams(loc.search).get('order');
  useEffect(() => { if (requested !== view && nav.length) history.replaceState(null, '', `/app/${view}${loc.search}`); }, [requested, view]);

  // Auto-lock after inactivity when configured.
  useEffect(() => {
    if (!settings.lockAfterMinutes || actor.kind === 'owner' || isPersonalDevice()) return;
    let t = setTimeout(lock, settings.lockAfterMinutes * 60_000);
    const reset = () => { clearTimeout(t); t = setTimeout(lock, settings.lockAfterMinutes * 60_000); };
    for (const e of ['pointerdown', 'keydown']) addEventListener(e, reset);
    return () => { clearTimeout(t); for (const e of ['pointerdown', 'keydown']) removeEventListener(e, reset); };
  }, [settings.lockAfterMinutes, actor.kind]);

  if (!nav.length) {
    const why = role === 'cashier' && !settings.features.cashierDesk ? `The cashier desk is turned off for ${restaurant.name}. The owner can turn it on in Settings, or give you another role in Staff.`
      : role === 'kitchen' && !settings.features.kitchenDisplay ? `The kitchen display is turned off for ${restaurant.name}. The owner can turn it on in Settings.`
      : mode === 'kitchen' ? 'This device is set up as a kitchen display, and your role does not use it.'
      : `Your role (${roleLabels[role]}) has no screens turned on here. The owner can change your permissions in Settings.`;
    return <div className="no-access"><div className="no-access-card">
      <span className="avatar" style={{ background: actor.color }}>{initials(actor.name)}</span>
      <h1>Nothing to open yet, {actor.name.split(' ')[0]}</h1>
      <p>{why}</p>
      <div className="no-access-actions">
        <button className="btn btn-primary" onClick={() => location.reload()}><RefreshCw size={16} /> Check again</button>
        <button className="btn btn-soft" onClick={lock}><Lock size={16} /> Switch user</button>
        <button className="btn btn-soft" onClick={() => { clearStaffTokens(); lock(); }}><LogOut size={16} /> Sign out</button>
      </div>
    </div></div>;
  }

  const current = nav.find((n) => n.view === view);

  return <div className={cx('shell', view === 'kitchen' && 'shell-kitchen')}>
    <header className="titlebar">
      <a className="tb-brand" href={`/app/${nav[0].view}`} onClick={(e) => { e.preventDefault(); navigate(nav[0].view); }} aria-label="AscelTable home"><img src="/mark.svg" width="26" height="26" alt="" /><span className="tb-word">Ascel<b>Table</b></span></a>
      <span className="tb-sep" aria-hidden="true" />
      <div className="tb-ws" title={`${restaurant.name} · ${session.device?.name ?? ''}`}>
        <span className="ws-logo">{initials(restaurant.name)}</span>
        <span className="tb-ws-text"><b>{restaurant.name}</b><small>{session.device?.name}</small></span>
      </div>
      <b className="tb-view">{current?.label ?? ''}</b>
      {actor.kind === 'staff' && session.owner && <button className="tb-back-owner" onClick={actAsOwner} title="Return to the owner workspace"><ShieldCheck size={14} /> Viewing as {actor.name} · <b>Back to owner</b></button>}
      <div className="tb-right">
        <InstallButton />
        <LiveStatus />
        <ThemeToggle />
        <AccountMenu actor={actor} roleLabel={roleLabels[role]} email={ownerish ? session.owner?.email : undefined} canSwitch={ownerish} onSignOut={() => setSigningOut(true)} />
      </div>
    </header>
    <aside className="sidebar">
      <nav aria-label="Main">
        {(['service', 'manage'] as const).map((g) => nav.some((n) => n.group === g) && <div key={g} className="nav-group">
          <span className="nav-label">{g === 'service' ? 'Service' : 'Manage'}</span>
          {nav.filter((n) => n.group === g).map((n) => <a key={n.view} href={`/app/${n.view}`} className={cx('nav-item', view === n.view && 'on')} onClick={(e) => { e.preventDefault(); navigate(n.view); }}>
            {n.icon}<span>{n.label}</span>{!!n.badge && <b className="badge">{n.badge}</b>}
          </a>)}
        </div>)}
      </nav>
      <SyncBadge />
      <div className="actor-row">
        <button className="actor" onClick={lock} title="Lock and switch user">
          <span className="avatar sm" style={{ background: actor.color }}>{initials(actor.name)}</span>
          <span><strong>{actor.name}</strong><small>{roleLabels[role]}</small></span><Lock size={16} />
        </button>
        <button className="icon-btn sm signout-btn" onClick={() => setSigningOut(true)} aria-label="Sign out" title="Sign out"><LogOut size={16} /></button>
      </div>
    </aside>
    <main className="main">
      {restaurant.status !== 'active' && <div className="banner banner-warn"><AlertTriangle size={16} /> This workspace is {restaurant.status}. Contact AscelTable support.</div>}
      <Suspense fallback={<ViewSkeleton />}>
        {view === 'floor' && <FloorView />}
        {view === 'orders' && <OrdersView />}
        {view === 'kitchen' && <KitchenView />}
        {view === 'cashier' && <CashierView />}
        {view === 'bills' && <BillsView />}
        {view === 'dashboard' && <Dashboard />}
        {view === 'menu' && <MenuManager />}
        {view === 'layout' && <FloorDesigner />}
        {view === 'staff' && <StaffManager />}
        {view === 'settings' && <SettingsView />}
      </Suspense>
    </main>
    <nav className="tabbar" aria-label="Main">
      {nav.slice(0, 5).map((n) => <a key={n.view} href={`/app/${n.view}`} className={cx(view === n.view && 'on')} onClick={(e) => { e.preventDefault(); navigate(n.view); }}>{n.icon}<span>{n.label}</span>{!!n.badge && <b className="badge">{n.badge}</b>}</a>)}
      <button onClick={lock}><span className="avatar xs" style={{ background: actor.color }}>{initials(actor.name)}</span><span>Lock</span></button>
    </nav>
    {signingOut && <Confirm danger title={ownerish ? 'Sign out of AscelTable?' : `Sign out ${actor.name}?`} confirm="Sign out"
      body={ownerish
        ? <p>You will need to sign in again to manage {restaurant.name}. This device stays set up, so staff can keep working with their PINs.</p>
        : <p>{actor.name} will need their PIN or password to continue on this device. Unsaved changes are kept and upload automatically.</p>}
      onConfirm={async () => {
        if (ownerish) { await owner.clerk?.signOut({ redirectUrl: '/sign-in' }); lock(); }
        else { clearStaffTokens(); lock(); }
      }}
      onClose={() => setSigningOut(false)} />}
    {orderId && <OrderPanel orderId={orderId} onClose={() => openOrder(null)} />}
  </div>;
}

function InstallButton() {
  const app = useInstall();
  const [hint, setHint] = useState(() => !localStorage.getItem('asceltable.installHint'));
  const [iosHelp, setIosHelp] = useState(false);
  if (!app.available) return null;
  const seen = () => { localStorage.setItem('asceltable.installHint', '1'); setHint(false); };
  const click = async () => {
    seen();
    if (app.ios) { setIosHelp(true); return; }
    if (await app.install()) toast('AscelTable is installed. Open it from your home screen.');
  };
  // On phones the hint spans the screen; point its arrow at the button.
  const place = (el: HTMLButtonElement | null) => { if (el) { const r = el.getBoundingClientRect(); const root = document.documentElement.style; root.setProperty('--arrow-x', `${Math.max(16, r.left + r.width / 2 - 12)}px`); root.setProperty('--hint-top', `${r.bottom + 38}px`); root.setProperty('--hint-right', `${Math.max(8, innerWidth - r.right - 8)}px`); root.setProperty('--arrow-r', `${r.width / 2 + 7}px`); } };
  return <div className="install">
    <button ref={place} className="tb-install" onClick={() => void click()} title="Install AscelTable on this device"><Download size={15} /><span>Install app</span></button>
    {hint && createPortal(<div className="install-hint" role="status">
      <span className="install-arrow" aria-hidden="true" />
      <b>Install AscelTable</b>
      <span>Open it from your home screen like an app, full screen, and stay signed in.</span>
      <div className="install-hint-actions"><button className="btn btn-primary btn-sm" onClick={() => void click()}><Download size={14} /> Install</button><button className="link small" onClick={seen}>Not now</button></div>
      <button className="install-x" onClick={seen} aria-label="Close"><X size={14} /></button>
    </div>, document.body)}
    {iosHelp && <Modal title="Add AscelTable to your Home Screen" onClose={() => setIosHelp(false)}>
      <ol className="ios-steps">
        <li>Tap the <b>Share</b> button <Share size={15} /> in Safari’s toolbar.</li>
        <li>Scroll and tap <b>Add to Home Screen</b>.</li>
        <li>Tap <b>Add</b>. Open AscelTable from the new icon.</li>
      </ol>
    </Modal>}
  </div>;
}

function AccountMenu({ actor, roleLabel, email, canSwitch, onSignOut }: { actor: { name: string; color: string }; roleLabel: string; email?: string; canSwitch?: boolean; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  const team = useData((s) => sortBy(live(s.staff).filter((x) => x.active), (x) => x.name));
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!(e.target as HTMLElement).closest?.('.acct')) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    addEventListener('pointerdown', close); addEventListener('keydown', esc);
    return () => { removeEventListener('pointerdown', close); removeEventListener('keydown', esc); };
  }, [open]);
  return <div className="acct">
    <button className="tb-user" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} title={`${actor.name} · ${roleLabel}`}>
      <span className="avatar xs" style={{ background: actor.color }}>{initials(actor.name)}</span><ChevronDown size={14} className="tb-caret" />
    </button>
    {open && <div className="acct-menu" role="menu">
      <div className="acct-head"><span className="avatar sm" style={{ background: actor.color }}>{initials(actor.name)}</span><span><b>{actor.name}</b><small>{email ?? roleLabel}</small></span></div>
      {canSwitch && !!team.length && <>
        <span className="acct-label">Open a staff member’s screens</span>
        <div className="acct-team">{team.map((m) => <button key={m.id} role="menuitem" onClick={() => { setOpen(false); sessionStorage.setItem('asceltable.pick', m.id); lock(); }}>
          <span className="avatar xs" style={{ background: m.color }}>{initials(m.name)}</span><span><b>{m.name}</b><small>{roleLabels[m.role]}</small></span><KeyRound size={13} className="muted" />
        </button>)}</div>
        <span className="acct-sep" />
      </>}
      <button role="menuitem" onClick={() => { setOpen(false); lock(); }}><Lock size={15} /> Lock and switch user</button>
      <button role="menuitem" className="danger" onClick={() => { setOpen(false); onSignOut(); }}><LogOut size={15} /> Sign out</button>
    </div>}
  </div>;
}

function LiveStatus() {
  const s = useSync();
  const offline = s.network === 'offline';
  const label = offline ? 'Offline' : s.syncing ? 'Syncing' : s.pending ? `${s.pending} to upload` : s.live ? 'Live' : 'Connected';
  return <button className={cx('tb-live', offline && 'off', s.problem && !offline && 'warn')} onClick={() => void syncNow()} title={s.problem ?? 'Sync now'}><i />{label}</button>;
}

export function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark');
  const flip = () => {
    const next = !dark; setDark(next);
    if (next) document.documentElement.dataset.theme = 'dark'; else delete document.documentElement.dataset.theme;
    try { localStorage.setItem('at-theme', next ? 'dark' : 'light'); } catch { /* private mode */ }
  };
  return <button className="icon-btn sm" onClick={flip} aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'} title={dark ? 'Light theme' : 'Dark theme'}>{dark ? <Sun size={16} /> : <Moon size={16} />}</button>;
}

function SyncBadge() {
  const s = useSync();
  const offline = s.network === 'offline';
  if (!offline && !s.problem && !s.held && !s.issues[0] && !s.pending) return null;
  const label = offline ? 'Offline' : s.syncing ? 'Syncing' : s.pending ? `${s.pending} to upload` : s.live ? 'Live' : 'Connected';
  return <div className={cx('sync', offline && 'off', s.problem && !offline && 'warn')}>
    <button onClick={() => void syncNow()} title={s.problem ?? (s.lastSync ? 'Last synced ' + new Date(s.lastSync).toLocaleTimeString() : 'Sync now')}>
      {offline ? <CloudOff size={16} /> : s.syncing ? <RefreshCw size={16} className="spin" /> : s.pending ? <CloudUpload size={16} /> : <i className="dot" />}
      <span>{label}</span>
    </button>
    {offline && <small>Orders and bills are saved on this device and upload automatically.</small>}
    {!!s.held && <small>{s.held} menu/floor change{s.held > 1 ? 's' : ''} wait for the owner to sign in.</small>}
    {s.issues[0] && <small className="issue">Not saved: {s.issues[0].error}</small>}
  </div>;
}
