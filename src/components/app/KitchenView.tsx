import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Ban, BellRing, Check, ChefHat, Clock3, Flame, Maximize2, StickyNote, Volume2, VolumeX } from 'lucide-react';
import * as act from '../../client/actions';
import { allowed } from '../../client/session';
import { live, settingsOf, setAvailabilityFor, shortNumber, sortBy, useData } from './kitchen-data';
import type { Kot, OrderItem } from '../../lib/types';
import { Btn, cx, Elapsed, Modal, Segmented, useAction } from './ui';

interface Ticket { kot: Kot; lines: OrderItem[]; state: 'new' | 'cooking' | 'ready' }

export function KitchenView() {
  const settings = useData(settingsOf);
  const kots = useData((s) => live(s.kot));
  const items = useData((s) => [...s.order_item.values()].filter((i) => !i.deleted && i.kot_id));
  const orders = useData((s) => s.order);
  const [station, setStation] = useState('all');
  const [filter, setFilter] = useState<'active' | 'ready'>('active');
  const [sound, setSound] = useState(() => localStorage.getItem('asceltable.kds.sound') !== 'off');
  const [stock, setStock] = useState(false);
  const [busy, run] = useAction();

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

  const shown = tickets.filter((t) => filter === 'ready' ? t.state === 'ready' : t.state !== 'ready');
  const fresh = tickets.filter((t) => t.state === 'new').length;

  // Chime when a new ticket arrives.
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = new Set(tickets.filter((t) => t.state === 'new').map((t) => t.kot.id));
    if (seen.current && sound && [...ids].some((id) => !seen.current!.has(id))) chime();
    seen.current = ids;
  }, [tickets, sound]);

  const now = useNow(15_000);
  const cooking = tickets.filter((t) => t.state === 'cooking').length;
  const ready = tickets.filter((t) => t.state === 'ready').length;
  const late = tickets.filter((t) => t.state !== 'ready' && minsSince(t.kot.sent_at, now) >= 15).length;
  const clock = new Date(now).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  return <div className="view kds kds-pro">
    <header className="kp-head">
      <div className="kp-title">
        <span className="kp-mark"><ChefHat size={22} /></span>
        <div><h1>Kitchen</h1><p>{clock} · {tickets.length ? `${tickets.length} live ticket${tickets.length === 1 ? '' : 's'}` : 'All clear'}</p></div>
      </div>
      <div className="kp-stats" role="group" aria-label="Show tickets">
        <button className={cx('kp-stat', 'is-new', filter === 'active' && 'on')} onClick={() => setFilter('active')}><i /><strong>{fresh}</strong><span>New</span></button>
        <button className={cx('kp-stat', 'is-cooking', filter === 'active' && 'on')} onClick={() => setFilter('active')}><i /><strong>{cooking}</strong><span>Cooking</span></button>
        <button className={cx('kp-stat', 'is-ready', filter === 'ready' && 'on')} onClick={() => setFilter('ready')}><i /><strong>{ready}</strong><span>Ready</span></button>
        {late > 0 && <span className="kp-stat is-late"><i /><strong>{late}</strong><span>Late</span></span>}
      </div>
      <div className="kp-tools">
        {settings.kitchenStations.length > 1 && <Segmented size="sm" value={station} onChange={setStation} options={[['all', 'All'], ...settings.kitchenStations.map((s) => [s, s[0].toUpperCase() + s.slice(1)] as [string, string])]} />}
        {allowed(settings, 'markUnavailable') && <button className="kp-tool kp-tool-text" onClick={() => setStock(true)}><Ban size={16} /><span>Sold out</span></button>}
        <button className="kp-tool" aria-label={sound ? 'Mute' : 'Unmute'} title={sound ? 'Mute chime' : 'Unmute chime'} onClick={() => { const v = !sound; setSound(v); localStorage.setItem('asceltable.kds.sound', v ? 'on' : 'off'); if (v) chime(); }}>{sound ? <Volume2 size={18} /> : <VolumeX size={18} />}</button>
        <button className="kp-tool" aria-label="Full screen" title="Full screen" onClick={() => document.documentElement.requestFullscreen?.().catch(() => undefined)}><Maximize2 size={17} /></button>
      </div>
    </header>
    {!shown.length ? <div className="kp-empty"><span><ChefHat size={30} /></span><h3>{filter === 'active' ? 'No tickets waiting' : 'Nothing waiting to be served'}</h3><p>New KOTs appear here instantly{sound ? ', with a chime' : ''}.</p></div> :
      <div className="kds-grid kp-grid">
        {shown.map((t) => {
          const order = orders.get(t.kot.order_id);
          const mins = minsSince(t.kot.sent_at, now);
          const heat = t.state === 'ready' ? 'ok' : mins >= 30 ? 'hot' : mins >= 15 ? 'warm' : 'ok';
          const done = t.lines.filter((l) => l.status === 'ready' || l.status === 'served').length;
          const kind = order?.type === 'takeaway' ? 'Takeaway' : order?.type === 'delivery' ? 'Delivery' : 'Dine-in';
          return <article key={t.kot.id} className={cx('ticket-card', 'tk-' + t.state, 'heat-' + heat)} style={{ '--prog': `${Math.min(100, (mins / 30) * 100)}%` } as CSSProperties}>
            <header>
              <div className="tk-id">
                <small>{kind} · KOT {shortNumber(t.kot.number)}</small>
                <strong>{t.kot.table_label ? (order?.type === 'dine_in' ? 'Table ' : '') + t.kot.table_label : kind}</strong>
              </div>
              <div className="tk-time"><span className="tk-state">{t.state === 'new' ? 'New' : t.state === 'cooking' ? 'Cooking' : 'Ready'}</span><span className="tk-clock"><Clock3 size={14} /><Elapsed since={t.kot.sent_at} warnAfter={15} /></span></div>
            </header>
            <div className="tk-bar" aria-hidden><span /></div>
            <ul>{t.lines.map((l) => <li key={l.id} className={cx('st-' + l.status)}>
              <b>{l.qty}</b><span>{l.name}{!!l.options.length && <small>{l.options.map((o) => o.name).join(', ')}</small>}{l.note && <em>{l.note}</em>}</span>
              {(l.status === 'sent' || l.status === 'preparing') && <button className="tk-tick" aria-label={`${l.name} ready`} onClick={() => void act.kitchenReady([l])}><Check size={16} /></button>}
              {l.status === 'ready' && <span className="tk-tick on" aria-label="Ready"><Check size={16} /></span>}
              {l.status === 'served' && <small className="served">served</small>}
            </li>)}</ul>
            {order?.note && <p className="tk-note"><StickyNote size={14} /> {order.note}</p>}
            <footer>
              <span className="tk-meta">{done}/{t.lines.length} done · {t.kot.staff_name}</span>
              <div className="tk-actions">
                {t.state === 'new' && <Btn className="tk-go-start" busy={busy} onClick={() => run(() => act.kitchenStart(t.lines))}><Flame size={16} /> Start</Btn>}
                {t.state !== 'ready' && <Btn className="tk-go-ready" busy={busy} onClick={() => run(() => act.kitchenReady(t.lines))}><Check size={16} /> All ready</Btn>}
                {t.state === 'ready' && <span className="tk-wait"><BellRing size={15} /> Waiting for the floor</span>}
              </div>
            </footer>
          </article>;
        })}
      </div>}
    {stock && <StockModal onClose={() => setStock(false)} />}
  </div>;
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
