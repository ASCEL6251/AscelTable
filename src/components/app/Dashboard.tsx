import { useEffect, useMemo, useState } from 'react';
import { BarChart3, Clock, ReceiptText, TrendingUp, Users, UtensilsCrossed } from 'lucide-react';
import { api } from '../../client/api';
import { useSession } from '../../client/session';
import { itemsOf, settingsOf, useData } from '../../client/store';
import { useSync } from '../../client/sync';
import { lineTotal } from '../../lib/billing';
import { Empty, Segmented, useMoney } from './ui';

interface Report { bills: number; gross: number; tax: number; discount: number; guests: number; voids: number; days: { day: string; bills: number; total: number }[]; payments: { method: string; amount: number }[]; top_items: { name: string; qty: number; amount: number }[] }

export default function Dashboard() {
  const session = useSession();
  const settings = useData(settingsOf);
  const sync = useSync();
  const fmt = useMoney();
  const owner = session.actor?.kind === 'owner';
  const [range, setRange] = useState<'7' | '30' | '90'>('7');
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');

  const today = useData((s) => {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const paid = [...s.bill.values()].filter((b) => b.status === 'paid' && !b.deleted && b.paid_at && Date.parse(b.paid_at) >= +start);
    const running = [...s.order.values()].filter((o) => !o.deleted && (o.status === 'open' || o.status === 'billing'));
    const runningValue = running.reduce((x, o) => x + itemsOf(s, o.id).filter((i) => i.status !== 'void').reduce((y, i) => y + lineTotal(i), 0), 0);
    const guests = [...s.order.values()].filter((o) => !o.deleted && Date.parse(o.opened_at) >= +start && o.status !== 'void').reduce((x, o) => x + (o.guests || 0), 0);
    const kitchen = [...s.order_item.values()].filter((i) => !i.deleted && (i.status === 'sent' || i.status === 'preparing')).length;
    const prep = [...s.order_item.values()].filter((i) => i.ready_at && i.sent_at && Date.parse(i.ready_at) >= +start).map((i) => (Date.parse(i.ready_at!) - Date.parse(i.sent_at!)) / 60000);
    return { sales: paid.reduce((x, b) => x + b.total, 0), bills: paid.length, running: running.length, runningValue, guests, kitchen, avgPrep: prep.length ? prep.reduce((a, b) => a + b, 0) / prep.length : 0, avgBill: paid.length ? paid.reduce((x, b) => x + b.total, 0) / paid.length : 0 };
  });

  useEffect(() => {
    if (!owner || !session.device) return;
    setError('');
    const from = new Date(Date.now() - Number(range) * 864e5); from.setHours(0, 0, 0, 0);
    api<Report>(`/restaurants/${session.device.restaurant_id}/report?from=${from.toISOString()}&to=${new Date().toISOString()}`, { auth: 'clerk' })
      .then(setReport).catch((e) => setError(e.message));
  }, [range, owner, session.device?.restaurant_id, sync.lastSync && Math.floor(sync.lastSync / 60000)]);

  const max = useMemo(() => Math.max(1, ...(report?.days ?? []).map((d) => d.total)), [report]);

  return <div className="view">
    <header className="view-head"><div><h1>{owner ? 'Dashboard' : 'Today'}</h1><p className="muted">{new Date().toLocaleDateString(settings.locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: settings.timezone })}</p></div></header>
    <section className="kpis">
      <div className="kpi accent"><small><TrendingUp size={14} /> Sales today</small><strong>{fmt(today.sales)}</strong><span>{today.bills} bills · avg {fmt(Math.round(today.avgBill))}</span></div>
      <div className="kpi"><small><UtensilsCrossed size={14} /> Running</small><strong>{today.running}</strong><span>{fmt(today.runningValue)} on open tables</span></div>
      <div className="kpi"><small><Users size={14} /> Guests</small><strong>{today.guests}</strong><span>seated today</span></div>
      <div className="kpi"><small><Clock size={14} /> Kitchen</small><strong>{today.kitchen}</strong><span>{today.avgPrep ? `avg ${today.avgPrep.toFixed(0)} min to ready` : 'items cooking'}</span></div>
    </section>
    {owner && <>
      <div className="toolbar"><h2 className="section-title">Sales report</h2><Segmented size="sm" value={range} onChange={setRange} options={[['7', '7 days'], ['30', '30 days'], ['90', '90 days']]} /></div>
      {error ? <p className="notice">{sync.network === 'offline' ? 'Reports need a connection. Today’s numbers above come from this device.' : error}</p> : !report ? <div className="loading-view">Loading report…</div> : !report.bills ? <Empty icon={<BarChart3 size={28} />} title="No paid bills in this period yet" /> : <>
        <section className="kpis">
          <div className="kpi"><small>Gross sales</small><strong>{fmt(report.gross)}</strong><span>{report.bills} bills</span></div>
          <div className="kpi"><small>Tax collected</small><strong>{fmt(report.tax)}</strong></div>
          <div className="kpi"><small>Discounts</small><strong>{fmt(report.discount)}</strong></div>
          <div className="kpi"><small>Voided bills</small><strong>{report.voids}</strong></div>
        </section>
        <div className="report-grid">
          <section className="card">
            <h3>Daily sales</h3>
            <div className="bars" role="img" aria-label="Daily sales chart">
              {report.days.map((d) => <div key={d.day} className="bar" title={`${d.day}: ${fmt(d.total)} · ${d.bills} bills`}><i style={{ height: `${Math.max(2, d.total / max * 100)}%` }} /><small>{d.day.slice(8)}</small></div>)}
            </div>
          </section>
          <section className="card">
            <h3>Payment methods</h3>
            <ul className="split-list">{report.payments.map((p) => <li key={p.method}><span>{p.method.toUpperCase()}</span><b>{fmt(p.amount)}</b><i style={{ width: `${p.amount / Math.max(1, report.gross) * 100}%` }} /></li>)}</ul>
          </section>
          <section className="card wide">
            <h3><ReceiptText size={16} /> Top dishes</h3>
            <table className="data-table compact"><thead><tr><th>Dish</th><th className="r">Qty</th><th className="r">Sales</th></tr></thead>
              <tbody>{report.top_items.map((t) => <tr key={t.name}><td>{t.name}</td><td className="r">{t.qty}</td><td className="r">{fmt(t.amount)}</td></tr>)}</tbody></table>
          </section>
        </div>
      </>}
    </>}
  </div>;
}
