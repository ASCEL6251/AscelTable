import { useEffect, useMemo, useRef, useState } from 'react';
import { Ban, BellRing, Check, Clock3, Flame, Maximize2, StickyNote, Volume2, VolumeX } from 'lucide-react';
import * as act from '../../client/actions';
import { allowed } from '../../client/session';
import { live, settingsOf, setAvailabilityFor, shortNumber, sortBy, useData } from './kitchen-data';
import type { Kot, Order, OrderItem } from '../../lib/types';
import { Btn, cx, Elapsed, Modal, Segmented, useAction } from './ui';

interface Ticket { kot: Kot; lines: OrderItem[]; state: 'new' | 'cooking' | 'ready' }

type Lane = Ticket['state'];
const LANES: [Lane, string, string][] = [
  ['new', 'New', 'Waiting to start'],
  ['cooking', 'Preparing', 'On the line'],
  ['ready', 'Ready', 'Waiting for pickup'],
];

export function KitchenView() {
  const settings = useData(settingsOf);
  const kots = useData((s) => live(s.kot));
  const items = useData((s) => [...s.order_item.values()].filter((i) => !i.deleted && i.kot_id));
  const orders = useData((s) => s.order);
  const [station, setStation] = useState('all');
  const [lane, setLane] = useState<Lane | null>(null);
  const [sound, setSound] = useState(() => localStorage.getItem('asceltable.kds.sound') !== 'off');
  const [stock, setStock] = useState(false);

  const tickets = useMemo(() => {
    const byKot = new Map<string, OrderItem[]>();
    for (const i of items) if (i.status !== 'void' && (station === 'all' || i.station === station)) byKot.set(i.kot_id!, [...(byKot.get(i.kot_id!) ?? []), i]);
    const list: Ticket[] = [];
    for (const kot of kots) {
      const lines = byKot.get(kot.id);
      if (!lines?.length) continue;
      const order = orders.get(kot.order_id);
      if (order?.status === 'void') continue;
      const open = lines.filter((l) => l.status === 'sent' || l.status === 'preparing');
      const state: Ticket['state'] = open.length === 0 ? 'ready' : lines.some((l) => l.status === 'preparing') ? 'cooking' : 'new';
      if (state === 'ready' && lines.every((l) => l.status === 'served')) continue;
      list.push({ kot, lines, state });
    }
    return sortBy(list, (t) => t.kot.sent_at);
  }, [kots, items, orders, station]);

  // Chime when a new ticket arrives.
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(tickets.filter((t) => t.state === 'new').map((t) => t.kot.id));
    if (seen.current && sound && [...ids].some((id) => !seen.current!.has(id))) chime();
    seen.current = ids;
  }, [tickets, sound]);

  const now = useNow(15_000);
  const count = (l: Lane) => tickets.filter((t) => t.state === l).length;
  const late = tickets.filter((t) => t.state !== 'ready' && minsSince(t.kot.sent_at, now) >= 15).length;
  const clock = new Date(now).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  // On phones one lane shows at a time: the one picked, else the first that has work.
  const current: Lane = lane ?? LANES.find(([l]) => count(l) > 0)?.[0] ?? 'new';

  return <div className="view kitchen">
    <header className="kt-head">
      <div className="kt-title">
        <h1>Kitchen</h1>
        <p><span className="kt-clock">{clock}</span> · {tickets.length ? `${tickets.length} open ticket${tickets.length === 1 ? '' : 's'}` : 'All clear'}{late > 0 && <span className="kt-late"> · {late} running late</span>}</p>
      </div>
      <div className="kt-tools">
        {settings.kitchenStations.length > 1 && <Segmented size="sm" value={station} onChange={setStation} options={[['all', 'All stations'], ...settings.kitchenStations.map((s) => [s, s[0].toUpperCase() + s.slice(1)] as [string, string])]} />}
        {allowed(settings, 'markUnavailable') && <Btn size="sm" onClick={() => setStock(true)}><Ban size={15} /><span className="kt-hide-sm">Sold out</span></Btn>}
        <button className="icon-btn" aria-label={sound ? 'Mute chime' : 'Unmute chime'} title={sound ? 'Mute chime' : 'Unmute chime'} onClick={() => { const v = !sound; setSound(v); localStorage.setItem('asceltable.kds.sound', v ? 'on' : 'off'); if (v) chime(); }}>{sound ? <Volume2 size={18} /> : <VolumeX size={18} />}</button>
        <button className="icon-btn kt-hide-sm" aria-label="Full screen" title="Full screen" onClick={() => document.documentElement.requestFullscreen?.().catch(() => undefined)}><Maximize2 size={17} /></button>
      </div>
    </header>

    <nav className="kt-tabs" aria-label="Ticket lanes">
      {LANES.map(([l, label]) => <button key={l} type="button" className={cx('kt-tab', 'is-' + l, current === l && 'on')} aria-pressed={current === l} onClick={() => setLane(l)}>
        <span>{label}</span><b>{count(l)}</b>
      </button>)}
    </nav>

    <div className="kt-board">
      {LANES.map(([l, label, hint]) => {
        const list = tickets.filter((t) => t.state === l);
        return <section key={l} className={cx('kt-lane', 'is-' + l, current === l && 'on')} aria-label={label}>
          <h2><i />{label}<b>{list.length}</b></h2>
          {!list.length ? <p className="kt-none">{l === 'new' ? `No new tickets. They appear here${sound ? ' with a chime' : ''}.` : l === 'cooking' ? 'Nothing on the line.' : 'Nothing waiting for pickup.'}</p>
            : list.map((t) => <TicketCard key={t.kot.id} t={t} now={now} order={orders.get(t.kot.order_id)} hint={hint} />)}
        </section>;
      })}
    </div>
    {stock && <StockModal onClose={() => setStock(false)} />}
  </div>;
}

function TicketCard({ t, now, order, hint }: { t: Ticket; now: number; order?: Order; hint: string }) {
  const [busy, run] = useAction();
  const mins = minsSince(t.kot.sent_at, now);
  const heat = t.state === 'ready' ? '' : mins >= 30 ? 'hot' : mins >= 15 ? 'warm' : '';
  const done = t.lines.filter((l) => l.status === 'ready' || l.status === 'served').length;
  const kind = order?.type === 'takeaway' ? 'Takeaway' : order?.type === 'delivery' ? 'Delivery' : 'Dine-in';
  const where = t.kot.table_label ? (order?.type === 'dine_in' ? 'Table ' : '') + t.kot.table_label : kind;
  return <article className={cx('kt-card', 'is-' + t.state, heat && 'heat-' + heat)}>
    <header>
      <div>
        <strong>{where}</strong>
        <small>{kind} · KOT {shortNumber(t.kot.number)}{t.kot.staff_name ? ` · ${t.kot.staff_name}` : ''}</small>
      </div>
      <span className="kt-time" title="Time since the ticket was sent"><Clock3 size={14} /><Elapsed since={t.kot.sent_at} warnAfter={15} /></span>
    </header>
    <ul>{t.lines.map((l) => {
      const open = l.status === 'sent' || l.status === 'preparing';
      return <li key={l.id} className={cx('st-' + l.status)}>
        <b>{l.qty}×</b>
        <span>{l.name}{!!l.options.length && <small>{l.options.map((o) => o.name).join(', ')}</small>}{l.note && <em>{l.note}</em>}</span>
        {open ? <button className="kt-tick" aria-label={`Mark ${l.name} ready`} title="Mark this dish ready" onClick={() => void act.kitchenReady([l])}><Check size={16} /></button>
          : <span className="kt-tick on" aria-label={l.status === 'served' ? 'Served' : 'Ready'}><Check size={16} /></span>}
      </li>;
    })}</ul>
    {order?.note && <p className="kt-note"><StickyNote size={14} /> {order.note}</p>}
    <footer>
      {t.state === 'new' && <Btn variant="primary" busy={busy} onClick={() => run(() => act.kitchenStart(t.lines))}><Flame size={16} /> Start preparing</Btn>}
      {t.state === 'cooking' && <Btn variant="primary" busy={busy} onClick={() => run(() => act.kitchenReady(t.lines))}><Check size={16} /> Mark ready{t.lines.length > 1 ? ` · ${done}/${t.lines.length}` : ''}</Btn>}
      {t.state === 'ready' && <p className="kt-wait"><BellRing size={15} /> {hint}. The floor has been notified.</p>}
    </footer>
  </article>;
}

const minsSince = (iso: string | null, now: number) => iso ? Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000)) : 0;
function useNow(every: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), every); return () => clearInterval(t); }, [every]);
  return now;
}

function StockModal({ onClose }: { onClose: () => void }) {
  const items = useData((s) => sortBy(live(s.item), (i) => i.name));
  const [q, setQ] = useState('');
  return <Modal title="Sold out items" subtitle="Turn off dishes that ran out. Waiters see it instantly." onClose={onClose}>
    <input className="search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
    <ul className="stock-list">{items.filter((i) => i.name.toLowerCase().includes(q.toLowerCase())).map((i) => <li key={i.id}>
      <span>{i.name}</span>
      <button className={cx('pill-toggle', i.available ? 'on' : 'off')} onClick={() => void setAvailabilityFor(i, !i.available)}>{i.available ? 'Available' : 'Sold out'}</button>
    </li>)}</ul>
  </Modal>;
}

let audio: AudioContext | null = null;
function chime() {
  try {
    audio ??= new AudioContext();
    const t = audio.currentTime;
    for (const [i, f] of [880, 1320].entries()) {
      const o = audio.createOscillator(); const g = audio.createGain();
      o.frequency.value = f; o.type = 'sine';
      g.gain.setValueAtTime(0.0001, t + i * 0.18); g.gain.exponentialRampToValueAtTime(0.25, t + i * 0.18 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.35);
      o.connect(g).connect(audio.destination); o.start(t + i * 0.18); o.stop(t + i * 0.18 + 0.4);
    }
  } catch { /* audio blocked until user interacts */ }
}
