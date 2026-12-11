import { useState } from 'react';
import { ArrowLeft, ArrowRight, Building2, Check, ChefHat, Globe2, LayoutGrid, Trash2, Users, UtensilsCrossed } from 'lucide-react';
import { saveRows } from '../../client/actions';
import { hashPin, useSession, validPin } from '../../client/session';
import { setServerPin } from '../../client/staffAccess';
import { live, settingsOf, uid, useData } from '../../client/store';
import { toMinor } from '../../lib/billing';
import { roleLabels } from '../../lib/settings';
import { countries, menuTemplates } from '../../lib/templates';
import type { Entity, Settings, StaffRole } from '../../lib/types';
import { layoutTables } from './FloorDesigner';
import { updateRestaurant } from './SettingsView';
import { Btn, cx, Field, Toggle, useAction } from './ui';
import { photoFor } from '../../lib/dish-photos';

const steps = [
  { id: 'business', label: 'Business', icon: <Building2 size={16} /> },
  { id: 'region', label: 'Region & tax', icon: <Globe2 size={16} /> },
  { id: 'floor', label: 'Tables', icon: <LayoutGrid size={16} /> },
  { id: 'menu', label: 'Menu', icon: <UtensilsCrossed size={16} /> },
  { id: 'team', label: 'Team & billing', icon: <Users size={16} /> },
] as const;

function withCountry(s: Settings, code: string): Settings {
  const c = countries.find((x) => x.code === code) ?? countries[0];
  return { ...s, currency: c.currency, locale: c.locale, timezone: c.timezone, taxIdLabel: c.taxIdLabel, tax: { ...s.tax, label: c.tax.label, defaultRate: c.tax.rate, split: c.tax.split, splitNames: c.tax.split ? c.tax.splitNames : s.tax.splitNames, mode: c.tax.mode } };
}

type NewStaff = { name: string; role: StaffRole; pin: string };

export default function Onboarding() {
  const restaurant = useData((s) => s.restaurant)!;
  const current = useData(settingsOf);
  const hasFloor = useData((s) => live(s.area).length > 0);
  const hasMenu = useData((s) => live(s.item).length > 0);
  const session = useSession();
  const [step, setStep] = useState(0);
  const [name, setName] = useState(restaurant.name);
  const [country, setCountry] = useState(() => countries.find((c) => c.currency === current.currency)?.code
    ?? countries.find((c) => c.timezone === Intl.DateTimeFormat().resolvedOptions().timeZone)?.code ?? 'IN');
  // Start from the chosen country's preset so tax, currency and labels always agree.
  const [s, setS] = useState<Settings>(() => withCountry(current, country));
  const [floor, setFloor] = useState({ area: 'Main dining', tables: '10', seats: '4', skip: hasFloor });
  const [template, setTemplate] = useState<string>(hasMenu ? 'skip' : 'indian');
  const [team, setTeam] = useState<NewStaff[]>([{ name: '', role: 'waiter', pin: '' }]);
  const [busy, run] = useAction();

  const applyCountry = (code: string) => { setCountry(code); setS(withCountry(s, code)); };
  const perm = (role: StaffRole, key: 'generateBill' | 'settleBill', v: boolean) => setS({ ...s, permissions: { ...s.permissions, [role]: { ...s.permissions[role], [key]: v } } });

  const validTeam = team.filter((t) => t.name.trim());
  const teamError = validTeam.find((t) => !validPin(t.pin)) ? 'Each person needs a 4-digit PIN.' : '';

  const finish = () => run(async () => {
    if (teamError) throw new Error(teamError);
    const rows: [Entity, Record<string, unknown> & { id: string }][] = [];
    if (!floor.skip) {
      const area = { id: uid(), name: floor.area.trim() || 'Main dining', position: 0, width: 14, depth: 10, floor: '#e7ddc7', deleted: false };
      rows.push(['area', area]);
      for (const t of layoutTables(area, Math.max(1, Math.min(60, Number(floor.tables) || 1)), Math.max(1, Math.min(20, Number(floor.seats) || 4)), 1)) rows.push(['fixture', t]);
    }
    const tpl = menuTemplates.find((t) => t.id === template);
    if (tpl) tpl.categories.forEach((c, ci) => {
      const station = c.station && s.kitchenStations.includes(c.station) ? c.station : s.kitchenStations[0];
      const cat = { id: uid(), name: c.name, position: ci, station, color: '', deleted: false };
      rows.push(['category', cat]);
      c.items.forEach(([n, price, diet], ii) => rows.push(['item', { id: uid(), category_id: cat.id, name: n, short_code: '', description: '', price: toMinor(price, s.currency), tax_rate: s.tax.defaultRate, diet: diet ?? '', station: '', available: true, options: [], position: ii, image: photoFor(n), deleted: false }]));
    });
    const pins: [string, string][] = [];
    for (const t of validTeam) {
      const id = uid();
      pins.push([id, t.pin]);
      rows.push(['staff', { id, name: t.name.trim(), role: t.role, color: ['#254a37', '#7a4b2a', '#467758', '#8c3b4a', '#548164'][rows.length % 5], pin_hash: await hashPin(t.pin), active: true, sort: 0, deleted: false }]);
    }
    await updateRestaurant(restaurant.id, { name: name.trim(), settings: s });
    if (rows.length) await saveRows(rows);
    await Promise.all(pins.map(([id, pin]) => setServerPin(restaurant.id, id, pin)));
    await updateRestaurant(restaurant.id, { onboarded: true });
  }, 'Your restaurant is ready');

  const next = () => setStep((x) => Math.min(steps.length - 1, x + 1));
  const canNext = step !== 0 || name.trim().length >= 2;

  return <div className="onboarding">
    <aside className="ob-side">
      <div className="brand"><img src="/mark.svg" width="34" height="34" alt="" /><b>AscelTable</b></div>
      <h1>Set up {name || 'your restaurant'}</h1>
      <p>About three minutes. You can change everything later in Settings.</p>
      <ol className="ob-steps">{steps.map((st, i) => <li key={st.id} className={cx(i === step && 'on', i < step && 'done')}><button onClick={() => i <= step && setStep(i)}>{i < step ? <Check size={16} /> : st.icon}{st.label}</button></li>)}</ol>
      <p className="muted small">Signed in as {session.owner?.email}</p>
    </aside>
    <main className="ob-main">
      <div className="ob-card">
        {step === 0 && <>
          <h2>Tell us about the business</h2>
          <Field label="Restaurant name"><input autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></Field>
          <div className="type-grid">{([['restaurant', 'Restaurant'], ['cafe', 'Café'], ['bar', 'Bar / pub'], ['qsr', 'Quick service'], ['cloud_kitchen', 'Cloud kitchen'], ['bakery', 'Bakery']] as [Settings['businessType'], string][]).map(([v, l]) => <button key={v} className={cx('type-card', s.businessType === v && 'on')} onClick={() => { setS({ ...s, businessType: v, features: { ...s.features, takeaway: true, delivery: v === 'cloud_kitchen' || v === 'qsr', askGuests: v !== 'qsr' && v !== 'cloud_kitchen' } }); if (v === 'cafe' || v === 'bakery') setTemplate(hasMenu ? 'skip' : 'cafe'); if (v === 'qsr') setTemplate(hasMenu ? 'skip' : 'qsr'); }}>{l}</button>)}</div>
          <div className="form-grid">
            <Field label="Phone" hint="Printed on bills"><input value={s.phone} maxLength={30} onChange={(e) => setS({ ...s, phone: e.target.value })} /></Field>
            <Field label="Address" hint="Printed on bills"><input value={s.address} maxLength={300} onChange={(e) => setS({ ...s, address: e.target.value })} /></Field>
          </div>
        </>}
        {step === 1 && <>
          <h2>Region and tax</h2>
          <Field label="Country"><select value={country} onChange={(e) => applyCountry(e.target.value)}>{countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></Field>
          <Toggle checked={s.tax.enabled !== false} onChange={(enabled) => setS({ ...s, tax: { ...s.tax, enabled } })} label={`Charge ${s.tax.label || 'tax'} on bills`} hint={`Turn off if you are not registered for ${s.tax.label || 'tax'}. You can change this later in Settings.`} />
          {s.tax.enabled !== false && <>
          <div className="form-grid">
            <Field label="Tax name"><input value={s.tax.label} maxLength={20} onChange={(e) => setS({ ...s, tax: { ...s.tax, label: e.target.value } })} /></Field>
            <Field label="Default rate %"><input inputMode="decimal" value={s.tax.defaultRate / 100} onChange={(e) => setS({ ...s, tax: { ...s.tax, defaultRate: Math.round((Number(e.target.value) || 0) * 100) } })} /></Field>
            <Field label={s.taxIdLabel} hint="Optional"><input value={s.taxId} maxLength={30} onChange={(e) => setS({ ...s, taxId: e.target.value.toUpperCase() })} /></Field>
            <Field label="Currency"><input value={s.currency} readOnly /></Field>
          </div>
          <div className="row"><button className={cx('chip', s.tax.mode === 'exclusive' && 'on')} onClick={() => setS({ ...s, tax: { ...s.tax, mode: 'exclusive' } })}>Menu prices exclude tax</button><button className={cx('chip', s.tax.mode === 'inclusive' && 'on')} onClick={() => setS({ ...s, tax: { ...s.tax, mode: 'inclusive' } })}>Menu prices include tax</button></div>
          {country === 'IN' && <Toggle checked={s.tax.split} onChange={(split) => setS({ ...s, tax: { ...s.tax, split } })} label="Show CGST and SGST separately" />}
          </>}
        </>}
        {step === 2 && <>
          <h2>Your tables</h2>
          {hasFloor && <p className="notice">You already have a floor plan.</p>}
          <Toggle checked={floor.skip} onChange={(skip) => setFloor({ ...floor, skip })} label="Skip — I’ll draw the floor plan myself" hint="Counter-only or takeaway businesses can skip tables." />
          {!floor.skip && <div className="form-grid three">
            <Field label="Area name"><input value={floor.area} maxLength={60} onChange={(e) => setFloor({ ...floor, area: e.target.value })} /></Field>
            <Field label="Number of tables"><input type="number" min={1} max={60} value={floor.tables} onChange={(e) => setFloor({ ...floor, tables: e.target.value })} /></Field>
            <Field label="Seats per table"><input type="number" min={1} max={20} value={floor.seats} onChange={(e) => setFloor({ ...floor, seats: e.target.value })} /></Field>
          </div>}
          {!floor.skip && <div className="mini-floor" aria-hidden="true">{Array.from({ length: Math.min(60, Number(floor.tables) || 0) }, (_, i) => <span key={i}>T{i + 1}</span>)}</div>}
          <p className="muted small">Tables are placed in a grid. Drag them into the real layout later in Floor plan.</p>
        </>}
        {step === 3 && <>
          <h2>Start your menu</h2>
          <div className="type-grid">
            {menuTemplates.map((t) => <button key={t.id} className={cx('type-card tall', template === t.id && 'on')} onClick={() => setTemplate(t.id)}><b>{t.name}</b><small>{t.hint}</small><small>{t.categories.reduce((x, c) => x + c.items.length, 0)} sample dishes</small></button>)}
            <button className={cx('type-card tall', template === 'skip' && 'on')} onClick={() => setTemplate('skip')}><b>{hasMenu ? 'Keep my menu' : 'Start empty'}</b><small>Add dishes yourself in Menu</small></button>
          </div>
          <p className="muted small">Sample prices are examples in {s.currency}. Edit or delete anything later.</p>
        </>}
        {step === 4 && <>
          <h2>Team and billing</h2>
          <fieldset className="box">
            <legend>Who can bill?</legend>
            <Toggle checked={s.permissions.waiter.generateBill} onChange={(v) => perm('waiter', 'generateBill', v)} label="Waiters can generate the bill after food is served" hint="Off: billing stays with you (or the cashier). Waiters can only request the bill." />
            <Toggle checked={s.permissions.waiter.settleBill} onChange={(v) => perm('waiter', 'settleBill', v)} label="Waiters can collect payment" />
            <Toggle checked={s.features.cashierDesk} onChange={(v) => setS({ ...s, features: { ...s.features, cashierDesk: v } })} label="Use a separate cashier desk" hint="Adds a dedicated billing dashboard for staff with the Cashier role." />
            <Toggle checked={s.features.kitchenDisplay} onChange={(v) => setS({ ...s, features: { ...s.features, kitchenDisplay: v } })} label="Kitchen display" hint="Send orders to a kitchen screen." />
          </fieldset>
          <fieldset className="box">
            <legend>Staff who sign in with a PIN</legend>
            {team.map((t, i) => <div key={i} className="staff-row">
              <input value={t.name} placeholder="Name" maxLength={80} onChange={(e) => setTeam(team.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} aria-label="Name" />
              <select value={t.role} onChange={(e) => setTeam(team.map((x, j) => j === i ? { ...x, role: e.target.value as StaffRole } : x))} aria-label="Role">
                {(['waiter', 'kitchen', 'cashier', 'manager'] as StaffRole[]).filter((r) => r !== 'cashier' || s.features.cashierDesk).map((r) => <option key={r} value={r}>{roleLabels[r]}</option>)}
              </select>
              <input className="pin-input" inputMode="numeric" maxLength={4} placeholder="PIN" value={t.pin} onChange={(e) => setTeam(team.map((x, j) => j === i ? { ...x, pin: e.target.value.replace(/\D/g, '') } : x))} aria-label="4-digit PIN" />
              <button className="icon-btn sm" aria-label="Remove" onClick={() => setTeam(team.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
            </div>)}
            {team.length < 20 && <Btn size="sm" onClick={() => setTeam([...team, { name: '', role: 'waiter', pin: '' }])}>Add person</Btn>}
            {teamError && <p className="field-error">{teamError}</p>}
            <p className="muted small">You can skip this and add staff later.</p>
          </fieldset>
        </>}
        <footer className="ob-foot">
          {step > 0 ? <Btn variant="ghost" onClick={() => setStep(step - 1)}><ArrowLeft size={16} /> Back</Btn> : <span />}
          {step < steps.length - 1 ? <Btn variant="primary" disabled={!canNext} onClick={next}>Continue <ArrowRight size={16} /></Btn>
            : <Btn variant="primary" size="lg" busy={busy} onClick={finish}><ChefHat size={18} /> Open my restaurant</Btn>}
        </footer>
      </div>
    </main>
  </div>;
}
