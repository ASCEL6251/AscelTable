import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChefHat, Flame, Maximize2, Volume2, VolumeX } from 'lucide-react';
import * as act from '../../client/actions';
import { allowed } from '../../client/session';
import { live, settingsOf, setAvailabilityFor, shortNumber, sortBy, useData } from './kitchen-data';
import type { Kot, OrderItem } from '../../lib/types';
import { Btn, cx, Elapsed, Empty, Modal, Segmented, useAction } from './ui';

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

  return <div className="view kds">
    <header className="view-head">
      <div><h1><ChefHat size={24} /> Kitchen</h1><p className="muted">{fresh} new · {tickets.filter((t) => t.state === 'cooking').length} cooking · {tickets.filter((t) => t.state === 'ready').length} ready</p></div>
      <div className="head-actions">
        {settings.kitchenStations.length > 1 && <Segmented size="sm" value={station} onChange={setStation} options={[['all', 'All'], ...settings.kitchenStations.map((s) => [s, s[0].toUpperCase() + s.slice(1)] as [string, string])]} />}
        <Segmented size="sm" value={filter} onChange={setFilter} options={[['active', 'Active'], ['ready', 'Ready']]} />
        {allowed(settings, 'markUnavailable') && <Btn size="sm" onClick={() => setStock(true)}>Sold out</Btn>}
        <button className="icon-btn" aria-label={sound ? 'Mute' : 'Unmute'} onClick={() => { const v = !sound; setSound(v); localStorage.setItem('asceltable.kds.sound', v ? 'on' : 'off'); if (v) chime(); }}>{sound ? <Volume2 size={19} /> : <VolumeX size={19} />}</button>
        <button className="icon-btn" aria-label="Full screen" onClick={() => document.documentElement.requestFullscreen?.().catch(() => undefined)}><Maximize2 size={18} /></button>
      </div>
    </header>
    {!shown.length ? <Empty icon={<ChefHat size={34} />} title={filter === 'active' ? 'No tickets waiting' : 'Nothing waiting to be served'}><p>New KOTs appear here instantly.</p></Empty> :
      <div className="kds-grid">
        {shown.map((t) => {
          const order = orders.get(t.kot.order_id);
          return <article key={t.kot.id} className={cx('ticket-card', 'tk-' + t.state)}>
            <header>
              <div><strong>{t.kot.table_label ? (order?.type === 'dine_in' ? 'T ' : '') + t.kot.table_label : order?.type ?? 'Order'}</strong><small>KOT {shortNumber(t.kot.number)} · {t.kot.staff_name}</small></div>
              <Elapsed since={t.kot.sent_at} warnAfter={15} />
            </header>
            <ul>{t.lines.map((l) => <li key={l.id} className={cx('st-' + l.status)}>
              <b>{l.qty}×</b><span>{l.name}{!!l.options.length && <small>{l.options.map((o) => o.name).join(', ')}</small>}{l.note && <em>{l.note}</em>}</span>
              {(l.status === 'sent' || l.status === 'preparing') && <button className="icon-btn sm" aria-label={`${l.name} ready`} onClick={() => void act.kitchenReady([l])}><Check size={16} /></button>}
              {l.status === 'ready' && <Check size={16} className="done" />}
              {l.status === 'served' && <small className="served">served</small>}
            </li>)}</ul>
            {order?.note && <p className="tk-note">{order.note}</p>}
            <footer>
              {t.state === 'new' && <Btn variant="accent" busy={busy} onClick={() => run(() => act.kitchenStart(t.lines))}><Flame size={16} /> Start</Btn>}
              {t.state !== 'ready' && <Btn variant="primary" busy={busy} onClick={() => run(() => act.kitchenReady(t.lines))}><Check size={16} /> All ready</Btn>}
              {t.state === 'ready' && <span className="muted small">Waiting for the floor to serve</span>}
            </footer>
          </article>;
        })}
      </div>}
    {stock && <StockModal onClose={() => setStock(false)} />}
  </div>;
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
