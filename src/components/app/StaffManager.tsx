import { useState } from 'react';
import { KeyRound, Pencil, Plus, Users } from 'lucide-react';
import { saveRow } from '../../client/actions';
import { hashPin, validPin } from '../../client/session';
import { live, settingsOf, sortBy, uid, useData } from '../../client/store';
import { roleLabels } from '../../lib/settings';
import type { Staff, StaffRole } from '../../lib/types';
import { initials } from './LockScreen';
import { Btn, cx, Empty, Field, Modal, Toggle, useAction } from './ui';

const colors = ['#254a37', '#7a4b2a', '#3d5a80', '#8c3b4a', '#5b4b8a', '#2f6f73', '#9a6b16', '#4a5d23'];

export default function StaffManager() {
  const staff = useData((s) => sortBy(live(s.staff), (x) => (x.active ? '0' : '1') + x.role + x.name));
  const settings = useData(settingsOf);
  const [edit, setEdit] = useState<Partial<Staff> | null>(null);
  return <div className="view">
    <header className="view-head">
      <div><h1>Staff</h1><p className="muted">Each person signs in on shared devices with a 4-digit PIN. Permissions per role are in Settings → Roles.</p></div>
      <div className="head-actions"><Btn variant="primary" onClick={() => setEdit({ role: 'waiter', active: true })}><Plus size={16} /> Add staff</Btn></div>
    </header>
    {!staff.length ? <Empty icon={<Users size={28} />} title="No staff yet"><Btn variant="primary" onClick={() => setEdit({ role: 'waiter', active: true })}>Add the first person</Btn></Empty> :
      <div className="staff-grid">{staff.map((s) => <button key={s.id} className={cx('staff-card', !s.active && 'inactive')} onClick={() => setEdit(s)}>
        <span className="avatar" style={{ background: s.color }}>{initials(s.name)}</span>
        <span><strong>{s.name}</strong><small>{roleLabels[s.role]}{!s.active && ' · inactive'}{s.role === 'cashier' && !settings.features.cashierDesk && ' · cashier desk is off'}</small></span>
        <Pencil size={15} className="muted" />
      </button>)}</div>}
    {edit && <StaffEditor staff={edit} onClose={() => setEdit(null)} />}
  </div>;
}

export function StaffEditor({ staff, onClose }: { staff: Partial<Staff>; onClose: () => void }) {
  const settings = useData(settingsOf);
  const [name, setName] = useState(staff.name ?? '');
  const [role, setRole] = useState<StaffRole>(staff.role ?? 'waiter');
  const [color, setColor] = useState(staff.color ?? colors[Math.floor(Math.random() * colors.length)]);
  const [active, setActive] = useState(staff.active ?? true);
  const [pin, setPin] = useState('');
  const [busy, run] = useAction();
  const isNew = !staff.id;
  const save = () => run(async () => {
    if (!name.trim()) throw new Error('Enter a name.');
    if ((isNew || pin) && !validPin(pin)) throw new Error('PIN must be exactly 4 digits.');
    if (pin && /^(\d)\1{3}$|^(0123|1234|2345|3456|4567|5678|6789)$/.test(pin)) throw new Error('Choose a less obvious PIN.');
    const row: Record<string, unknown> & { id: string } = { id: staff.id ?? uid(), name: name.trim(), role, color, active };
    if (pin) row.pin_hash = await hashPin(pin);
    if (isNew) Object.assign(row, { sort: 0, deleted: false });
    await saveRow('staff', row);
    onClose();
  }, isNew ? 'Staff added' : 'Saved');
  const roles: [StaffRole, string][] = [['waiter', 'Takes orders, sends KOTs' + (settings.permissions.waiter.generateBill ? ', can bill' : '')], ['kitchen', 'Kitchen display'], ['cashier', settings.features.cashierDesk ? 'Bills and payments' : 'Turn on the cashier desk in Settings'], ['manager', 'Everything on the floor']];
  return <Modal title={isNew ? 'Add staff' : `Edit ${staff.name}`} onClose={onClose} footer={<>
    {!isNew && <Btn variant="danger" onClick={() => run(async () => { await saveRow('staff', { id: staff.id!, deleted: true, active: false }); onClose(); }, 'Removed')}>Remove</Btn>}
    <span className="grow" /><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn variant="primary" busy={busy} onClick={save}>Save</Btn>
  </>}>
    <Field label="Name"><input autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
    <fieldset className="role-pick"><legend>Role</legend>
      {roles.map(([r, hint]) => <label key={r} className={cx('opt', role === r && 'on')}><input type="radio" name="role" checked={role === r} onChange={() => setRole(r)} /><span><b>{roleLabels[r]}</b><small>{hint}</small></span></label>)}
    </fieldset>
    <Field label={isNew ? '4-digit PIN' : 'New PIN'} hint={isNew ? 'Share it privately with the staff member.' : 'Leave empty to keep the current PIN.'}>
      <div className="row"><KeyRound size={16} className="muted" /><input inputMode="numeric" autoComplete="off" maxLength={4} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} className="pin-input" placeholder="••••" /></div>
    </Field>
    <Field label="Colour"><div className="swatches">{colors.map((c) => <button key={c} className={cx('swatch', color === c && 'on')} style={{ background: c }} onClick={() => setColor(c)} aria-label={c} />)}</div></Field>
    {!isNew && <Toggle checked={active} onChange={setActive} label="Active" hint="Inactive staff cannot sign in." />}
  </Modal>;
}
