import { useCallback, useEffect, useMemo, useState } from 'react';
import { BellRing, Check, ChefHat, Clock, Hand, Minus, Moon, Plus, ReceiptText, Sun, X } from 'lucide-react';
import { money } from '../../lib/billing';
import type { GuestRequestKind, ItemOption } from '../../lib/types';
import { GuestMenuSkeleton } from '../app/Skeleton';

// ---------------------------------------------------------------- data sources

export interface GuestMenuData {
  restaurant: string; table: string; currency: string; locale: string; ordering: boolean;
  categories: { id: string; name: string }[];
  items: { id: string; category_id: string; name: string; description: string; price: number; diet: string; available: boolean; options: ItemOption[]; image: string }[];
}
export interface TrackedRequest {
  id: string; kind: GuestRequestKind; status: 'new' | 'accepted' | 'declined' | 'done'; total: number; created_at: string; handled_name: string;
  lines: { name: string; qty: number; unit_price?: number }[]; items: { name: string; qty: number; status: string }[];
}
export interface SendLine { item_id: string; qty: number; options: string[]; note: string }
export interface GuestSource {
  menu: GuestMenuData | null; error: string;
  send: (input: { id: string; kind: GuestRequestKind; lines: SendLine[]; note: string }) => Promise<void>;
  watch: (ids: string[]) => void;
  tracked: TrackedRequest[];
}

/** Nothing more can change on the guest's screen: refused, closed, answered, or every dish served. */
const settled = (t: TrackedRequest) => t.status === 'declined' || t.status === 'done'
  || (t.status === 'accepted' && (t.kind !== 'order' || ((t.items ?? []).length > 0 && t.items.every((i) => i.status === 'void' || i.status === 'served'))));

/** Live source: the public guest API, polling the status of this phone's requests. */
export function useLiveSource(code: string): GuestSource {
  const [menu, setMenu] = useState<GuestMenuData | null>(null);
  const [error, setError] = useState('');
  const [tracked, setTracked] = useState<TrackedRequest[]>([]);
  const [ids, setIds] = useState<string[]>([]);
  const base = `/api/v1/guest/${encodeURIComponent(code)}`;
  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const r = await fetch(base + '/menu', { headers: { Accept: 'application/json' } });
        const data = await r.json();
        if (stop) return;
        if (!r.ok) setError(data.error ?? 'This menu is not available.'); else { setMenu(data); setError(''); }
      } catch { if (!stop) setError('No connection. Check your internet and try again.'); }
    };
    void load();
    const t = setInterval(load, 60_000);
    return () => { stop = true; clearInterval(t); };
  }, [base]);
  useEffect(() => {
    if (!ids.length) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Quick while staff have not answered, slower while the kitchen cooks, paused in the background,
    // finished once nothing can change; backs off when the server says slow down.
    const poll = async () => {
      if (stop) return;
      let wait = 15_000;
      if (document.visibilityState === 'hidden') { timer = setTimeout(poll, 5_000); return; }
      try {
        const r = await fetch(`${base}/status?ids=${ids.join(',')}`);
        if (r.status === 429) wait = 60_000;
        else if (r.ok && !stop) {
          const list = (await r.json()).requests as TrackedRequest[];
          setTracked(list);
          if (list.some((t) => t.status === 'new')) wait = 5_000;
          else if (list.length && list.every(settled)) return;
        }
      } catch { wait = 20_000; }
      if (!stop) timer = setTimeout(poll, wait);
    };
    void poll();
    return () => { stop = true; clearTimeout(timer); };
  }, [base, ids.join(',')]);
  return {
    menu, error,
    send: async (input) => {
      const r = await fetch(base + '/requests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error ?? 'Could not send. Try again.');
    },
    watch: setIds,
    tracked,
  };
}

// ---------------------------------------------------------------- page

type Cart = Record<string, { item_id: string; qty: number; options: string[]; note: string }>;
const keyOf = (id: string, options: string[]) => id + ':' + [...options].sort().join(',');

export function GuestMenu({ source, storageKey }: { source: GuestSource; storageKey: string }) {
  const { menu, error } = source;
  const [cart, setCart] = useState<Cart>({});
  const [category, setCategory] = useState('');
  const [picking, setPicking] = useState<GuestMenuData['items'][number] | null>(null);
  const [viewing, setViewing] = useState<GuestMenuData['items'][number] | null>(null);
  const [review, setReview] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<GuestRequestKind | ''>('');
  const [problem, setProblem] = useState('');
  const [mine, setMine] = useState<string[]>(() => {
    try { const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}'); return saved.at > Date.now() - 12 * 36e5 ? saved.ids : []; } catch { return []; }
  });
  useEffect(() => { try { localStorage.setItem(storageKey, JSON.stringify({ at: Date.now(), ids: mine })); } catch { /* private mode */ } }, [mine, storageKey]);
  const { watch, tracked } = source;
  // After sending, jump to the tracker once it has rendered the new request.
  const [jump, setJump] = useState(0);
  useEffect(() => { if (jump) document.getElementById('gm-track')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [jump, tracked.length]);
  useEffect(() => watch(mine), [watch, mine]);

  const fmt = useCallback((n: number) => money(n, menu?.currency ?? 'INR', menu?.locale ?? 'en-IN'), [menu?.currency, menu?.locale]);
  const items = useMemo(() => new Map((menu?.items ?? []).map((i) => [i.id, i])), [menu]);
  const priceOf = (id: string, options: string[]) => { const it = items.get(id); return it ? it.price + it.options.filter((o) => options.includes(o.id)).reduce((n, o) => n + o.price, 0) : 0; };
  const lines = Object.entries(cart).filter(([, l]) => l.qty > 0 && items.get(l.item_id)?.available);
  const count = lines.reduce((n, [, l]) => n + l.qty, 0);
  const total = lines.reduce((n, [, l]) => n + l.qty * priceOf(l.item_id, l.options), 0);
  const qtyOf = (id: string) => Object.values(cart).filter((l) => l.item_id === id).reduce((n, l) => n + l.qty, 0);
  const add = (id: string, options: string[] = []) => setCart((c) => { const k = keyOf(id, options); const l = c[k]; return { ...c, [k]: { item_id: id, options, note: '', qty: Math.min(20, (l?.qty ?? 0) + 1) } }; });
  const change = (k: string, d: number) => setCart((c) => { const l = c[k]; if (!l) return c; const qty = Math.max(0, Math.min(20, l.qty + d)); const next = { ...c, [k]: { ...l, qty } }; if (!qty) delete next[k]; return next; });
  const removeOne = (id: string) => { const k = Object.keys(cart).reverse().find((x) => cart[x].item_id === id); if (k) change(k, -1); };

  const send = async (kind: GuestRequestKind) => {
    setBusy(kind); setProblem('');
    try {
      const id = crypto.randomUUID();
      await source.send({ id, kind, note: kind === 'order' ? note.trim() : '', lines: kind === 'order' ? lines.map(([, l]) => l) : [] });
      setMine((m) => [id, ...m].slice(0, 20));
      if (kind === 'order') { setCart({}); setNote(''); setReview(false); setJump((j) => j + 1); }
    } catch (e) { setProblem((e as Error).message); }
    finally { setBusy(''); }
  };

  if (!menu && !error) return <GuestMenuSkeleton />;
  if (!menu) return <div className="gm gm-center"><div className="gm-empty"><img src="/mark.svg" alt="" width={44} height={44} /><h1>{error}</h1><p>Please ask a member of staff for help.</p></div></div>;

  const cats = menu.categories.filter((c) => menu.items.some((i) => i.category_id === c.id));
  const shown = cats.filter((c) => !category || c.id === category);
  const callOpen = tracked.some((t) => t.kind === 'call' && t.status === 'new');
  const billOpen = tracked.some((t) => t.kind === 'bill' && t.status === 'new');

  const tableName = menu.table.replace(/^table\s+/i, '');
  const diet = (d: string) => d === 'nonveg' ? 'Non-veg' : d === 'egg' ? 'Egg' : d === 'vegan' ? 'Vegan' : 'Veg';

  return <div className="gm">
    <header className="gm-head">
      <div className="gm-head-id"><b>{menu.restaurant}</b><span>Table {tableName} · Dine-in</span></div>
      <div className="gm-head-acts">
        <ThemeToggle />
        <button className={'gm-pill' + (billOpen ? ' on' : '')} disabled={!!busy || billOpen} onClick={() => void send('bill')} data-gm="bill" aria-label={billOpen ? 'Bill requested' : 'Ask for the bill'}><ReceiptText size={16} /><span>{billOpen ? 'Bill asked' : 'Bill'}</span></button>
        <button className={'gm-pill' + (callOpen ? ' on' : '')} disabled={!!busy || callOpen} onClick={() => void send('call')} data-gm="call"><BellRing size={16} /><span>{callOpen ? 'Called' : <>Call<span className="gm-wide"> waiter</span></>}</span></button>
      </div>
    </header>
    <nav className="gm-cats" aria-label="Menu sections">
      <button className={!category ? 'on' : ''} onClick={() => setCategory('')}>All</button>
      {cats.map((c) => <button key={c.id} className={category === c.id ? 'on' : ''} onClick={() => setCategory(c.id)}>{c.name}</button>)}
    </nav>

    {problem && !review && <p className="gm-alert err" role="alert"><X size={16} /> {problem}</p>}

    {tracked.length > 0 && <section id="gm-track" className="gm-track" aria-label="Your requests">
      {tracked.map((t) => <Tracked key={t.id} t={t} fmt={fmt} onMore={() => document.getElementById('gm-menu')?.scrollIntoView({ behavior: 'smooth' })} />)}
    </section>}

    {menu.ordering && !tracked.length && <p className="gm-alert tip"><ChefHat size={16} /> Order from your phone. Your waiter confirms it, then the kitchen starts cooking.</p>}

    <main className="gm-menu" id="gm-menu">
      {shown.map((c) => <section key={c.id} className="gm-section">
        <h2>{c.name}</h2>
        {menu.items.filter((i) => i.category_id === c.id).map((i) => {
          const q = qtyOf(i.id);
          const pick = () => i.options.length ? setPicking(i) : add(i.id);
          const control = !i.available ? <span className="gm-sold">Unavailable</span> : !menu.ordering ? null : q
            ? <div className="gm-step"><button aria-label={`One less ${i.name}`} onClick={() => removeOne(i.id)}><Minus size={16} /></button><output>{q}</output><button aria-label={`One more ${i.name}`} onClick={pick}><Plus size={16} /></button></div>
            : <button className="gm-add" onClick={pick} aria-label={`Add ${i.name}`}>ADD<Plus size={12} strokeWidth={3.2} /></button>;
          return <article key={i.id} className={'gm-dish' + (i.available ? '' : ' off') + (i.image ? ' has-img' : '')} data-dish={i.name}>
            <div className="gm-dish-main">
              <h3>{i.name}</h3>
              <b className="gm-price">{fmt(i.price)}</b>
              {i.description && <p>{i.description}</p>}
              <div className="gm-tags">
                {i.diet && <span className={'gm-tag t-' + i.diet}><span className={'gm-diet d-' + i.diet} aria-hidden="true" />{diet(i.diet)}</span>}
                {!i.available && <span className="gm-tag t-sold">Sold out</span>}
              </div>
            </div>
            <div className="gm-dish-side">
              {i.image && <button className="gm-photo" onClick={() => setViewing(i)} aria-label={`See ${i.name}`}><img src={i.image} alt="" loading="lazy" decoding="async" /></button>}
              {control && <div className="gm-ctl">{control}</div>}
              {i.options.length > 0 && i.available && menu.ordering && <small className="gm-custom">customisable</small>}
            </div>
          </article>;
        })}
      </section>)}
      <footer className="gm-foot">Powered by <a href="https://asceltable.com" target="_blank" rel="noreferrer">AscelTable</a>{menu.items.some((i) => i.image.startsWith('/menu/')) && <> · <a href="/menu/credits" target="_blank" rel="noreferrer">Photo credits</a></>}</footer>
    </main>

    {count > 0 && !review && <div className="gm-dock"><button className="gm-bar" onClick={() => { setProblem(''); setReview(true); }} data-gm="cart"><i>{count}</i><span>Review order</span><b>{fmt(total)}</b></button></div>}

    {viewing && <Sheet title={viewing.name} onClose={() => setViewing(null)} hero={viewing.image}>
      <div className="gm-view">
        <div className="gm-tags">{viewing.diet && <span className={'gm-tag t-' + viewing.diet}><span className={'gm-diet d-' + viewing.diet} aria-hidden="true" />{diet(viewing.diet)}</span>}<b className="gm-price">{fmt(viewing.price)}</b></div>
        {viewing.description && <p className="gm-desc">{viewing.description}</p>}
        {viewing.available && menu.ordering && <button className="gm-send" onClick={() => { const v = viewing; setViewing(null); if (v.options.length) setPicking(v); else add(v.id); }}><Plus size={18} /> Add to order · {fmt(viewing.price)}</button>}
      </div>
    </Sheet>}

    {picking && <Sheet title={picking.name} onClose={() => setPicking(null)}>
      <OptionPicker item={picking} fmt={fmt} onAdd={(opts) => { add(picking.id, opts); setPicking(null); }} />
    </Sheet>}

    {review && <Sheet title="Review order" subtitle={`${menu.restaurant} · Table ${tableName}`} onClose={() => !busy && setReview(false)}>
      <ul className="gm-cart">{lines.map(([k, l]) => { const it = items.get(l.item_id)!; const opts = it.options.filter((o) => l.options.includes(o.id)); const unit = priceOf(l.item_id, l.options); return <li key={k}>
        {it.image && <img src={it.image} alt="" />}
        <div><b>{it.name}</b><small>{opts.length ? opts.map((o) => o.name).join(', ') : 'Regular'} · {fmt(unit)} each</small><span>{fmt(unit * l.qty)}</span></div>
        <div className="gm-step sm"><button aria-label={`One less ${it.name}`} onClick={() => change(k, -1)}><Minus size={14} /></button><output>{l.qty}</output><button aria-label={`One more ${it.name}`} onClick={() => change(k, 1)}><Plus size={14} /></button></div>
      </li>; })}</ul>
      <label className="gm-note">Cooking instructions (optional)<textarea value={note} maxLength={300} rows={2} placeholder="Less spicy, no onion…" onChange={(e) => setNote(e.target.value)} /></label>
      <div className="gm-sum">
        <div><span>Subtotal</span><span>{fmt(total)}</span></div>
        <div><span>Taxes & charges</span><span>As per the bill</span></div>
        <div className="gm-sum-total"><span>Total</span><b>{fmt(total)}</b></div>
      </div>
      {problem && <p className="gm-alert err" role="alert"><X size={16} /> {problem}</p>}
      <button className="gm-send" disabled={!!busy || !count} onClick={() => void send('order')} data-gm="send">{busy === 'order' ? 'Sending…' : `Send to waiter · ${fmt(total)}`}</button>
      <small className="gm-fine">Your waiter confirms the order before the kitchen starts.</small>
    </Sheet>}
  </div>;
}

const orderSteps = ['Sent to your waiter', 'Confirmed', 'Preparing', 'Ready', 'Served'];
const rank: Record<string, number> = { pending: 1, sent: 1, preparing: 2, ready: 3, served: 4 };

function Tracked({ t, fmt, onMore }: { t: TrackedRequest; fmt: (n: number) => string; onMore: () => void }) {
  const who = t.handled_name ? t.handled_name.split(' ')[0] : 'Your waiter';
  if (t.kind !== 'order') {
    const done = t.status !== 'new';
    return <article className={'gm-alert ' + (done ? 'ok' : 'wait')}>
      {t.kind === 'call' ? <Hand size={16} /> : <ReceiptText size={16} />}
      <span>{t.kind === 'call' ? (done ? `${who} is on the way to your table.` : 'Waiter requested. Someone will be with you shortly.') : (done ? `${who} is bringing your bill.` : 'Bill requested. Your waiter will bring it shortly.')}</span>
      {done ? <Check size={16} /> : <Clock size={16} className="gm-spin" />}
    </article>;
  }
  const live = t.items.filter((i) => i.status !== 'void');
  const step = t.status === 'new' ? 0 : t.status === 'declined' ? -1 : live.length ? Math.min(...live.map((i) => rank[i.status] ?? 1)) : 1;
  const badge = step < 0 ? 'Not confirmed' : ['Waiting', 'Confirmed', 'Preparing', 'Ready', 'Served'][step];
  const title = step < 0 ? 'Your waiter will talk to you about this order' : step === 0 ? 'Order sent to your waiter' : step === 4 ? 'Enjoy your meal' : step === 3 ? 'Your food is ready' : 'Order sent to the kitchen';
  const sub = step < 0 ? 'It was not sent to the kitchen.' : step === 0 ? 'They will confirm it in a moment, then the kitchen starts.' : `Confirmed by ${who}. This page updates as your dishes move through the kitchen.`;
  return <article className={'gm-order s-' + t.status} data-step={step}>
    <div className="gm-order-top"><span className={'gm-badge b-' + Math.max(step, 0) + (step < 0 ? ' b-no' : '')}>{badge}</span><code>#{t.id.slice(0, 4).toUpperCase()}</code></div>
    <h3>{title}</h3>
    <p>{sub}</p>
    {step >= 0 && <ol className="gm-steps">{orderSteps.map((label, i) => <li key={label} className={i < step ? 'done' : i === step ? 'now' : ''}><i>{i < step ? <Check size={12} strokeWidth={3} /> : i + 1}</i>{label}</li>)}</ol>}
    <div className="gm-order-items">
      <b>Your items</b>
      {t.lines.map((l, i) => <div key={i}><span>{l.qty}× {l.name}</span><span>{l.unit_price ? fmt(l.unit_price * l.qty) : ''}</span></div>)}
      <div className="gm-order-total"><span>Total</span><b>{fmt(t.total)}</b></div>
    </div>
    {step >= 0 && <button className="gm-more" onClick={onMore}>Order more items</button>}
  </article>;
}

function OptionPicker({ item, fmt, onAdd }: { item: GuestMenuData['items'][number]; fmt: (n: number) => string; onAdd: (options: string[]) => void }) {
  const [chosen, setChosen] = useState<string[]>([]);
  const groups = [...new Set(item.options.map((o) => o.group || 'Options'))];
  const price = item.price + item.options.filter((o) => chosen.includes(o.id)).reduce((n, o) => n + o.price, 0);
  return <>
    {item.description && <p className="gm-desc">{item.description}</p>}
    {groups.map((g) => <fieldset key={g} className="gm-opts"><legend>{g}</legend>{item.options.filter((o) => (o.group || 'Options') === g).map((o) =>
      <label key={o.id}><input type="checkbox" checked={chosen.includes(o.id)} onChange={(e) => setChosen((c) => e.target.checked ? [...c, o.id] : c.filter((x) => x !== o.id))} /><span>{o.name}</span>{o.price > 0 && <small>+{fmt(o.price)}</small>}</label>)}</fieldset>)}
    <button className="gm-send" onClick={() => onAdd(chosen)}>Add · {fmt(price)}</button>
  </>;
}

function Sheet({ title, subtitle, onClose, children, hero }: { title: string; subtitle?: string; onClose: () => void; children: React.ReactNode; hero?: string }) {
  useEffect(() => { const on = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; addEventListener('keydown', on); document.documentElement.classList.add('gm-locked'); return () => { removeEventListener('keydown', on); document.documentElement.classList.remove('gm-locked'); }; }, [onClose]);
  return <div className="gm-sheet-wrap" onClick={onClose}><div className={'gm-sheet' + (hero ? ' with-hero' : '')} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
    {hero && <img className="gm-hero-img" src={hero} alt="" />}
    <div className="gm-sheet-head"><div><h2>{title}</h2>{subtitle && <small>{subtitle}</small>}</div><button aria-label="Close" onClick={onClose}><X size={18} /></button></div>
    {children}
  </div></div>;
}

/** Light/dark switch for the guest's phone. Starts from the phone's setting; a tap remembers the choice. */
function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark');
  useEffect(() => {
    // Follow the phone's setting live until the guest picks one.
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => { try { if (!localStorage.getItem('at-guest-theme')) apply(mq.matches); } catch { apply(mq.matches); } };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const apply = (d: boolean) => {
    const root = document.documentElement;
    if (d) root.dataset.theme = 'dark'; else delete root.dataset.theme;
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', d ? '#18201b' : '#fffefa');
    setDark(d);
  };
  return <button className="gm-pill gm-icon" onClick={() => { const d = !dark; apply(d); try { localStorage.setItem('at-guest-theme', d ? 'dark' : 'light'); } catch { /* private mode */ } }} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} title={dark ? 'Light mode' : 'Dark mode'}>
    {dark ? <Sun size={16} /> : <Moon size={16} />}
  </button>;
}
