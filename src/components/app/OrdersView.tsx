import { useState } from 'react';
import { ShoppingBag, Truck, UtensilsCrossed } from 'lucide-react';
import { itemsOf, settingsOf, shortNumber, sortBy, useData } from '../../client/store';
import { lineTotal } from '../../lib/billing';
import { TakeawayModal } from './FloorView';
import { openOrder } from './Workspace';
import { Btn, cx, Elapsed, Empty, Segmented, useMoney } from './ui';

export function OrdersView() {
  const settings = useData(settingsOf);
  const fmt = useMoney();
  const [filter, setFilter] = useState<'running' | 'done'>('running');
  const [newType, setNewType] = useState<'takeaway' | 'delivery' | null>(null);
  const orders = useData((s) => sortBy([...s.order.values()].filter((o) => !o.deleted && (filter === 'running' ? o.status === 'open' || o.status === 'billing' : o.status === 'closed' || o.status === 'void')), (o) => o.opened_at).reverse());
  const info = useData((s) => new Map(orders.map((o) => { const l = itemsOf(s, o.id).filter((i) => i.status !== 'void'); return [o.id, { total: l.reduce((x, i) => x + lineTotal(i), 0), count: l.reduce((x, i) => x + i.qty, 0), ready: l.filter((i) => i.status === 'ready').length, pending: l.filter((i) => i.status === 'pending').length }]; })));
  return <div className="view">
    <header className="view-head">
      <div><h1>Orders</h1><p className="muted">Dine-in, takeaway and delivery in one list.</p></div>
      <div className="head-actions">
        {settings.features.takeaway && <Btn onClick={() => setNewType('takeaway')}><ShoppingBag size={17} /> Takeaway</Btn>}
        {settings.features.delivery && <Btn onClick={() => setNewType('delivery')}><Truck size={17} /> Delivery</Btn>}
      </div>
    </header>
    <div className="toolbar"><Segmented size="sm" value={filter} onChange={setFilter} options={[['running', 'Running'], ['done', 'Completed']]} /></div>
    {!orders.length ? <Empty icon={<UtensilsCrossed size={28} />} title={filter === 'running' ? 'No running orders' : 'Nothing completed yet'} /> :
      <ul className="order-list">{orders.map((o) => {
        const i = info.get(o.id)!;
        return <li key={o.id}><button onClick={() => openOrder(o.id)} className={cx('order-row', o.status)}>
          <span className={cx('type-icon', o.type)}>{o.type === 'dine_in' ? <UtensilsCrossed size={16} /> : o.type === 'takeaway' ? <ShoppingBag size={16} /> : <Truck size={16} />}</span>
          <span className="or-main"><strong>{o.type === 'dine_in' ? `Table ${o.table_label}` : `${o.type === 'takeaway' ? 'Takeaway' : 'Delivery'} ${shortNumber(o.number)}`}</strong>
            <small>{i.count} items · {o.staff_name}{o.customer_name ? ` · ${o.customer_name}` : ''}</small></span>
          <span className="or-flags">{o.status === 'billing' && <span className="flag flag-bill">Bill</span>}{i.ready > 0 && <span className="flag flag-ready">{i.ready} ready</span>}{i.pending > 0 && <span className="flag flag-unsent">{i.pending} not sent</span>}{o.status === 'void' && <span className="flag">Cancelled</span>}</span>
          <span className="or-total">{fmt(i.total)}<Elapsed since={o.opened_at} warnAfter={90} /></span>
        </button></li>;
      })}</ul>}
    {newType && <TakeawayModal type={newType} onClose={() => setNewType(null)} />}
  </div>;
}
