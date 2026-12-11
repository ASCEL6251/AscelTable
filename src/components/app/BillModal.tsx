import { useMemo, useState } from 'react';
import { Banknote, Check, CreditCard, Printer, Smartphone, Wallet } from 'lucide-react';
import * as act from '../../client/actions';
import { allowed, useSession } from '../../client/session';
import { billsOf, getState, itemsOf, settingsOf, shortNumber, useData } from '../../client/store';
import { computeBill, fromMinor, paidAmount, toMinor } from '../../lib/billing';
import { printBill, renderBill, templateOf, type PrintableBill } from '../../lib/bill-templates';
import type { Bill, Order, Payment } from '../../lib/types';
import { BillPreview, TemplateSelect } from './BillDesign';
import { Btn, Confirm, cx, dateTimeOf, Field, Modal, Segmented, toast, useAction, useMoney } from './ui';

const DESIGN_KEY = 'asceltable.billDesign';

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
  const session = useSession();
  // Owner/manager always choose; other billing staff only when the owner allows it. A pick is remembered on this device.
  const canPick = session.actor?.role === 'owner' || session.actor?.role === 'manager' || settings.bill.staffPick;
  const [design, setDesign] = useState(() => (canPick && localStorage.getItem(DESIGN_KEY)) || settings.bill.template);
  const template = canPick ? templateOf(design).id : settings.bill.template;
  const pick = (id: string) => { setDesign(id); try { localStorage.setItem(DESIGN_KEY, id); } catch { /* private mode */ } };
  const printable = (b: Bill): PrintableBill => ({ ...b, guests: order.guests, order_type: order.type });

  const discount = { kind: discKind, value: discKind === 'percent' ? Number(discValue) || 0 : toMinor(discValue || 0, settings.currency) };
  const preview = useMemo(() => computeBill(items, settings, { discount }), [items, settings, discKind, discValue]);
  const stale = bill && !paid && (bill.total !== preview.total || bill.discount !== preview.discount);

  const generate = () => run(async () => {
    if (preview.discount > 0 && !discReason.trim()) throw new Error('Add a reason for the discount.');
    const id = await act.generateBill(order, { discount, discountReason: discReason.trim() });
    toast(bill ? 'Bill updated' : 'Bill generated');
    const made = getState().bill.get(id);
    if (made && settings.bill.autoPrint) await print(made);
    return id;
  });
  async function print(b: Bill) { printBill(renderBill(printable(b), settings, restaurant.name, template)); await act.markPrinted(b); }

  return <Modal wide title={paid ? `Bill ${shortNumber(bill!.number)} · Paid` : bill ? `Bill ${shortNumber(bill.number)}` : 'Generate bill'} subtitle={order.type === 'dine_in' ? `Table ${order.table_label}` : order.customer_name || order.type} onClose={onClose}>
    <div className="bill-layout">
      <div className="bill-paper">
        {canPick && <div className="bill-paper-bar"><TemplateSelect value={template} onChange={pick} /><span className="muted small">{templateOf(template).paper}</span></div>}
        <BillPreview template={template} settings={settings} name={restaurant.name} bill={bill && !stale ? printable(bill) : { ...preview, number: bill?.number ?? 'Preview', issued_at: bill?.issued_at ?? new Date().toISOString(), table_label: order.table_label, customer_name: order.customer_name, customer_phone: order.customer_phone, payments: bill?.payments ?? [], status: bill?.status ?? 'open', created_by_name: bill?.created_by_name ?? '', discount_reason: discReason, guests: order.guests, order_type: order.type }} />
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
