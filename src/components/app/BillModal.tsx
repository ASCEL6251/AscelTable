import { useMemo, useState } from 'react';
import { Banknote, Check, CreditCard, Printer, Smartphone, Wallet } from 'lucide-react';
import * as act from '../../client/actions';
import { allowed } from '../../client/session';
import { billsOf, itemsOf, settingsOf, shortNumber, useData } from '../../client/store';
import { computeBill, fromMinor, paidAmount, toMinor } from '../../lib/billing';
import type { Bill, Order, Payment, Settings } from '../../lib/types';
import { Btn, Confirm, cx, dateTimeOf, Field, Modal, Segmented, toast, useAction, useMoney } from './ui';

const methodIcon = { cash: <Banknote size={16} />, card: <CreditCard size={16} />, upi: <Smartphone size={16} />, other: <Wallet size={16} /> };
const methodLabel = { cash: 'Cash', card: 'Card', upi: 'UPI', other: 'Other' };

export function BillModal({ order, onClose, onSettled }: { order: Order; onClose: () => void; onSettled?: () => void }) {
  const settings = useData(settingsOf);
  const items = useData((s) => itemsOf(s, order.id));
  const bills = useData((s) => billsOf(s, order.id));
  const restaurant = useData((s) => s.restaurant)!;
  const fmt = useMoney();
  const bill = bills.find((b) => b.status === 'open') ?? bills.find((b) => b.status === 'paid');
  const [discKind, setDiscKind] = useState<'amount' | 'percent'>(bill && bill.discount ? 'amount' : 'percent');
  const [discValue, setDiscValue] = useState(bill?.discount ? String(fromMinor(bill.discount, settings.currency)) : '');
  const [discReason, setDiscReason] = useState(bill?.discount_reason ?? '');
  const [voiding, setVoiding] = useState(false);
  const [busy, run] = useAction();
  const canDiscount = allowed(settings, 'applyDiscount');
  const canGenerate = allowed(settings, 'generateBill');
  const canSettle = allowed(settings, 'settleBill');
  const paid = bill?.status === 'paid';

  const discount = { kind: discKind, value: discKind === 'percent' ? Number(discValue) || 0 : toMinor(discValue || 0, settings.currency) };
  const preview = useMemo(() => computeBill(items, settings, { discount }), [items, settings, discKind, discValue]);
  const stale = bill && !paid && (bill.total !== preview.total || bill.discount !== preview.discount);

  const generate = () => run(async () => {
    if (preview.discount > 0 && !discReason.trim()) throw new Error('Add a reason for the discount.');
    const id = await act.generateBill(order, { discount, discountReason: discReason.trim() });
    toast(bill ? 'Bill updated' : 'Bill generated');
    return id;
  });
  const print = async (b: Bill) => { printReceipt(b, settings, restaurant.name); await act.markPrinted(b); };

  return <Modal wide title={paid ? `Bill ${shortNumber(bill!.number)} · Paid` : bill ? `Bill ${shortNumber(bill.number)}` : 'Generate bill'} subtitle={order.type === 'dine_in' ? `Table ${order.table_label}` : order.customer_name || order.type} onClose={onClose}>
    <div className="bill-layout">
      <div className="bill-paper">
        <Receipt bill={bill && !stale ? bill : { ...preview, number: bill?.number ?? 'Preview', issued_at: bill?.issued_at ?? new Date().toISOString(), table_label: order.table_label, customer_name: order.customer_name, payments: bill?.payments ?? [], status: bill?.status ?? 'open', created_by_name: bill?.created_by_name ?? '', discount_reason: discReason } as never} settings={settings} name={restaurant.name} compact />
      </div>
      <div className="bill-side">
        {!paid && <>
          {canDiscount && <fieldset className="box">
            <legend>Discount</legend>
            <div className="row">
              <Segmented size="sm" value={discKind} onChange={(v) => { setDiscKind(v); setDiscValue(''); }} options={[['percent', '%'], ['amount', settings.currency]]} />
              <input className="num" inputMode="decimal" value={discValue} onChange={(e) => setDiscValue(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="0" aria-label="Discount value" />
            </div>
            {discKind === 'percent' && <div className="chips">{[5, 10, 15, 20].map((p) => <button key={p} className={cx('chip', discValue === String(p) && 'on')} onClick={() => setDiscValue(String(p))}>{p}%</button>)}</div>}
            {preview.discount > 0 && <Field label="Reason"><input value={discReason} maxLength={120} onChange={(e) => setDiscReason(e.target.value)} placeholder="e.g. regular guest" /></Field>}
          </fieldset>}
          {canGenerate && (!bill || stale) && <Btn variant="primary" size="lg" busy={busy} onClick={generate}><Check size={18} /> {bill ? 'Update bill' : 'Generate bill'} · {fmt(preview.total)}</Btn>}
          {bill && !stale && <Btn size="lg" onClick={() => void print(bill)}><Printer size={18} /> Print bill{bill.printed ? ` (${bill.printed})` : ''}</Btn>}
          {bill && !stale && (canSettle ? <Settle bill={bill} methods={settings.paymentMethods} onDone={() => { onClose(); onSettled?.(); }} />
            : <p className="notice">Show or print the bill for the guest. {settings.features.cashierDesk ? 'The cashier records the payment.' : 'The owner or a cashier records the payment.'}</p>)}
          {!canGenerate && !bill && <p className="notice">The owner has not allowed your role to generate bills.</p>}
        </>}
        {paid && <>
          <div className="paid-box"><Check size={20} /><div><strong>Paid {fmt(bill!.total)}</strong><small>{bill!.payments.map((p) => `${methodLabel[p.method]} ${fmt(p.amount)}`).join(' · ')} · {dateTimeOf(bill!.paid_at, settings.timezone)}</small></div></div>
          {(allowed(settings, 'reprintBill') || allowed(settings, 'generateBill')) && <Btn size="lg" onClick={() => void print(bill!)}><Printer size={18} /> Reprint</Btn>}
        </>}
        {bill && allowed(settings, 'voidBill') && <button className="link danger small" onClick={() => setVoiding(true)}>Void this bill</button>}
      </div>
    </div>
    {voiding && bill && <Confirm danger title={`Void bill ${shortNumber(bill.number)}?`} confirm="Void bill" reason="Reason" body={<p>{paid ? 'The payment is reversed in reports and the table reopens.' : 'The table reopens so the order can be billed again.'}</p>} onClose={() => setVoiding(false)} onConfirm={async (r) => { await act.voidBill(bill, r); onClose(); }} />}
  </Modal>;
}

function Settle({ bill, methods, onDone }: { bill: Bill; methods: Payment['method'][]; onDone: () => void }) {
  const settings = useData(settingsOf);
  const fmt = useMoney();
  const [split, setSplit] = useState(false);
  const [method, setMethod] = useState<Payment['method']>(methods[0] ?? 'cash');
  const [tendered, setTendered] = useState('');
  const [parts, setParts] = useState<Record<string, string>>({});
  const [busy, run] = useAction();
  const tenderedMinor = toMinor(tendered || 0, settings.currency);
  const splitPayments = methods.map((m) => ({ method: m, amount: toMinor(parts[m] || 0, settings.currency) })).filter((p) => p.amount > 0);
  const splitSum = paidAmount(splitPayments);
  const ok = split ? splitSum === bill.total : method !== 'cash' || !tendered || tenderedMinor >= bill.total;
  const settle = () => run(async () => {
    await act.settleBill(bill, split ? splitPayments : [{ method, amount: bill.total }]);
    onDone();
  }, `Settled ${fmt(bill.total)}`);
  return <fieldset className="box settle">
    <legend>Payment</legend>
    {!split ? <>
      <div className="pay-methods">{methods.map((m) => <button key={m} className={cx('pay', method === m && 'on')} onClick={() => setMethod(m)}>{methodIcon[m]} {methodLabel[m]}</button>)}</div>
      {method === 'cash' && <Field label="Cash received" hint={tenderedMinor > bill.total ? `Return ${fmt(tenderedMinor - bill.total)}` : 'Optional — shows change to return'}>
        <input className="num big" inputMode="decimal" value={tendered} onChange={(e) => setTendered(e.target.value.replace(/[^0-9.]/g, ''))} placeholder={String(fromMinor(bill.total, settings.currency))} />
      </Field>}
    </> : <div className="split">
      {methods.map((m) => <label key={m} className="split-row">{methodIcon[m]}<span>{methodLabel[m]}</span><input className="num" inputMode="decimal" value={parts[m] ?? ''} onChange={(e) => setParts({ ...parts, [m]: e.target.value.replace(/[^0-9.]/g, '') })} /></label>)}
      <p className={cx('split-sum', splitSum !== bill.total && 'bad')}>{fmt(splitSum)} of {fmt(bill.total)}{splitSum !== bill.total && ` · ${splitSum < bill.total ? fmt(bill.total - splitSum) + ' left' : fmt(splitSum - bill.total) + ' over'}`}</p>
    </div>}
    <button className="link small" onClick={() => setSplit((s) => !s)}>{split ? 'Single payment' : 'Split between methods'}</button>
    <Btn variant="primary" size="lg" busy={busy} disabled={!ok} onClick={settle}><Check size={18} /> Settle {fmt(bill.total)}</Btn>
  </fieldset>;
}

type ReceiptBill = Pick<Bill, 'number' | 'issued_at' | 'table_label' | 'customer_name' | 'lines' | 'taxes' | 'subtotal' | 'discount' | 'discount_reason' | 'service_charge' | 'tax' | 'round_off' | 'total' | 'payments' | 'status' | 'created_by_name'>;

export function Receipt({ bill, settings, name, compact }: { bill: ReceiptBill; settings: Settings; name: string; compact?: boolean }) {
  const fmt = useMoney();
  return <div className={cx('receipt', compact && 'compact')}>
    <header>
      <strong className="r-name">{settings.legalName || name}</strong>
      {settings.billHeader && <span>{settings.billHeader}</span>}
      {settings.address && <span>{settings.address}</span>}
      {settings.phone && <span>Ph: {settings.phone}</span>}
      {settings.taxId && <span>{settings.taxIdLabel}: {settings.taxId}</span>}
    </header>
    <div className="r-meta">
      <span>Bill: {shortNumber(bill.number)}</span><span>{dateTimeOf(bill.issued_at, settings.timezone)}</span>
      {bill.table_label && <span>Table: {bill.table_label}</span>}{bill.customer_name && <span>{bill.customer_name}</span>}
      {bill.created_by_name && <span>By: {bill.created_by_name}</span>}
    </div>
    <table className="r-lines"><thead><tr><th>Item</th><th>Qty</th><th>Amt</th></tr></thead><tbody>
      {bill.lines.map((l, i) => <tr key={i}><td>{l.name}{l.options && <small>{l.options}</small>}</td><td>{l.qty}</td><td>{fmt(l.amount)}</td></tr>)}
    </tbody></table>
    <dl className="r-sum">
      <div><dt>Subtotal</dt><dd>{fmt(bill.subtotal)}</dd></div>
      {bill.discount > 0 && <div><dt>Discount{bill.discount_reason ? ` (${bill.discount_reason})` : ''}</dt><dd>−{fmt(bill.discount)}</dd></div>}
      {bill.service_charge > 0 && <div><dt>Service charge</dt><dd>{fmt(bill.service_charge)}</dd></div>}
      {bill.taxes.map((t, i) => <div key={i}><dt>{t.name}{settings.tax.mode === 'inclusive' ? ' (incl.)' : ''}</dt><dd>{fmt(t.amount)}</dd></div>)}
      {bill.round_off !== 0 && <div><dt>Round off</dt><dd>{fmt(bill.round_off)}</dd></div>}
      <div className="r-total"><dt>Total</dt><dd>{fmt(bill.total)}</dd></div>
      {bill.payments.map((p, i) => <div key={'p' + i}><dt>Paid · {methodLabel[p.method]}</dt><dd>{fmt(p.amount)}</dd></div>)}
    </dl>
    {bill.status === 'void' && <p className="r-void">VOID</p>}
    {settings.billFooter && <footer>{settings.billFooter}</footer>}
  </div>;
}

/** Prints an 80mm receipt through the browser's print dialog (works with thermal printers set as default). */
export function printReceipt(bill: Bill, settings: Settings, name: string) {
  const fmtMoney = (n: number) => new Intl.NumberFormat(settings.locale, { style: 'currency', currency: settings.currency }).format(fromMinor(n, settings.currency));
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
  const rows = bill.lines.map((l) => `<tr><td>${esc(l.name)}${l.options ? `<br><small>${esc(l.options)}</small>` : ''}</td><td class=c>${l.qty}</td><td class=r>${fmtMoney(l.amount)}</td></tr>`).join('');
  const sum = (label: string, v: string, cls = '') => `<tr class="${cls}"><td colspan=2>${esc(label)}</td><td class=r>${v}</td></tr>`;
  const html = `<!doctype html><html><head><meta charset=utf-8><title>Bill ${esc(bill.number)}</title><style>
    @page{size:80mm auto;margin:3mm}body{font:12px/1.35 ui-monospace,Menlo,Consolas,monospace;width:74mm;margin:0;color:#000}
    h1{font-size:15px;margin:0 0 2px;text-align:center}.hd{text-align:center;margin-bottom:6px}.hd div{font-size:11px}
    table{width:100%;border-collapse:collapse}td,th{padding:2px 0;vertical-align:top}th{text-align:left;border-bottom:1px dashed #000}
    .c{text-align:center;width:9mm}.r{text-align:right;white-space:nowrap}.sep td{border-top:1px dashed #000}.tot td{font-weight:bold;font-size:14px;border-top:1px dashed #000;padding-top:4px}
    small{font-size:10px}.meta{display:flex;flex-wrap:wrap;justify-content:space-between;gap:2px 8px;margin:6px 0;font-size:11px}.ft{text-align:center;margin-top:8px}
  </style></head><body>
  <div class=hd><h1>${esc(settings.legalName || name)}</h1>${settings.billHeader ? `<div>${esc(settings.billHeader)}</div>` : ''}${settings.address ? `<div>${esc(settings.address)}</div>` : ''}${settings.phone ? `<div>Ph: ${esc(settings.phone)}</div>` : ''}${settings.taxId ? `<div>${esc(settings.taxIdLabel)}: ${esc(settings.taxId)}</div>` : ''}</div>
  <div class=meta><span>Bill ${esc(shortNumber(bill.number))}</span><span>${esc(dateTimeOf(bill.issued_at, settings.timezone))}</span>${bill.table_label ? `<span>Table ${esc(bill.table_label)}</span>` : ''}${bill.customer_name ? `<span>${esc(bill.customer_name)}</span>` : ''}</div>
  <table><thead><tr><th>Item</th><th class=c>Qty</th><th class=r>Amount</th></tr></thead><tbody>${rows}
  ${sum('Subtotal', fmtMoney(bill.subtotal), 'sep')}
  ${bill.discount ? sum('Discount', '-' + fmtMoney(bill.discount)) : ''}${bill.service_charge ? sum('Service charge', fmtMoney(bill.service_charge)) : ''}
  ${bill.taxes.map((t) => sum(t.name + (settings.tax.mode === 'inclusive' ? ' (incl.)' : ''), fmtMoney(t.amount))).join('')}
  ${bill.round_off ? sum('Round off', fmtMoney(bill.round_off)) : ''}${sum('TOTAL', fmtMoney(bill.total), 'tot')}
  ${bill.payments.map((p) => sum('Paid ' + methodLabel[p.method], fmtMoney(p.amount))).join('')}
  </tbody></table>${bill.status === 'void' ? '<h1>*** VOID ***</h1>' : ''}<div class=ft>${esc(settings.billFooter || '')}</div></body></html>`;
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
  document.body.appendChild(frame);
  const doc = frame.contentDocument!;
  doc.open(); doc.write(html); doc.close();
  setTimeout(() => { frame.contentWindow?.focus(); frame.contentWindow?.print(); setTimeout(() => frame.remove(), 1500); }, 150);
}
