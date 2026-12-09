import { useState } from 'react';
import { Banknote, BellRing, CreditCard, ReceiptText, ShoppingBag, Smartphone, Wallet } from 'lucide-react';
import { billsOf, itemsOf, settingsOf, shortNumber, sortBy, useData } from '../../client/store';
import { lineTotal } from '../../lib/billing';
import type { Order } from '../../lib/types';
import { BillModal } from './BillModal';
import { TakeawayModal } from './FloorView';
import { Btn, cx, Elapsed, Empty, useMoney } from './ui';

export function CashierView() {
  const settings = useData(settingsOf);
  const fmt = useMoney();
  const [open, setOpen] = useState<Order | null>(null);
  const [takeaway, setTakeaway] = useState(false);
  const running = useData((s) => sortBy([...s.order.values()].filter((o) => !o.deleted && (o.status === 'open' || o.status === 'billing')), (o) => (o.status === 'billing' ? '0' : '1') + (o.bill_requested_at ?? o.opened_at)));
  const meta = useData((s) => new Map(running.map((o) => {
    const lines = itemsOf(s, o.id).filter((i) => i.status !== 'void');
    const bill = billsOf(s, o.id).find((b) => b.status === 'open');
    return [o.id, { total: bill?.total ?? lines.reduce((x, i) => x + lineTotal(i), 0), billed: !!bill, pending: lines.filter((l) => l.status === 'pending').length, count: lines.length }];
  })));
  const today = useData((s) => {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    return [...s.bill.values()].filter((b) => b.status === 'paid' && !b.deleted && b.paid_at && Date.parse(b.paid_at) >= +start);
  });
  const byMethod = (m: string) => today.reduce((x, b) => x + b.payments.filter((p) => p.method === m).reduce((y, p) => y + p.amount, 0), 0);
  const waiting = running.filter((o) => o.status === 'billing');
  const others = running.filter((o) => o.status !== 'billing');

  const card = (o: Order) => {
    const m = meta.get(o.id)!;
    return <button key={o.id} className={cx('cash-card', o.status === 'billing' && 'requested')} onClick={() => setOpen(o)}>
      <div className="cc-top"><strong>{o.type === 'dine_in' ? `Table ${o.table_label}` : `${o.type === 'takeaway' ? 'Takeaway' : 'Delivery'} ${shortNumber(o.number)}`}</strong>{o.status === 'billing' ? <span className="flag flag-bill"><BellRing size={12} /> Requested <Elapsed since={o.bill_requested_at} warnAfter={5} /></span> : <Elapsed since={o.opened_at} warnAfter={90} />}</div>
      <div className="cc-total">{fmt(m.total)}</div>
      <div className="cc-meta"><span>{m.count} items · {o.staff_name}</span>{m.billed && <span className="flag">Bill printed</span>}{m.pending > 0 && <span className="flag flag-unsent">{m.pending} not sent</span>}</div>
    </button>;
  };

  return <div className="view">
    <header className="view-head">
      <div><h1><Wallet size={24} /> Cashier desk</h1><p className="muted">Bills requested by the floor appear first. Settle to close the table.</p></div>
      <div className="head-actions">{settings.features.takeaway && <Btn onClick={() => setTakeaway(true)}><ShoppingBag size={17} /> Counter order</Btn>}</div>
    </header>
    <section className="kpis">
      <div className="kpi"><small>Collected today</small><strong>{fmt(today.reduce((x, b) => x + b.total, 0))}</strong><span>{today.length} bills</span></div>
      <div className="kpi"><small><Banknote size={14} /> Cash</small><strong>{fmt(byMethod('cash'))}</strong></div>
      <div className="kpi"><small><Smartphone size={14} /> UPI</small><strong>{fmt(byMethod('upi'))}</strong></div>
      <div className="kpi"><small><CreditCard size={14} /> Card</small><strong>{fmt(byMethod('card'))}</strong></div>
    </section>
    <h2 className="section-title">Waiting for payment <span className="count">{waiting.length}</span></h2>
    {waiting.length ? <div className="cash-grid">{waiting.map(card)}</div> : <Empty icon={<ReceiptText size={26} />} title="No bill requests right now" />}
    <h2 className="section-title">Running tables <span className="count">{others.length}</span></h2>
    {others.length ? <div className="cash-grid">{others.map(card)}</div> : <p className="muted">No other running orders.</p>}
    {open && <BillModal order={open} onClose={() => setOpen(null)} />}
    {takeaway && <TakeawayModal type="takeaway" onClose={() => setTakeaway(false)} />}
  </div>;
}
