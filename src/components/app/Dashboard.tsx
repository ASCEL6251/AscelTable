import { useEffect, useMemo, useState } from 'react';
import { BarChart3, ChefHat, Info, ReceiptText, TrendingUp, Users, UtensilsCrossed, Wallet } from 'lucide-react';
import { api } from '../../client/api';
import { useSession } from '../../client/session';
import { itemsOf, settingsOf, useData } from '../../client/store';
import { useSync } from '../../client/sync';
import { lineTotal } from '../../lib/billing';
import { Empty, Segmented, useMoney } from './ui';
import { navigate } from './Workspace';
import { ReportSkeleton } from './Skeleton';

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
    const billing = [...s.order.values()].filter((o) => !o.deleted && o.status === 'billing').length;
    const ready = [...s.order_item.values()].filter((i) => !i.deleted && i.status === 'ready').length;
    return { billing, ready, sales: paid.reduce((x, b) => x + b.total, 0), bills: paid.length, running: running.length, runningValue, guests, kitchen, avgPrep: prep.length ? prep.reduce((a, b) => a + b, 0) / prep.length : 0, avgBill: paid.length ? paid.reduce((x, b) => x + b.total, 0) / paid.length : 0 };
  });

  useEffect(() => {
    if (!owner || !session.device) return;
    setError('');
    const from = new Date(Date.now() - Number(range) * 864e5); from.setHours(0, 0, 0, 0);
    api<Report>(`/restaurants/${session.device.restaurant_id}/report?from=${from.toISOString()}&to=${new Date().toISOString()}`, { auth: 'clerk' })
      .then(setReport).catch((e) => setError(e.message));
  }, [range, owner, session.device?.restaurant_id, sync.lastSync && Math.floor(sync.lastSync / 60000)]);

  const max = useMemo(() => Math.max(1, ...(report?.days ?? []).map((d) => d.total)), [report]);

  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const first = (session.owner?.name || session.actor?.name || '').split(' ')[0];
  const series = (report?.days ?? []).map((d) => d.total);
  const billSeries = (report?.days ?? []).map((d) => d.bills);
  const alert = today.billing ? { text: <><b>{today.billing} table{today.billing > 1 ? 's' : ''} asked for the bill.</b> Settle {today.billing > 1 ? 'them' : 'it'} at the cashier desk.</>, go: 'cashier' as const, label: 'Open cashier' }
    : today.ready ? { text: <><b>{today.ready} dish{today.ready > 1 ? 'es are' : ' is'} ready to serve.</b> Waiters can pick {today.ready > 1 ? 'them' : 'it'} up now.</>, go: 'floor' as const, label: 'View tables' }
    : today.kitchen ? { text: <><b>{today.kitchen} item{today.kitchen > 1 ? 's' : ''} cooking.</b> The kitchen is working through the queue.</>, go: 'kitchen' as const, label: 'Open kitchen' } : null;

  return <div className="view">
    <header className="page-head">
      <div>
        <p className="eyebrow-sm" style={{ marginTop: 0 }}>{owner ? 'Owner dashboard' : 'Today'} · {new Date().toLocaleDateString(settings.locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: settings.timezone })}</p>
        <h1>{greet}{first ? `, ${first}` : ''}</h1>
        <p>Sales, tables and the kitchen, all in one place.</p>
      </div>
      <div className="head-actions">
        <button className="btn btn-soft" onClick={() => navigate('bills')}><ReceiptText size={16} /> Bills</button>
        <button className="btn btn-primary" onClick={() => navigate('floor')}><UtensilsCrossed size={16} /> Take an order</button>
      </div>
    </header>
    {alert && <div className="alert"><Info size={16} /><span>{alert.text}</span><span className="spacer" /><button className="btn btn-primary btn-sm" onClick={() => navigate(alert.go)}>{alert.label}</button></div>}
    <section className="stat-grid">
      <div className="stat hl"><small><TrendingUp size={14} /> Sales today</small><strong>{fmt(today.sales)}</strong><span>{today.bills} bills · avg {fmt(Math.round(today.avgBill))}</span>{series.length > 1 && <Spark values={series} />}</div>
      <div className="stat"><small><UtensilsCrossed size={14} /> Open tables</small><strong>{today.running}</strong><span>{fmt(today.runningValue)} running</span></div>
      <div className="stat"><small><Users size={14} /> Guests</small><strong>{today.guests}</strong><span>seated today</span></div>
      <div className="stat"><small><ChefHat size={14} /> Kitchen</small><strong>{today.kitchen}</strong><span>{today.avgPrep ? `avg ${Math.max(1, Math.round(today.avgPrep))} min to ready` : 'items cooking'}</span></div>
    </section>
    {owner && <>
      <div className="toolbar"><h2 className="section-title">Sales report</h2><Segmented size="sm" value={range} onChange={setRange} options={[['7', '7 days'], ['30', '30 days'], ['90', '90 days']]} /></div>
      {error ? <p className="notice">{sync.network === 'offline' ? 'Reports need a connection. Today’s numbers above come from this device.' : error}</p> : !report ? <ReportSkeleton /> : !report.bills ? <Empty icon={<BarChart3 size={28} />} title="No paid bills in this period yet" /> : <>
        <section className="stat-grid">
          <div className="stat"><small><Wallet size={14} /> Gross sales</small><strong>{fmt(report.gross)}</strong><span>{report.bills} bills</span>{series.length > 1 && <Spark values={series} />}</div>
          <div className="stat"><small><ReceiptText size={14} /> Bills</small><strong>{report.bills}</strong><span>avg {fmt(Math.round(report.gross / Math.max(1, report.bills)))}</span>{billSeries.length > 1 && <Spark values={billSeries} />}</div>
          <div className="stat"><small>Tax collected</small><strong>{fmt(report.tax)}</strong><span>included in gross</span></div>
          <div className="stat"><small>Discounts</small><strong>{fmt(report.discount)}</strong><span>{report.voids} voided bill{report.voids === 1 ? '' : 's'}</span></div>
        </section>
        <div className="report-grid">
          <section className="card">
            <div className="card-head"><div><h3>Daily sales</h3><p>Paid bills per day</p></div></div>
            <div className="bars" role="img" aria-label="Daily sales chart">
              {report.days.map((d) => <div key={d.day} className="bar" title={`${d.day}: ${fmt(d.total)} · ${d.bills} bills`}><i style={{ height: `${Math.max(2, d.total / max * 100)}%` }} /><small>{d.day.slice(8)}</small></div>)}
            </div>
          </section>
          <section className="card">
            <div className="card-head"><div><h3>Payment methods</h3><p>Share of gross sales</p></div></div>
            <ul className="split-list">{report.payments.map((p) => <li key={p.method}><span>{p.method.toUpperCase()}</span><b>{fmt(p.amount)}</b><i style={{ width: `${p.amount / Math.max(1, report.gross) * 100}%` }} /></li>)}</ul>
          </section>
          <section className="card wide">
            <div className="card-head"><div><h3>Top dishes</h3><p>By sales in this period</p></div></div>
            <table className="data-table compact"><thead><tr><th>Dish</th><th className="r">Qty</th><th className="r">Sales</th></tr></thead>
              <tbody>{report.top_items.map((t) => <tr key={t.name}><td>{t.name}</td><td className="r">{t.qty}</td><td className="r">{fmt(t.amount)}</td></tr>)}</tbody></table>
          </section>
        </div>
      </>}
    </>}
  </div>;
}

function Spark({ values }: { values: number[] }) {
  const max = Math.max(1, ...values), w = 64, h = 24;
  const pts = values.map((v, i) => `${(i / Math.max(1, values.length - 1)) * w},${h - 2 - (v / max) * (h - 4)}`).join(' ');
  return <svg className="spark" viewBox={`0 0 ${w} ${h}`} aria-hidden="true"><polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" /></svg>;
}
