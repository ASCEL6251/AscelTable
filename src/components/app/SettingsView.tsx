import { useEffect, useMemo, useState, type ReactElement } from 'react';
import QrManager from './QrManager';
import { Building2, ChefHat, QrCode, Copy, KeyRound, Laptop, LogOut, Monitor, Plus, ReceiptText, ShieldCheck, Smartphone, ToggleRight, Trash2, UserCog, Users, Wallet } from 'lucide-react';
import QRCode from 'qrcode';
import { api } from '../../client/api';
import { loadClerk } from '../../client/clerk';
import { useSession } from '../../client/session';
import { settingsOf, useData } from '../../client/store';
import { syncNow, useSync } from '../../client/sync';
import { permissionLabels, roleLabels } from '../../lib/settings';
import type { DeviceMode, Payment, RolePermissions, Settings, StaffRole } from '../../lib/types';
import { sampleBill } from '../../lib/bill-templates';
import { TemplateGallery } from './BillDesign';
import { Btn, Confirm, cx, dateTimeOf, Empty, Field, Modal, Segmented, toast, Toggle, useAction } from './ui';
import { ListSkeleton } from './Skeleton';

type Tab = 'business' | 'billing' | 'roles' | 'features' | 'devices' | 'qr' | 'managers' | 'account';

export async function updateRestaurant(rid: string, patch: { name?: string; settings?: Partial<Settings>; onboarded?: boolean }) {
  await api(`/restaurants/${rid}`, { method: 'PATCH', auth: 'clerk', body: patch });
  await syncNow();
}

export default function SettingsView() {
  const session = useSession();
  const isOwner = session.owner?.role === 'owner';
  const settings = useData(settingsOf);
  const tabs: [Tab, string, ReactElement][] = [
    ...(isOwner ? [
      ['business', 'Business', <Building2 size={17} />],
      ['billing', 'Billing & tax', <ReceiptText size={17} />],
      ['roles', 'Roles & permissions', <ShieldCheck size={17} />],
      ['features', 'Features', <ToggleRight size={17} />],
    ] as [Tab, string, ReactElement][] : []),
    ...((isOwner || settings.manager.devices) ? [['devices', 'Devices', <Monitor size={17} />]] as [Tab, string, ReactElement][] : []),
    ['qr', 'QR codes', <QrCode size={17} />],
    ...(isOwner ? [['managers', 'Managers', <UserCog size={17} />]] as [Tab, string, ReactElement][] : []),
    ['account', 'Account', <KeyRound size={17} />],
  ];
  const [tab, setTab] = useState<Tab>(tabs[0][0]);
  return <div className="view settings">
    <header className="view-head"><div><h1>Settings</h1><p className="muted">Changes apply to every device in a few seconds.</p></div></header>
    <div className="settings-layout">
      <nav className="settings-nav">{tabs.map(([t, label, icon]) => <button key={t} className={cx(tab === t && 'on')} onClick={() => setTab(t)}>{icon}{label}</button>)}</nav>
      <section className="settings-body">
        {tab === 'business' && <BusinessTab />}
        {tab === 'billing' && <BillingTab />}
        {tab === 'roles' && <RolesTab />}
        {tab === 'features' && <FeaturesTab />}
        {tab === 'devices' && <DevicesTab />}
        {tab === 'qr' && <QrManager />}
        {tab === 'managers' && <ManagersTab />}
        {tab === 'account' && <AccountTab />}
      </section>
    </div>
  </div>;
}

/** Local draft of settings with a sticky save bar. */
function useDraft() {
  const settings = useData(settingsOf);
  const restaurant = useData((s) => s.restaurant)!;
  const sync = useSync();
  const [draft, setDraft] = useState<Settings>(settings);
  const [name, setName] = useState(restaurant.name);
  const [busy, run] = useAction();
  useEffect(() => { setDraft(settings); }, [settings]);
  useEffect(() => { setName(restaurant.name); }, [restaurant.name]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(settings) || name !== restaurant.name;
  const save = () => run(async () => {
    if (sync.network === 'offline') throw new Error('Settings need a connection to save. Orders and bills keep working offline.');
    await updateRestaurant(restaurant.id, { settings: draft, ...(name !== restaurant.name ? { name: name.trim() } : {}) });
  }, 'Settings saved');
  const bar = dirty ? <div className="save-bar"><span>Unsaved changes</span><Btn variant="ghost" onClick={() => { setDraft(settings); setName(restaurant.name); }}>Discard</Btn><Btn variant="primary" busy={busy} onClick={save}>Save changes</Btn></div> : null;
  return { draft, setDraft, name, setName, bar };
}

function BusinessTab() {
  const { draft, setDraft, name, setName, bar } = useDraft();
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setDraft({ ...draft, [k]: v });
  return <>
    <h2>Business details</h2>
    <p className="muted">Shown on bills and receipts.</p>
    <div className="form-grid">
      <Field label="Restaurant name"><input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Legal name" hint="If different from the restaurant name"><input value={draft.legalName} maxLength={120} onChange={(e) => set('legalName', e.target.value)} /></Field>
      <Field label="Phone"><input value={draft.phone} maxLength={30} onChange={(e) => set('phone', e.target.value)} /></Field>
      <Field label="Email"><input type="email" value={draft.email} maxLength={120} onChange={(e) => set('email', e.target.value)} /></Field>
      <Field label="Tax ID label"><input value={draft.taxIdLabel} maxLength={20} onChange={(e) => set('taxIdLabel', e.target.value)} /></Field>
      <Field label={draft.taxIdLabel || 'Tax ID'}><input value={draft.taxId} maxLength={30} onChange={(e) => set('taxId', e.target.value.toUpperCase())} /></Field>
    </div>
    <Field label="Address"><textarea rows={2} value={draft.address} maxLength={300} onChange={(e) => set('address', e.target.value)} /></Field>
    <div className="form-grid">
      <Field label="Business type"><select value={draft.businessType} onChange={(e) => set('businessType', e.target.value as Settings['businessType'])}>
        <option value="restaurant">Restaurant</option><option value="cafe">Café</option><option value="bar">Bar / pub</option><option value="qsr">Quick service</option><option value="cloud_kitchen">Cloud kitchen</option><option value="bakery">Bakery</option>
      </select></Field>
      <Field label="Time zone"><select value={draft.timezone} onChange={(e) => set('timezone', e.target.value)}>{timezones(draft.timezone).map((t) => <option key={t}>{t}</option>)}</select></Field>
      <Field label="Currency" hint="Changing currency does not convert existing prices."><select value={draft.currency} onChange={(e) => set('currency', e.target.value)}>{['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD', 'BDT', 'NPR', 'LKR', 'MYR', 'THB', 'IDR', 'PHP', 'ZAR'].map((c) => <option key={c}>{c}</option>)}</select></Field>
      <Field label="Number format"><select value={draft.locale} onChange={(e) => set('locale', e.target.value)}>{['en-IN', 'en-US', 'en-GB', 'en-AE', 'en-SG', 'en-AU', 'de-DE', 'fr-FR'].map((c) => <option key={c}>{c}</option>)}</select></Field>
    </div>
    {bar}
  </>;
}

const timezones = (current: string) => {
  const list = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? ['Asia/Kolkata', 'UTC'];
  return list.includes(current) ? list : [current, ...list];
};

type BillFlow = 'waiter' | 'waiter-bill' | 'cashier' | 'cashier-assist';
const billFlows: [BillFlow, string, string, string][] = [
  ['waiter', 'Waiters bill and collect', 'Waiter → prints bill → takes payment → closes table', 'Small teams where the waiter handles everything.'],
  ['waiter-bill', 'Waiters bill, you collect', 'Waiter → prints bill · Owner/manager → takes payment', 'You or a manager keep the cash.'],
  ['cashier', 'Separate cashier', 'Waiter → asks for bill · Cashier → prints, collects, closes', 'All money goes through one cashier desk.'],
  ['cashier-assist', 'Waiters bill, cashier collects', 'Waiter → prints bill · Cashier → collects', 'Faster bills at the table, payment at the counter.'],
];
function flowOf(s: Settings): BillFlow | 'custom' {
  const w = s.permissions.waiter, c = s.permissions.cashier, desk = s.features.cashierDesk;
  if (!desk && w.generateBill && w.settleBill) return 'waiter';
  if (!desk && w.generateBill && !w.settleBill) return 'waiter-bill';
  if (desk && !w.generateBill && !w.settleBill && c.generateBill && c.settleBill) return 'cashier';
  if (desk && w.generateBill && !w.settleBill && c.settleBill) return 'cashier-assist';
  return 'custom';
}
function applyFlow(s: Settings, f: BillFlow): Settings {
  const desk = f === 'cashier' || f === 'cashier-assist';
  const waiter = { ...s.permissions.waiter, generateBill: f !== 'cashier', settleBill: f === 'waiter' };
  const cashier = desk ? { ...s.permissions.cashier, generateBill: true, settleBill: true, reprintBill: true } : s.permissions.cashier;
  return { ...s, features: { ...s.features, cashierDesk: desk }, permissions: { ...s.permissions, waiter, cashier } };
}

function BillingTab() {
  const { draft, setDraft, bar } = useDraft();
  const restaurant = useData((st) => st.restaurant)!;
  const hasCashier = useData((st) => [...st.staff.values()].some((x) => x.role === 'cashier' && x.active && !x.deleted));
  const tax = draft.tax;
  const setTax = (patch: Partial<Settings['tax']>) => setDraft({ ...draft, tax: { ...tax, ...patch } });
  const setBill = (patch: Partial<Settings['bill']>) => setDraft({ ...draft, bill: { ...draft.bill, ...patch } });
  const methods: Payment['method'][] = ['cash', 'upi', 'card', 'other'];
  const flow = flowOf(draft);
  const sample = useMemo(() => sampleBill(draft), [draft]);
  return <>
    <h2>Billing & tax</h2>
    <fieldset className="box">
      <legend>Who handles the bill</legend>
      <div className="flow-grid" role="radiogroup" aria-label="Billing flow">
        {billFlows.map(([id, title, steps, hint]) => <button key={id} type="button" role="radio" aria-checked={flow === id} className={cx('flow-card', flow === id && 'on')} onClick={() => setDraft(applyFlow(draft, id))}>
          <b>{title}</b><span className="flow-steps">{steps}</span><small>{hint}</small>
        </button>)}
      </div>
      {flow === 'custom' && <p className="notice">You have a custom setup from Roles & permissions. Pick one above to reset it, or keep fine-tuning there.</p>}
      {draft.features.cashierDesk && !hasCashier && <p className="notice">Add a staff member with the <b>Cashier</b> role in Staff so someone can sign in to the cashier desk. You and managers can always bill.</p>}
    </fieldset>
    <fieldset className="box">
      <legend>Tax</legend>
      <Toggle checked={tax.enabled !== false} onChange={(enabled) => setTax({ enabled })} label={`Charge ${tax.label || 'tax'}`} hint={tax.enabled !== false ? `Bills show ${tax.label} lines and your ${draft.taxIdLabel || 'tax ID'}.` : `Off: bills carry no ${tax.label || 'tax'} and menu prices are final. Use this if you are not registered.`} />
      {tax.enabled !== false && <>
        <div className="form-grid">
          <Field label="Tax name"><input value={tax.label} maxLength={20} onChange={(e) => setTax({ label: e.target.value })} /></Field>
          <Field label="Default rate %" hint="Each dish can have its own rate"><input inputMode="decimal" value={tax.defaultRate / 100} onChange={(e) => setTax({ defaultRate: Math.round((Number(e.target.value) || 0) * 100) })} /></Field>
        </div>
        <Segmented value={tax.mode} onChange={(mode) => setTax({ mode })} options={[['exclusive', 'Prices exclude tax'], ['inclusive', 'Prices include tax']]} />
        <Toggle checked={tax.split} onChange={(split) => setTax({ split })} label={`Split into ${tax.splitNames.join(' + ')}`} hint="Shows two equal halves on the bill (Indian GST intra-state)." />
        {tax.split && <div className="form-grid two">
          <Field label="First half"><input value={tax.splitNames[0]} maxLength={12} onChange={(e) => setTax({ splitNames: [e.target.value, tax.splitNames[1]] })} /></Field>
          <Field label="Second half"><input value={tax.splitNames[1]} maxLength={12} onChange={(e) => setTax({ splitNames: [tax.splitNames[0], e.target.value] })} /></Field>
        </div>}
      </>}
    </fieldset>
    <fieldset className="box">
      <legend>Bill design</legend>
      <p className="muted small">Every design prints the same amounts. Thermal designs fit 58 / 80 mm roll printers; full-page designs print on A4 or A5. The preview uses your own details and tax setup.</p>
      <TemplateGallery value={draft.bill.template} onChange={(template) => setBill({ template })} bill={sample} settings={draft} name={restaurant.name} />
      <Toggle checked={draft.bill.staffPick} onChange={(staffPick) => setBill({ staffPick })} label="Let billing staff pick another design per bill" hint="Off: everyone prints your chosen design. You and managers can always switch." />
      <Toggle checked={draft.bill.autoPrint} onChange={(autoPrint) => setBill({ autoPrint })} label="Print automatically when a bill is generated" hint="Opens the print dialog right after Generate bill." />
      <Toggle checked={draft.bill.showGuestCount} onChange={(showGuestCount) => setBill({ showGuestCount })} label="Show the number of guests on full-page bills" />
    </fieldset>
    <fieldset className="box">
      <legend>Bill</legend>
      <Field label="Service charge %" hint="0 to turn off. Added before tax."><input inputMode="decimal" value={draft.serviceCharge / 100} onChange={(e) => setDraft({ ...draft, serviceCharge: Math.max(0, Math.min(3000, Math.round((Number(e.target.value) || 0) * 100))) })} /></Field>
      <Toggle checked={draft.roundOff} onChange={(roundOff) => setDraft({ ...draft, roundOff })} label="Round off the total" hint="Rounds to the nearest whole unit." />
      <Field label="Header line" hint="e.g. FSSAI licence number"><input value={draft.billHeader} maxLength={200} onChange={(e) => setDraft({ ...draft, billHeader: e.target.value })} /></Field>
      <Field label="Footer"><input value={draft.billFooter} maxLength={200} onChange={(e) => setDraft({ ...draft, billFooter: e.target.value })} /></Field>
    </fieldset>
    <fieldset className="box">
      <legend>Payment methods</legend>
      <div className="chips">{methods.map((m) => <button key={m} className={cx('chip', draft.paymentMethods.includes(m) && 'on')} onClick={() => {
        const next = draft.paymentMethods.includes(m) ? draft.paymentMethods.filter((x) => x !== m) : [...draft.paymentMethods, m];
        if (next.length) setDraft({ ...draft, paymentMethods: next });
      }}>{m.toUpperCase()}</button>)}</div>
    </fieldset>
    {bar}
  </>;
}

const staffRoles: StaffRole[] = ['waiter', 'cashier', 'kitchen', 'manager'];
function RolesTab() {
  const { draft, setDraft, bar } = useDraft();
  const perms = Object.keys(permissionLabels) as (keyof RolePermissions)[];
  const setPerm = (role: StaffRole, p: keyof RolePermissions, v: boolean) => setDraft({ ...draft, permissions: { ...draft.permissions, [role]: { ...draft.permissions[role], [p]: v } } });
  const setMgr = (k: keyof Settings['manager'], v: boolean) => setDraft({ ...draft, manager: { ...draft.manager, [k]: v } });
  return <>
    <h2>Roles & permissions</h2>
    <p className="muted">Decide what each role can do on shared devices. You, the owner, can always do everything.</p>
    <div className="callout">
      <Toggle checked={draft.permissions.waiter.generateBill} onChange={(v) => setPerm('waiter', 'generateBill', v)} label="Waiters can generate bills" hint="Turn off to keep billing with yourself or the cashier. Waiters can then only request the bill." />
      <Toggle checked={draft.permissions.waiter.settleBill} onChange={(v) => setPerm('waiter', 'settleBill', v)} label="Waiters can collect payment" hint="Lets waiters record cash, card or UPI and close the table." />
    </div>
    <div className="table-scroll">
      <table className="perm-table">
        <thead><tr><th>Permission</th>{staffRoles.map((r) => <th key={r}>{roleLabels[r]}{r === 'cashier' && !draft.features.cashierDesk && <small> (off)</small>}</th>)}</tr></thead>
        <tbody>{perms.map((p) => <tr key={p}>
          <td><b>{permissionLabels[p][0]}</b><small>{permissionLabels[p][1]}</small></td>
          {staffRoles.map((r) => <td key={r}><input type="checkbox" aria-label={`${roleLabels[r]}: ${permissionLabels[p][0]}`} checked={draft.permissions[r][p]} onChange={(e) => setPerm(r, p, e.target.checked)} disabled={r === 'cashier' && !draft.features.cashierDesk} /></td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <fieldset className="box">
      <legend>Managers signed in with their own account can</legend>
      <Toggle checked={draft.manager.menu} onChange={(v) => setMgr('menu', v)} label="Edit the menu" />
      <Toggle checked={draft.manager.floor} onChange={(v) => setMgr('floor', v)} label="Edit the floor plan" />
      <Toggle checked={draft.manager.staff} onChange={(v) => setMgr('staff', v)} label="Add and edit staff" />
      <Toggle checked={draft.manager.reports} onChange={(v) => setMgr('reports', v)} label="See sales reports" />
      <Toggle checked={draft.manager.devices} onChange={(v) => setMgr('devices', v)} label="Add and remove devices" />
    </fieldset>
    <Field label="Lock shared devices after inactivity"><select value={draft.lockAfterMinutes} onChange={(e) => setDraft({ ...draft, lockAfterMinutes: Number(e.target.value) })}>
      <option value={0}>Never</option><option value={2}>2 minutes</option><option value={5}>5 minutes</option><option value={15}>15 minutes</option><option value={60}>1 hour</option>
    </select></Field>
    {bar}
  </>;
}

function FeaturesTab() {
  const { draft, setDraft, bar } = useDraft();
  const f = draft.features;
  const set = (k: keyof Settings['features'], v: boolean) => setDraft({ ...draft, features: { ...f, [k]: v } });
  const [station, setStation] = useState('');
  return <>
    <h2>Features</h2>
    <fieldset className="box feature">
      <legend><Wallet size={16} /> Cashier desk</legend>
      <Toggle checked={f.cashierDesk} onChange={(v) => set('cashierDesk', v)} label="Separate cashier / biller dashboard" hint="Adds a Cashier desk screen for staff with the Cashier role: bill queue, payments and the day’s collection. Choose what cashiers can do in Roles & permissions." />
    </fieldset>
    <fieldset className="box feature">
      <legend><ChefHat size={16} /> Kitchen</legend>
      <Toggle checked={f.kitchenDisplay} onChange={(v) => set('kitchenDisplay', v)} label="Kitchen display (KDS)" hint="KOTs appear on a kitchen screen instead of only printing." />
      <Toggle checked={f.autoSendKot} onChange={(v) => set('autoSendKot', v)} label="Send items to the kitchen automatically" hint="Skips the Send button: every item goes to the kitchen when added." />
      <div className="field"><span className="field-label">Kitchen stations</span>
        <div className="chips">{draft.kitchenStations.map((s) => <span key={s} className="chip on">{s}{draft.kitchenStations.length > 1 && <button aria-label={`Remove ${s}`} onClick={() => setDraft({ ...draft, kitchenStations: draft.kitchenStations.filter((x) => x !== s) })}>×</button>}</span>)}
          <form className="row" onSubmit={(e) => { e.preventDefault(); const v = station.trim().toLowerCase(); if (v && !draft.kitchenStations.includes(v) && draft.kitchenStations.length < 8) setDraft({ ...draft, kitchenStations: [...draft.kitchenStations, v] }); setStation(''); }}>
            <input className="small-input" value={station} maxLength={20} onChange={(e) => setStation(e.target.value)} placeholder="e.g. bar, tandoor" /><Btn size="sm" type="submit">Add</Btn>
          </form>
        </div>
        <span className="field-hint">Each category is prepared at one station; kitchen screens can filter by station.</span>
      </div>
    </fieldset>
    <fieldset className="box feature">
      <legend><Users size={16} /> Service</legend>
      <Toggle checked={f.takeaway} onChange={(v) => set('takeaway', v)} label="Takeaway orders" />
      <Toggle checked={f.delivery} onChange={(v) => set('delivery', v)} label="Delivery orders" />
      <Toggle checked={f.askGuests} onChange={(v) => set('askGuests', v)} label="Ask number of guests when seating" />
      <Toggle checked={f.guestOrders} onChange={(v) => set('guestOrders', v)} label="Guests can order from the table QR code" hint="Guests pick dishes on their phone; a waiter confirms each order before it goes to the kitchen. Calling a waiter and asking for the bill always work." />
    </fieldset>
    {bar}
  </>;
}

interface TeamDevice { id: string; name: string; mode: DeviceMode; series: string; last_seen_at: string | null; revoked_at: string | null; created_at: string }
interface TeamMember { id: string; email: string; name: string; role: 'owner' | 'manager'; status: string; clerk_user_id: string | null }

function useTeam() {
  const rid = useSession().device!.restaurant_id;
  const [team, setTeam] = useState<{ members: TeamMember[]; devices: TeamDevice[] } | null>(null);
  const [error, setError] = useState('');
  const load = () => api<{ members: TeamMember[]; devices: TeamDevice[] }>(`/restaurants/${rid}/team`, { auth: 'clerk' }).then((t) => { setTeam(t); setError(''); }).catch((e) => setError(e.message));
  useEffect(() => { void load(); }, [rid]);
  return { rid, team, error, load };
}

const modeLabel: Record<DeviceMode, string> = { any: 'Full (floor + billing)', floor: 'Waiter / floor', kitchen: 'Kitchen display', cashier: 'Cashier' };
const modeIcon: Record<DeviceMode, ReactElement> = { any: <Laptop size={18} />, floor: <Smartphone size={18} />, kitchen: <ChefHat size={18} />, cashier: <Wallet size={18} /> };

function DevicesTab() {
  const { rid, team, error, load } = useTeam();
  const me = useSession().device!;
  const [adding, setAdding] = useState(false);
  const [revoke, setRevoke] = useState<TeamDevice | null>(null);
  const [, run] = useAction();
  const active = team?.devices.filter((d) => !d.revoked_at) ?? [];
  return <>
    <div className="row spread"><div><h2>Devices</h2><p className="muted">Tablets, phones and kitchen screens paired to this restaurant. Each works offline.</p></div><Btn variant="primary" onClick={() => setAdding(true)}><Plus size={16} /> Add device</Btn></div>
    {error ? <p className="notice">{error}</p> : !team ? <ListSkeleton rows={3} /> : <ul className="device-list">
      {active.map((d) => <li key={d.id}>
        <span className="device-icon">{modeIcon[d.mode]}</span>
        <span className="grow"><strong>{d.name}{d.id === me.id && <span className="flag">This device</span>}</strong><small>{modeLabel[d.mode]} · series {d.series} · {d.last_seen_at ? `seen ${dateTimeOf(d.last_seen_at)}` : 'not used yet'}</small></span>
        <select aria-label="Device type" value={d.mode} onChange={(e) => run(async () => { await api(`/restaurants/${rid}/devices/${d.id}`, { method: 'PATCH', auth: 'clerk', body: { mode: e.target.value } }); await load(); }, 'Updated')}>
          {(Object.keys(modeLabel) as DeviceMode[]).map((m) => <option key={m} value={m}>{modeLabel[m]}</option>)}
        </select>
        {d.id !== me.id && <button className="icon-btn sm" aria-label="Remove device" onClick={() => setRevoke(d)}><Trash2 size={15} /></button>}
      </li>)}
    </ul>}
    {adding && <PairModal rid={rid} onClose={() => { setAdding(false); void load(); }} />}
    {revoke && <Confirm danger title={`Remove ${revoke.name}?`} confirm="Remove device" body={<p>The device is signed out immediately. Unsynced changes on it are lost.</p>} onClose={() => setRevoke(null)} onConfirm={async () => { await api(`/restaurants/${rid}/devices/${revoke.id}`, { method: 'PATCH', auth: 'clerk', body: { revoke: true } }); await load(); toast('Device removed'); }} />}
  </>;
}

function PairModal({ rid, onClose }: { rid: string; onClose: () => void }) {
  const [name, setName] = useState('Floor tablet');
  const [mode, setMode] = useState<DeviceMode>('floor');
  const [code, setCode] = useState<{ code: string; expires_at: string } | null>(null);
  const [qr, setQr] = useState('');
  const [busy, run] = useAction();
  const link = useMemo(() => code ? `${location.origin}/app?code=${code.code}` : '', [code]);
  useEffect(() => { if (link) QRCode.toDataURL(link, { margin: 1, width: 220, color: { dark: '#1d2b23', light: '#ffffff' } }).then(setQr).catch(() => setQr('')); }, [link]);
  return <Modal title="Add a device" subtitle="Pair a tablet, phone or kitchen screen" onClose={onClose}>
    {!code ? <>
      <Field label="Device name"><input autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></Field>
      <fieldset className="role-pick"><legend>Used for</legend>
        {(Object.keys(modeLabel) as DeviceMode[]).map((m) => <label key={m} className={cx('opt', mode === m && 'on')}><input type="radio" name="mode" checked={mode === m} onChange={() => setMode(m)} />{modeIcon[m]}<span><b>{modeLabel[m]}</b></span></label>)}
      </fieldset>
      <Btn variant="primary" size="lg" busy={busy} disabled={!name.trim()} onClick={() => run(async () => setCode(await api(`/restaurants/${rid}/pairing`, { method: 'POST', auth: 'clerk', body: { name: name.trim(), mode } })))}>Get pairing code</Btn>
    </> : <div className="pair-result">
      {qr && <img src={qr} width={220} height={220} alt="QR code to pair the device" />}
      <p>On the new device open <b>{location.host}/app</b> and enter</p>
      <div className="big-code">{code.code}<button className="icon-btn sm" aria-label="Copy" onClick={() => { void navigator.clipboard.writeText(code.code); toast('Copied'); }}><Copy size={15} /></button></div>
      <p className="muted small">Or scan the QR code. The code works once and expires in 15 minutes.</p>
      <Btn onClick={onClose}>Done</Btn>
    </div>}
  </Modal>;
}

function ManagersTab() {
  const { rid, team, error, load } = useTeam();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [remove, setRemove] = useState<TeamMember | null>(null);
  const [busy, run] = useAction();
  return <>
    <h2>Managers</h2>
    <p className="muted">Managers sign in with their own account and can manage the restaurant on any paired device. Choose their powers in Roles & permissions.</p>
    <form className="invite" onSubmit={(e) => { e.preventDefault(); void run(async () => { await api(`/restaurants/${rid}/members`, { method: 'POST', auth: 'clerk', body: { email, name } }); setEmail(''); setName(''); await load(); }, 'Invitation saved. They get access when they sign up with this email.'); }}>
      <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="manager@email.com" aria-label="Email" />
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name (optional)" aria-label="Name" />
      <Btn type="submit" variant="primary" busy={busy}>Invite</Btn>
    </form>
    {error ? <p className="notice">{error}</p> : !team ? <ListSkeleton rows={3} /> : !team.members.length ? <Empty title="No managers yet" /> :
      <ul className="device-list">{team.members.map((m) => <li key={m.id}>
        <span className="device-icon"><UserCog size={18} /></span>
        <span className="grow"><strong>{m.name || m.email}</strong><small>{m.email} · {m.role === 'owner' ? 'Owner' : 'Manager'} · {m.clerk_user_id ? 'active' : 'invited'}</small></span>
        {m.role !== 'owner' && <button className="icon-btn sm" aria-label="Remove" onClick={() => setRemove(m)}><Trash2 size={15} /></button>}
      </li>)}</ul>}
    {remove && <Confirm danger title={`Remove ${remove.email}?`} confirm="Remove" onClose={() => setRemove(null)} onConfirm={async () => { await api(`/restaurants/${rid}/members/${remove.id}`, { method: 'DELETE', auth: 'clerk' }); await load(); }} />}
  </>;
}

function AccountTab() {
  const session = useSession();
  const [unpair, setUnpair] = useState(false);
  return <>
    <h2>Account</h2>
    {session.owner && <div className="box"><p><b>{session.owner.name}</b><br /><span className="muted">{session.owner.email} · {session.owner.role === 'owner' ? 'Owner' : 'Manager'}</span></p>
      <div className="row"><Btn onClick={() => void loadClerk().then((c) => c?.openUserProfile())}>Manage account & security</Btn>
        <Btn variant="ghost" onClick={() => void loadClerk().then((c) => c?.signOut({ redirectUrl: '/app' }))}><LogOut size={15} /> Sign out on this device</Btn></div>
      <p className="muted small">Signing out keeps this device paired for staff. Your owner tools need you to sign in again.</p>
    </div>}
    <div className="box danger-zone"><h3>Unpair this device</h3><p className="muted">Removes the restaurant data from this browser. Unsynced changes are lost.</p><Btn variant="danger" onClick={() => setUnpair(true)}>Unpair device</Btn></div>
    {unpair && <Confirm danger title="Unpair this device?" confirm="Unpair" onClose={() => setUnpair(false)} onConfirm={() => { dispatchEvent(new CustomEvent('asceltable:unpair')); }} />}
  </>;
}
