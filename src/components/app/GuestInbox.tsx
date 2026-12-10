import { useEffect, useRef } from 'react';
import { Check, ConciergeBell, Hand, QrCode, ReceiptText, X } from 'lucide-react';
import { acceptGuestOrder, closeGuestRequest } from '../../client/actions';
import { allowed } from '../../client/session';
import { getState, openOrderForTable, settingsOf, sortBy, useData, type State } from '../../client/store';
import type { GuestRequest } from '../../lib/types';
import { openOrder } from './Workspace';
import { Btn, cx, Elapsed, toast, useAction, useMoney } from './ui';

export const openGuestRequests = (s: State) => sortBy([...s.guest_request.values()].filter((r) => r.status === 'new' && !r.deleted), (r) => r.created_at);
/** Table id → what its guests are waiting for, for the table cards. */
export const guestFlags = (s: State) => {
  const flags = new Map<string, { order: number; call: boolean; bill: boolean }>();
  for (const r of s.guest_request.values()) {
    if (r.status !== 'new' || r.deleted || !r.table_id) continue;
    const f = flags.get(r.table_id) ?? { order: 0, call: false, bill: false };
    if (r.kind === 'order') f.order++; else f[r.kind] = true;
    flags.set(r.table_id, f);
  }
  return flags;
};

const labels = { order: 'New order from the table', call: 'Calling a waiter', bill: 'Asked for the bill' };
const icons = { order: <QrCode size={18} />, call: <Hand size={18} />, bill: <ReceiptText size={18} /> };

/** Guest requests waiting for a waiter: orders to confirm, calls, bill requests. */
export function GuestInbox() {
  const requests = useData(openGuestRequests);
  const settings = useData(settingsOf);
  if (!requests.length || !allowed(settings, 'takeOrders')) return null;
  return <section className="guest-inbox" aria-label="Guest requests">
    <div className="gi-head"><ConciergeBell size={17} /><b>Guest requests</b><span className="badge">{requests.length}</span><small>Sent from the table QR code</small></div>
    <div className="gi-list">{requests.map((r) => <RequestCard key={r.id} req={r} />)}</div>
  </section>;
}

function RequestCard({ req }: { req: GuestRequest }) {
  const fmt = useMoney();
  const [busy, run] = useAction();
  const accept = () => run(async () => {
    const orderId = await acceptGuestOrder(req);
    toast(`${req.table_label}: order sent to the kitchen`);
    void orderId;
  });
  const done = () => run(async () => {
    await closeGuestRequest(req, 'done');
    if (req.kind === 'bill' && req.table_id) { const o = openOrderForTable(getState(), req.table_id); if (o) openOrder(o.id); }
  });
  const decline = () => run(() => closeGuestRequest(req, 'declined'));
  return <article className={cx('gi-card', 'gi-' + req.kind)}>
    <div className="gi-top">
      <span className="gi-icon">{icons[req.kind]}</span>
      <div className="gi-title"><b>{req.table_label || 'Table'}</b><span>{labels[req.kind]}</span></div>
      <Elapsed since={req.created_at} warnAfter={3} />
    </div>
    {req.kind === 'order' && <>
      <ul className="gi-lines">{req.lines.map((l, i) => <li key={i}><b>{l.qty}×</b> {l.name}{l.options.length ? <small> · {l.options.map((o) => o.name).join(', ')}</small> : null}{l.note && <small className="gi-note"> “{l.note}”</small>}</li>)}</ul>
      {req.note && <p className="gi-note">“{req.note}”</p>}
      <div className="gi-total"><span>{req.lines.reduce((n, l) => n + l.qty, 0)} items</span><b>{fmt(req.total)}</b></div>
    </>}
    <div className="gi-actions">
      {req.kind === 'order' ? <>
        <Btn variant="ghost" size="sm" disabled={busy} onClick={decline} aria-label={`Decline the order from ${req.table_label}`}><X size={15} /> Decline</Btn>
        <Btn variant="primary" size="sm" busy={busy} onClick={accept}><Check size={15} /> Confirm & send to kitchen</Btn>
      </> : <Btn variant="primary" size="sm" busy={busy} onClick={done}><Check size={15} /> {req.kind === 'call' ? 'On my way' : 'Bring the bill'}</Btn>}
    </div>
  </article>;
}

/** Chime and toast when a new guest request arrives on a service device. */
export function useGuestAlerts(enabled: boolean) {
  const requests = useData(openGuestRequests);
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!seen.current) { seen.current = new Set(requests.map((r) => r.id)); return; }
    const fresh = requests.filter((r) => !seen.current!.has(r.id));
    for (const r of requests) seen.current.add(r.id);
    if (!enabled || !fresh.length) return;
    for (const r of fresh) toast(`${r.table_label}: ${labels[r.kind].toLowerCase()}`, 'info');
    chime();
    try { navigator.vibrate?.([120, 60, 120]); } catch { /* not supported */ }
  }, [requests, enabled]);
}

let audio: AudioContext | null = null;
function chime() {
  try {
    audio ??= new AudioContext();
    const t = audio.currentTime;
    for (const [i, f] of [880, 1320].entries()) {
      const o = audio.createOscillator(); const g = audio.createGain();
      o.frequency.value = f; o.type = 'sine';
      g.gain.setValueAtTime(0.0001, t + i * 0.16); g.gain.exponentialRampToValueAtTime(0.18, t + i * 0.16 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.16 + 0.35);
      o.connect(g).connect(audio.destination); o.start(t + i * 0.16); o.stop(t + i * 0.16 + 0.4);
    }
  } catch { /* audio blocked until the first tap */ }
}
