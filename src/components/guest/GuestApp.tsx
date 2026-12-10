import { useCallback, useEffect, useMemo, useState } from 'react';
import { connectDemo, wantsDemo } from '../../client/demo';
import { live, settingsOf, sortBy, uid, useData, write, type State } from '../../client/store';
import type { GuestLine, GuestRequest } from '../../lib/types';
import { GuestMenu, useLiveSource, type GuestMenuData, type GuestSource, type TrackedRequest } from './GuestMenu';

/** /t/<code>: the page a guest opens by scanning the QR code on their table. */
export default function GuestApp() {
  const code = decodeURIComponent(location.pathname.replace(/^\/t\/?/, '').split('/')[0] || '').toLowerCase();
  if (wantsDemo()) return <DemoGuest table={new URLSearchParams(location.search).get('table') ?? 'T3'} />;
  return <LiveGuest code={code} />;
}

function LiveGuest({ code }: { code: string }) {
  const source = useLiveSource(code);
  useEffect(() => { if (source.menu) document.title = `${source.menu.restaurant} · Table ${source.menu.table}`; }, [source.menu]);
  return <GuestMenu source={source} storageKey={'asceltable.guest.' + code} />;
}

// ---------------------------------------------------------------- linked demo (shares the demo restaurant in this browser)

const everything = (s: State) => s;

function DemoGuest({ table }: { table: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => { void connectDemo().then(() => setReady(true)); }, []);
  const st = useData(everything);
  const [ids, setIds] = useState<string[]>([]);
  const fixture = ready ? live(st.fixture).find((f) => f.label.toLowerCase() === table.toLowerCase()) : undefined;

  const menu = useMemo<GuestMenuData | null>(() => {
    if (!ready || !st.restaurant || !fixture) return null;
    const settings = settingsOf(st);
    return {
      restaurant: st.restaurant.name.replace(/\s*\(demo\)$/i, ''), table: fixture.label, currency: settings.currency, locale: settings.locale, ordering: settings.features.guestOrders,
      categories: sortBy(live(st.category), (c) => c.position).map((c) => ({ id: c.id, name: c.name })),
      items: sortBy(live(st.item), (i) => i.position).map((i) => ({ id: i.id, category_id: i.category_id, name: i.name, description: i.description, price: i.price, diet: i.diet, available: i.available, options: i.options, image: i.image })),
    };
  }, [ready, st, fixture]);

  const send: GuestSource['send'] = useCallback(async ({ id, kind, lines, note }) => {
    if (!fixture) throw new Error('This table is not in the demo.');
    if (kind !== 'order') {
      const open = [...st.guest_request.values()].find((r) => r.table_id === fixture.id && r.kind === kind && r.status === 'new');
      if (open) return;
    }
    // Priced from the menu, exactly like the server does for real guests.
    const priced: GuestLine[] = lines.map((l) => {
      const it = st.item.get(l.item_id);
      if (!it || !it.available) throw new Error('A dish is no longer available.');
      const opts = it.options.filter((o) => l.options.includes(o.id));
      return { item_id: it.id, name: it.name, qty: l.qty, unit_price: it.price + opts.reduce((n, o) => n + o.price, 0), options: opts.map((o) => ({ name: o.name, price: o.price })), note: l.note };
    });
    const row: GuestRequest = {
      id: id || uid(), table_id: fixture.id, table_label: fixture.label, kind, status: 'new', lines: priced, note,
      total: priced.reduce((n, l) => n + l.unit_price * l.qty, 0), created_at: new Date().toISOString(),
      handled_by: null, handled_name: '', handled_at: null, order_id: null, item_ids: [], deleted: false,
    };
    await write([['guest_request', row as never]], { staffId: null });
  }, [st, fixture]);

  const tracked = useMemo<TrackedRequest[]>(() => ids.map((id) => st.guest_request.get(id)).filter((r): r is GuestRequest => !!r).map((r) => ({
    id: r.id, kind: r.kind, status: r.status, total: r.total, created_at: r.created_at, handled_name: r.handled_name, lines: r.lines,
    items: r.item_ids.map((i) => st.order_item.get(i)).filter((i) => !!i && !i.deleted).map((i) => ({ name: i!.name, qty: i!.qty, status: i!.status })),
  })), [ids, st]);

  const source: GuestSource = { menu, error: ready && !fixture ? 'This table is not in the demo.' : '', send, watch: setIds, tracked };
  return <GuestMenu source={source} storageKey={'asceltable.guest.demo.' + table} />;
}
