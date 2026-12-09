import { useMemo, useState } from 'react';
import { ArrowLeft, ArrowRightLeft, BellRing, Check, ChefHat, MessageSquare, Minus, MoreHorizontal, Plus, ReceiptText, Search, Send, Trash2, Users, X } from 'lucide-react';
import * as act from '../../client/actions';
import { allowed } from '../../client/session';
import { billsOf, itemsOf, live, settingsOf, shortNumber, sortBy, useData } from '../../client/store';
import { lineTotal } from '../../lib/billing';
import { isTableKind, type Item, type ItemOption, type OrderItem } from '../../lib/types';
import { BillModal } from './BillModal';
import { Btn, Confirm, cx, Elapsed, Empty, Field, Modal, Segmented, toast, useAction, useMoney } from './ui';

const statusLabel: Record<OrderItem['status'], string> = { pending: 'Not sent', sent: 'Sent', preparing: 'Cooking', ready: 'Ready', served: 'Served', void: 'Void' };

export function OrderPanel({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const order = useData((s) => s.order.get(orderId));
  const lines = useData((s) => itemsOf(s, orderId));
  const bills = useData((s) => billsOf(s, orderId));
  const settings = useData(settingsOf);
  const fmt = useMoney();
  const [tab, setTab] = useState<'menu' | 'ticket'>('menu');
  const [billOpen, setBillOpen] = useState(false);
  const [more, setMore] = useState(false);
  const [moving, setMoving] = useState(false);
  const [cancel, setCancel] = useState(false);
  const [voiding, setVoiding] = useState<OrderItem | null>(null);
  const [noting, setNoting] = useState<OrderItem | null>(null);
  const [busy, run] = useAction();

  if (!order) return <div className="panel"><div className="panel-inner"><Empty title="Order not found"><Btn onClick={onClose}>Close</Btn></Empty></div></div>;
  const closed = order.status === 'closed' || order.status === 'void';
  const liveLines = lines.filter((l) => l.status !== 'void');
  const pending = lines.filter((l) => l.status === 'pending');
  const ready = lines.filter((l) => l.status === 'ready');
  const total = liveLines.reduce((x, l) => x + lineTotal(l), 0);
  const openBill = bills.find((b) => b.status === 'open');
  const paidBill = bills.find((b) => b.status === 'paid');
  const canTake = allowed(settings, 'takeOrders') && !closed;
  const canBill = allowed(settings, 'generateBill') || allowed(settings, 'settleBill');
  const title = order.type === 'dine_in' ? `Table ${order.table_label}` : `${order.type === 'takeaway' ? 'Takeaway' : 'Delivery'} ${shortNumber(order.number)}`;

  const send = () => run(async () => { const n = await act.sendKot(order); if (n) toast(`KOT ${shortNumber(n)} sent to kitchen`); });

  return <div className="panel" role="dialog" aria-label={title}>
    <div className="panel-inner">
      <header className="panel-head">
        <button className="icon-btn" onClick={onClose} aria-label="Back"><ArrowLeft size={20} /></button>
        <div className="panel-title">
          <h2>{title}</h2>
          <p className="muted">
            {order.type === 'dine_in' && <><Users size={13} /> {order.guests || '–'} · </>}
            {order.customer_name && <>{order.customer_name} · </>}
            {order.staff_name} · <Elapsed since={order.opened_at} warnAfter={90} />
            {order.status === 'billing' && <span className="flag flag-bill">Bill requested</span>}
            {closed && <span className="flag">{order.status === 'void' ? 'Cancelled' : 'Closed'}</span>}
          </p>
        </div>
        <div className="head-actions">
          {!closed && <div className="menu-wrap">
            <button className="icon-btn" onClick={() => setMore((m) => !m)} aria-label="More actions"><MoreHorizontal size={20} /></button>
            {more && <div className="popover" onClick={() => setMore(false)}>
              {order.type === 'dine_in' && allowed(settings, 'moveTable') && <button onClick={() => setMoving(true)}><ArrowRightLeft size={16} /> Move table</button>}
              {order.type === 'dine_in' && canTake && <button onClick={() => { const g = prompt('Number of guests', String(order.guests)); if (g && /^\d+$/.test(g)) void act.setGuests(order, Number(g)); }}><Users size={16} /> Guests</button>}
              {canTake && <button onClick={() => { const n = prompt('Order note (for kitchen and bill)', order.note); if (n !== null) void act.setOrderNote(order, n); }}><MessageSquare size={16} /> Order note</button>}
              {allowed(settings, 'voidBill') && <button className="danger" onClick={() => setCancel(true)}><X size={16} /> Cancel order</button>}
            </div>}
          </div>}
        </div>
      </header>
      <div className="panel-tabs"><Segmented value={tab} onChange={setTab} options={[['menu', 'Menu'], ['ticket', <>Ticket {liveLines.length ? `(${liveLines.reduce((x, l) => x + l.qty, 0)})` : ''}</>]]} /></div>
      <div className={cx('order-body', 'show-' + tab)}>
        {canTake ? <MenuBrowser onAdd={(item, options, qty, note) => run(() => act.addItem(order, item, options, qty, note))} /> : <div className="menu-pane locked"><Empty icon={<ReceiptText size={28} />} title={closed ? 'This order is closed' : 'Viewing only'}><p>{closed ? 'Settled orders cannot be changed.' : 'Your role cannot add items.'}</p></Empty></div>}
        <section className="ticket">
          {order.note && <div className="order-note"><MessageSquare size={14} /> {order.note}</div>}
          {!lines.length && <Empty icon={<ChefHat size={26} />} title="No items yet"><p>Tap dishes on the menu to add them.</p></Empty>}
          <ul className="lines">
            {lines.map((l) => <li key={l.id} className={cx('line', 'st-' + l.status)}>
              <div className="line-main">
                <div className="line-name"><strong>{l.name}</strong>{!!l.options.length && <small>{l.options.map((o) => o.name).join(', ')}</small>}{l.note && <small className="note">“{l.note}”</small>}{l.void_reason && <small className="note">Void: {l.void_reason}</small>}</div>
                <span className="line-amt">{fmt(lineTotal(l))}</span>
              </div>
              <div className="line-ctl">
                {l.status === 'pending' && canTake ? <div className="stepper">
                  <button aria-label="Less" onClick={() => void act.setQty(l, l.qty - 1)}>{l.qty === 1 ? <Trash2 size={15} /> : <Minus size={15} />}</button>
                  <output>{l.qty}</output>
                  <button aria-label="More" onClick={() => void act.setQty(l, l.qty + 1)}><Plus size={15} /></button>
                </div> : <span className="qty">×{l.qty}</span>}
                <span className={cx('status', 'st-' + l.status)}>{statusLabel[l.status]}</span>
                {l.status === 'pending' && canTake && <button className="icon-btn sm" aria-label="Note" onClick={() => setNoting(l)}><MessageSquare size={15} /></button>}
                {l.status === 'ready' && allowed(settings, 'markServed') && <button className="btn btn-sm btn-accent" onClick={() => void act.markServed([l])}><Check size={14} /> Served</button>}
                {['sent', 'preparing', 'ready', 'served'].includes(l.status) && allowed(settings, 'voidItem') && !closed && <button className="icon-btn sm" aria-label="Void item" onClick={() => setVoiding(l)}><X size={15} /></button>}
              </div>
            </li>)}
          </ul>
          <footer className="ticket-foot">
            <div className="ticket-total"><span>Items total</span><strong>{fmt(total)}</strong></div>
            {paidBill && <p className="paid-note"><Check size={15} /> Paid {fmt(paidBill.total)} · Bill {shortNumber(paidBill.number)}</p>}
            {!closed && <div className="ticket-actions">
              {pending.length > 0 && allowed(settings, 'sendKot') && <Btn variant="primary" size="lg" busy={busy} onClick={send}><Send size={18} /> Send to kitchen ({pending.reduce((x, l) => x + l.qty, 0)})</Btn>}
              {ready.length > 0 && allowed(settings, 'markServed') && <Btn variant="accent" onClick={() => run(() => act.markServed(ready), 'Marked served')}><BellRing size={17} /> Serve ready ({ready.length})</Btn>}
              {liveLines.length > 0 && (canBill
                ? <Btn variant={pending.length ? 'soft' : 'primary'} size="lg" onClick={() => setBillOpen(true)} disabled={pending.length > 0} title={pending.length ? 'Send all items to the kitchen first' : ''}><ReceiptText size={18} /> {openBill ? 'Bill & payment' : 'Generate bill'}</Btn>
                : order.status !== 'billing' && <Btn variant="soft" size="lg" disabled={pending.length > 0} onClick={() => run(() => act.requestBill(order), 'Bill requested from the cashier')}><ReceiptText size={18} /> Request bill</Btn>)}
            </div>}
            {closed && paidBill && <Btn onClick={() => setBillOpen(true)}><ReceiptText size={17} /> View bill</Btn>}
          </footer>
        </section>
      </div>
    </div>
    {billOpen && <BillModal order={order} onClose={() => setBillOpen(false)} onSettled={onClose} />}
    {moving && <MoveTable orderId={order.id} onClose={() => setMoving(false)} />}
    {cancel && <Confirm title="Cancel this order?" danger confirm="Cancel order" reason="Reason" body={<p>Items sent to the kitchen will be marked void. This is recorded in the audit log.</p>} onClose={() => setCancel(false)} onConfirm={async (r) => { await act.voidOrder(order, r); onClose(); }} />}
    {voiding && <Confirm title={`Void ${voiding.name}?`} danger confirm="Void item" reason="Reason (e.g. guest changed mind)" onClose={() => setVoiding(null)} onConfirm={(r) => act.voidLine(voiding, r)} />}
    {noting && <NoteModal line={noting} onClose={() => setNoting(null)} />}
  </div>;
}

function MenuBrowser({ onAdd }: { onAdd: (item: Item, options: { name: string; price: number }[], qty: number, note: string) => void }) {
  const categories = useData((s) => sortBy(live(s.category), (c) => c.position));
  const items = useData((s) => live(s.item));
  const fmt = useMoney();
  const [cat, setCat] = useState('all');
  const [q, setQ] = useState('');
  const [picking, setPicking] = useState<Item | null>(null);
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = items.filter((i) => (cat === 'all' || i.category_id === cat) && (!term || i.name.toLowerCase().includes(term) || i.short_code.toLowerCase() === term));
    return sortBy(list, (i) => (categories.findIndex((c) => c.id === i.category_id) + 1) * 10000 + i.position);
  }, [items, cat, q, categories]);
  const tap = (i: Item) => {
    if (!i.available) { toast(`${i.name} is sold out`, 'info'); return; }
    if (i.options.length) setPicking(i); else onAdd(i, [], 1, '');
  };
  return <section className="menu-pane">
    <div className="menu-search"><Search size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search dishes or code" aria-label="Search menu" />{q && <button className="icon-btn sm" onClick={() => setQ('')} aria-label="Clear"><X size={14} /></button>}</div>
    <div className="chips scroll">
      <button className={cx('chip', cat === 'all' && 'on')} onClick={() => setCat('all')}>All</button>
      {categories.map((c) => <button key={c.id} className={cx('chip', cat === c.id && 'on')} onClick={() => setCat(c.id)}>{c.name}</button>)}
    </div>
    {!items.length ? <Empty title="The menu is empty"><p>The owner adds dishes in Menu.</p></Empty> : <div className="dish-grid">
      {shown.map((i) => <button key={i.id} className={cx('dish', !i.available && 'soldout')} onClick={() => tap(i)}>
        <span className={cx('diet', i.diet && 'diet-' + i.diet)} aria-label={i.diet || undefined} />
        <strong>{i.name}</strong>
        <span className="dish-foot"><span>{fmt(i.price)}</span>{i.options.length > 0 && <small>+ options</small>}{!i.available && <small className="so">Sold out</small>}</span>
      </button>)}
    </div>}
    {picking && <OptionPicker item={picking} onClose={() => setPicking(null)} onAdd={(opts, qty, note) => { onAdd(picking, opts, qty, note); setPicking(null); }} />}
  </section>;
}

function OptionPicker({ item, onClose, onAdd }: { item: Item; onClose: () => void; onAdd: (o: { name: string; price: number }[], qty: number, note: string) => void }) {
  const fmt = useMoney();
  const groups = useMemo(() => {
    const m = new Map<string, ItemOption[]>();
    for (const o of item.options) m.set(o.group || 'Extras', [...(m.get(o.group || 'Extras') ?? []), o]);
    return [...m.entries()];
  }, [item]);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');
  const isSize = (g: string) => /size|portion|variant|choice/i.test(g);
  const toggle = (g: string, o: ItemOption) => setChosen((prev) => {
    const next = new Set(prev);
    if (isSize(g)) for (const x of groups.find(([n]) => n === g)![1]) next.delete(x.id);
    if (prev.has(o.id) && !isSize(g)) next.delete(o.id); else next.add(o.id);
    return next;
  });
  const opts = item.options.filter((o) => chosen.has(o.id)).map((o) => ({ name: o.name, price: o.price }));
  const unit = item.price + opts.reduce((x, o) => x + o.price, 0);
  return <Modal title={item.name} subtitle={fmt(item.price)} onClose={onClose} footer={<>
    <div className="stepper"><button onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="Less"><Minus size={15} /></button><output>{qty}</output><button onClick={() => setQty((q) => q + 1)} aria-label="More"><Plus size={15} /></button></div>
    <Btn variant="primary" onClick={() => onAdd(opts, qty, note.trim())}>Add · {fmt(unit * qty)}</Btn>
  </>}>
    {groups.map(([g, list]) => <fieldset key={g} className="opt-group"><legend>{g}{isSize(g) ? ' · choose one' : ''}</legend>
      {list.map((o) => <label key={o.id} className={cx('opt', chosen.has(o.id) && 'on')}><input type={isSize(g) ? 'radio' : 'checkbox'} name={g} checked={chosen.has(o.id)} onChange={() => toggle(g, o)} /><span>{o.name}</span><small>{o.price ? '+' + fmt(o.price) : ''}</small></label>)}
    </fieldset>)}
    <Field label="Note for the kitchen"><input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="e.g. less spicy" /></Field>
  </Modal>;
}

function NoteModal({ line, onClose }: { line: OrderItem; onClose: () => void }) {
  const [note, setNote] = useState(line.note);
  return <Modal title={`Note · ${line.name}`} onClose={onClose} footer={<Btn variant="primary" onClick={() => { void act.setLineNote(line, note.trim()); onClose(); }}>Save</Btn>}>
    <Field label="Note for the kitchen"><input autoFocus value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></Field>
    <div className="chips">{['Less spicy', 'Extra spicy', 'No onion', 'No garlic', 'Jain', 'Pack separately'].map((n) => <button key={n} className="chip" onClick={() => setNote((x) => x ? x + ', ' + n : n)}>{n}</button>)}</div>
  </Modal>;
}

function MoveTable({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const order = useData((s) => s.order.get(orderId))!;
  const tables = useData((s) => sortBy(live(s.fixture).filter((f) => isTableKind(f.kind)), (f) => f.label.padStart(6, '0')));
  const busyIds = useData((s) => new Set([...s.order.values()].filter((o) => !o.deleted && o.table_id && (o.status === 'open' || o.status === 'billing')).map((o) => o.table_id!)));
  const [busy, run] = useAction();
  return <Modal title={`Move ${order.table_label}`} subtitle="Choose a free table" onClose={onClose}>
    <div className="table-pick">
      {tables.map((t) => <button key={t.id} className="chip" disabled={busy || busyIds.has(t.id)} onClick={() => run(async () => { await act.moveOrder(order, t.id, t.label); onClose(); }, `Moved to ${t.label}`)}>{t.label}</button>)}
    </div>
  </Modal>;
}
