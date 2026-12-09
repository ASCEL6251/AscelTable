import { useMemo, useState } from 'react';
import { ReceiptText, Search } from 'lucide-react';
import { settingsOf, shortNumber, sortBy, useData } from '../../client/store';
import type { Order } from '../../lib/types';
import { BillModal } from './BillModal';
import { cx, Empty, Segmented, timeOf, useMoney } from './ui';

export function BillsView() {
  const settings = useData(settingsOf);
  const fmt = useMoney();
  const bills = useData((s) => sortBy([...s.bill.values()].filter((b) => !b.deleted), (b) => b.issued_at).reverse());
  const orders = useData((s) => s.order);
  const [status, setStatus] = useState<'all' | 'open' | 'paid' | 'void'>('all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Order | null>(null);
  const shown = useMemo(() => bills.filter((b) => (status === 'all' || b.status === status) && (!q || b.number.toLowerCase().includes(q.toLowerCase()) || b.table_label.toLowerCase().includes(q.toLowerCase()) || b.customer_name.toLowerCase().includes(q.toLowerCase()))), [bills, status, q]);
  const paid = bills.filter((b) => b.status === 'paid');
  return <div className="view">
    <header className="view-head">
      <div><h1>Bills</h1><p className="muted">Recent bills on this device’s copy (last 7 days). Full history is in reports.</p></div>
    </header>
    <div className="toolbar">
      <Segmented size="sm" value={status} onChange={setStatus} options={[['all', 'All'], ['open', 'Unpaid'], ['paid', 'Paid'], ['void', 'Void']]} />
      <label className="menu-search small"><Search size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Bill no, table, guest" /></label>
    </div>
    {!shown.length ? <Empty icon={<ReceiptText size={28} />} title="No bills" /> : <table className="data-table">
      <thead><tr><th>Bill</th><th>Table / guest</th><th>Time</th><th>By</th><th className="r">Total</th><th>Status</th></tr></thead>
      <tbody>{shown.map((b) => <tr key={b.id} onClick={() => { const o = orders.get(b.order_id); if (o) setOpen(o); }} className="clickable">
        <td className="mono">{shortNumber(b.number)}</td><td>{b.table_label || '—'}{b.customer_name ? ` · ${b.customer_name}` : ''}</td>
        <td>{timeOf(b.issued_at, settings.timezone)}</td><td>{b.created_by_name}</td><td className="r">{fmt(b.total)}</td>
        <td><span className={cx('status', 'bs-' + b.status)}>{b.status === 'open' ? 'Unpaid' : b.status === 'paid' ? 'Paid' : 'Void'}</span></td>
      </tr>)}</tbody>
      <tfoot><tr><td colSpan={4}>{paid.length} paid</td><td className="r">{fmt(paid.reduce((x, b) => x + b.total, 0))}</td><td /></tr></tfoot>
    </table>}
    {open && <BillModal order={open} onClose={() => setOpen(null)} />}
  </div>;
}
