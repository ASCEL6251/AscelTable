import { lazy, Suspense, useMemo, useState } from 'react';
import { BellRing, LayoutGrid, Map as MapIcon, Minus, Plus, ReceiptText, ShoppingBag, Truck, Users } from 'lucide-react';
import { openOrder as openOrderAction } from '../../client/actions';
import { allowed, useSession } from '../../client/session';
import { itemsOf, live, settingsOf, sortBy, useData, type State } from '../../client/store';
import { lineTotal } from '../../lib/billing';
import { isTableKind, type Fixture, type Order } from '../../lib/types';
import { openOrder } from './Workspace';
import { Btn, cx, Elapsed, Empty, Field, Modal, Segmented, useAction, useMoney } from './ui';
import { toPlan } from './plan';

const Plan2D = lazy(() => import('../Plan2D'));

export interface TableStatus { table: Fixture; order?: Order; total: number; ready: number; unsent: number; inKitchen: number; billing: boolean }

export function tableStatuses(s: State): TableStatus[] {
  const orders = new Map<string, Order>();
  for (const o of s.order.values()) if (!o.deleted && o.table_id && (o.status === 'open' || o.status === 'billing')) orders.set(o.table_id, o);
  return live(s.fixture).filter((f) => isTableKind(f.kind)).map((table) => {
    const order = orders.get(table.id);
    if (!order) return { table, total: 0, ready: 0, unsent: 0, inKitchen: 0, billing: false };
    const items = itemsOf(s, order.id).filter((i) => i.status !== 'void');
    return {
      table, order, total: items.reduce((x, i) => x + lineTotal(i), 0),
      ready: items.filter((i) => i.status === 'ready').length,
      unsent: items.filter((i) => i.status === 'pending').length,
      inKitchen: items.filter((i) => i.status === 'sent' || i.status === 'preparing').length,
      billing: order.status === 'billing',
    };
  });
}

export function FloorView() {
  const areas = useData((s) => sortBy(live(s.area), (a) => a.position));
  const statuses = useData(tableStatuses);
  const settings = useData(settingsOf);
  const session = useSession();
  const fmt = useMoney();
  const [areaId, setAreaId] = useState<string>('all');
  const [mode, setMode] = useState<'grid' | 'plan'>('grid');
  const [seat, setSeat] = useState<Fixture | null>(null);
  const [takeaway, setTakeaway] = useState<'takeaway' | 'delivery' | null>(null);
  const area = areas.find((a) => a.id === areaId);
  const shown = sortBy(statuses.filter((t) => areaId === 'all' || t.table.area_id === areaId), (t) => t.table.label.padStart(6, '0'));
  const counts = { free: statuses.filter((t) => !t.order).length, busy: statuses.filter((t) => t.order).length, ready: statuses.filter((t) => t.ready).length };
  const canTake = allowed(settings, 'takeOrders');
  const plan = useMemo(() => area ? toPlan(area, shown.map((t) => t.table), shown) : null, [area, shown]);

  const [, run] = useAction();
  const tap = (t: TableStatus) => {
    if (t.order) openOrder(t.order.id);
    else if (canTake && settings.features.askGuests) setSeat(t.table);
    else if (canTake) void run(async () => { const o = await openOrderAction({ tableId: t.table.id, tableLabel: t.table.label, type: 'dine_in', guests: 0 }); openOrder(o.id); });
  };

  return <div className="view">
    <header className="view-head">
      <div><h1>Tables</h1><p className="muted">{counts.busy} occupied · {counts.free} free{counts.ready ? ` · ${counts.ready} with food ready` : ''}</p></div>
      <div className="head-actions">
        {canTake && settings.features.takeaway && <Btn onClick={() => setTakeaway('takeaway')}><ShoppingBag size={17} /> Takeaway</Btn>}
        {canTake && settings.features.delivery && <Btn onClick={() => setTakeaway('delivery')}><Truck size={17} /> Delivery</Btn>}
      </div>
    </header>
    <div className="toolbar">
      <div className="chips" role="tablist">
        <button role="tab" aria-selected={areaId === 'all'} className={cx('chip', areaId === 'all' && 'on')} onClick={() => setAreaId('all')}>All areas</button>
        {areas.map((a) => <button key={a.id} role="tab" aria-selected={areaId === a.id} className={cx('chip', areaId === a.id && 'on')} onClick={() => setAreaId(a.id)}>{a.name}</button>)}
      </div>
      {area && <Segmented size="sm" value={mode} onChange={setMode} options={[['grid', <><LayoutGrid size={15} /> Grid</>], ['plan', <><MapIcon size={15} /> Plan</>]]} />}
    </div>
    {!statuses.length ? <Empty icon={<LayoutGrid size={30} />} title="No tables yet">{session.actor?.kind === 'owner' ? <p>Add tables in <a className="link" href="/app/layout">Floor plan</a>.</p> : <p>The owner hasn’t set up tables yet.</p>}</Empty>
      : mode === 'plan' && plan && area ? <div className="plan-wrap"><Suspense fallback={<div className="loading-view">Loading plan…</div>}>
        <Plan2D layout={plan.layout} tables={plan.tables} selected="" readonly zoom={1} pan={false} snap fitVersion={0} update={() => undefined} add={() => undefined}
          select={(id) => { const t = shown.find((x) => x.table.id === id); if (t) tap(t); }} />
      </Suspense><Legend /></div>
      : <div className="table-grid">
        {shown.map((t) => <button key={t.table.id} className={cx('table-card', t.order ? 'busy' : 'free', t.billing && 'billing', t.ready > 0 && 'ready', t.table.kind === 'round' && 'round')} onClick={() => tap(t)}>
          <div className="tc-top"><strong>{t.table.label}</strong><span className="seats"><Users size={13} /> {t.order?.guests || t.table.seats}</span></div>
          {t.order ? <>
            <div className="tc-total">{fmt(t.total)}</div>
            <div className="tc-meta"><Elapsed since={t.order.opened_at} warnAfter={60} />{t.order.staff_name && <span>{t.order.staff_name.split(' ')[0]}</span>}</div>
            <div className="tc-flags">
              {t.billing && <span className="flag flag-bill"><ReceiptText size={12} /> Bill</span>}
              {t.ready > 0 && <span className="flag flag-ready"><BellRing size={12} /> {t.ready} ready</span>}
              {t.unsent > 0 && <span className="flag flag-unsent">{t.unsent} not sent</span>}
              {t.inKitchen > 0 && !t.ready && <span className="flag">{t.inKitchen} cooking</span>}
            </div>
          </> : <div className="tc-free">Free</div>}
        </button>)}
      </div>}
    {seat && <SeatModal table={seat} onClose={() => setSeat(null)} />}
    {takeaway && <TakeawayModal type={takeaway} onClose={() => setTakeaway(null)} />}
  </div>;
}

function Legend() {
  return <div className="legend"><span><i className="lg-free" /> Free</span><span><i className="lg-busy" /> Occupied</span><span><i className="lg-bill" /> Bill requested</span></div>;
}

function SeatModal({ table, onClose }: { table: Fixture; onClose: () => void }) {
  const [guests, setGuests] = useState(Math.min(table.seats || 2, 2));
  const [busy, run] = useAction();
  const start = () => run(async () => {
    const order = await openOrderAction({ tableId: table.id, tableLabel: table.label, type: 'dine_in', guests });
    onClose(); openOrder(order.id);
  });
  return <Modal title={`Seat ${table.label}`} subtitle={`${table.seats} seats`} onClose={onClose} footer={<><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn variant="primary" busy={busy} onClick={start}>Open table</Btn></>}>
    <Field label="Guests">
      <div className="stepper big">
        <button aria-label="Fewer guests" onClick={() => setGuests((g) => Math.max(1, g - 1))}><Minus size={20} /></button>
        <output>{guests}</output>
        <button aria-label="More guests" onClick={() => setGuests((g) => Math.min(99, g + 1))}><Plus size={20} /></button>
      </div>
    </Field>
    <div className="quick-guests">{[1, 2, 3, 4, 5, 6, 8].map((n) => <button key={n} className={cx('chip', guests === n && 'on')} onClick={() => setGuests(n)}>{n}</button>)}</div>
  </Modal>;
}

export function TakeawayModal({ type, onClose }: { type: 'takeaway' | 'delivery'; onClose: () => void }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, run] = useAction();
  const start = () => run(async () => {
    const order = await openOrderAction({ tableId: null, tableLabel: '', type, guests: 0, customerName: name.trim(), customerPhone: phone.trim() });
    onClose(); openOrder(order.id);
  });
  return <Modal title={type === 'takeaway' ? 'New takeaway' : 'New delivery'} onClose={onClose} footer={<><Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn variant="primary" busy={busy} disabled={type === 'delivery' && !phone.trim()} onClick={start}>Start order</Btn></>}>
    <Field label="Customer name" hint="Optional"><input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
    <Field label="Phone" hint={type === 'delivery' ? 'Required for delivery' : 'Optional'}><input value={phone} maxLength={20} inputMode="tel" onChange={(e) => setPhone(e.target.value)} /></Field>
  </Modal>;
}
