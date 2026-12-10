// Guest demo: a fully working restaurant that lives only in this browser tab's database.
// No account, no network: api() refuses every call and sync never runs while the demo is on.
import { addItem, generateBill, kitchenReady, kitchenStart, markServed, openOrder, requestBill, saveRows, sendKot, settleBill } from './actions';
import { setDemo } from './api';
import { db, deleteDatabase, useDatabase } from './db';
import { setDevice, setOwner } from './session';
import { applyPeerRows, getState, loadState, setPeer, uid } from './store';
import { layoutTables } from '../components/app/FloorDesigner';
import { toMinor } from '../lib/billing';
import { normalizeSettings } from '../lib/settings';
import { countries, menuTemplates } from '../lib/templates';
import type { DeviceSession, Entity, Item, Order } from '../lib/types';

export const DEMO_ID = 'demo';
const NAME = 'Juniper House (demo)';

export async function enterDemo() {
  setDemo(true);
  await deleteDatabase(DEMO_ID); // every visit starts from the same fresh restaurant
  useDatabase(DEMO_ID);
  const india = countries.find((c) => c.code === 'IN')!;
  const settings = normalizeSettings({
    business: NAME, currency: india.currency, locale: india.locale, timezone: india.timezone, taxIdLabel: india.taxIdLabel,
    tax: { label: india.tax.label, defaultRate: india.tax.rate, split: india.tax.split, splitNames: india.tax.splitNames, mode: india.tax.mode },
    features: { cashierDesk: true, kitchenDisplay: true, takeaway: true, delivery: true, askGuests: true },
  });
  await (await db()).put('restaurant', { id: DEMO_ID, name: NAME, slug: 'demo', settings, onboarded: true, status: 'active', plan: 'pro' });

  const device: DeviceSession = { token: 'demo', id: 'demo-device', restaurant_id: DEMO_ID, name: 'Demo tablet', mode: 'any', series: 'D', restaurant_name: NAME, billSeq: 0, kotSeq: 0, orderSeq: 0 };
  setDevice(device);
  await loadState();
  setOwner({ name: 'Demo owner', email: '', role: 'owner' });

  // Floor, menu and team.
  const rows: [Entity, Record<string, unknown> & { id: string }][] = [];
  const area = { id: uid(), name: 'Main dining', position: 0, width: 14, depth: 10, floor: '#e7ddc7', deleted: false };
  rows.push(['area', area]);
  for (const t of layoutTables(area, 12, 4, 1)) rows.push(['fixture', t]);
  const tpl = menuTemplates.find((t) => t.id === 'indian') ?? menuTemplates[0];
  tpl.categories.forEach((c, ci) => {
    const cat = { id: uid(), name: c.name, position: ci, station: settings.kitchenStations[0], color: '', deleted: false };
    rows.push(['category', cat]);
    c.items.forEach(([n, price, diet], ii) => rows.push(['item', { id: uid(), category_id: cat.id, name: n, short_code: '', description: '', price: toMinor(price, settings.currency), tax_rate: settings.tax.defaultRate, diet: diet ?? '', station: '', available: true, options: [], position: ii, image: '', deleted: false }]));
  });
  [['Ravi', 'waiter', '#3d5a80'], ['Meera', 'waiter', '#8c3b4a'], ['Arjun', 'cashier', '#7a4b2a'], ['Chef Kabir', 'kitchen', '#a4552c']].forEach(([name, role, color], i) =>
    rows.push(['staff', { id: uid(), name, role, color, pin_hash: '', active: true, sort: i, deleted: false }]));
  await saveRows(rows);

  // A live service: tables at different stages so every screen has something to show.
  const s = getState();
  const tables = [...s.fixture.values()].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  const items = [...s.item.values()];
  const pick = (n: number) => items[n % items.length];
  const serve = async (table: number, guests: number, dishes: [number, number][]) => {
    const t = tables[table];
    const order = await openOrder({ tableId: t.id, tableLabel: t.label, type: 'dine_in' as Order['type'], guests });
    for (const [i, q] of dishes) await addItem(getState().order.get(order.id)!, pick(i) as Item, [], q);
    return order;
  };
  const lines = (o: Order) => [...getState().order_item.values()].filter((l) => l.order_id === o.id);

  const paid = await serve(0, 2, [[0, 1], [5, 2], [9, 1]]);
  await sendKot(paid); await markServed(lines(paid));
  const billId = await generateBill(getState().order.get(paid.id)!, { discount: { kind: 'percent', value: 0 } });
  await settleBill(getState().bill.get(billId)!, [{ method: 'upi', amount: getState().bill.get(billId)!.total }]);

  const cooking = await serve(1, 4, [[1, 2], [4, 1], [7, 2], [12, 4]]);
  await sendKot(cooking); await kitchenStart(lines(cooking));

  const ready = await serve(3, 3, [[2, 1], [6, 1], [8, 3]]);
  await sendKot(ready); await kitchenReady(lines(ready));

  const billing = await serve(5, 2, [[3, 1], [10, 2], [14, 2]]);
  await sendKot(billing); await markServed(lines(billing)); await requestBill(getState().order.get(billing.id)!);

  await serve(8, 5, [[11, 2], [13, 1]]); // just seated, not sent yet
  if (linked()) { const ch = link(); ch.onmessage = (e) => { if (e.data?.t === 'hello') ch.postMessage({ t: 'ready' }); else if (e.data?.t === 'rows') applyPeerRows(e.data.rows); }; ch.postMessage({ t: 'ready' }); }
  return device;
}

// Linked demo: "/app/?demo&link" seeds the restaurant; "/app/?demo&link&as=waiter|kitchen|cashier" in other
// tabs or frames joins it as another device. They share this browser's demo database and see each change live.
const roles = {
  waiter: { mode: 'floor', name: 'Ravi’s phone', series: 'W' },
  kitchen: { mode: 'kitchen', name: 'Kitchen tablet', series: 'K' },
  cashier: { mode: 'cashier', name: 'Cashier desk', series: 'C' },
} as const;
const linked = () => new URLSearchParams(location.search).has('link');
export const demoRole = () => { const r = new URLSearchParams(location.search).get('as'); return linked() && r && r in roles ? r as keyof typeof roles : null; };
function link() {
  const ch = new BroadcastChannel('asceltable-demo');
  setPeer((rows) => ch.postMessage({ t: 'rows', rows }));
  return ch;
}

export async function joinDemo(role: keyof typeof roles) {
  setDemo(true);
  useDatabase(DEMO_ID);
  const ch = link();
  await new Promise<void>((resolve) => {
    ch.onmessage = (e) => { if (e.data?.t === 'ready') resolve(); };
    ch.postMessage({ t: 'hello' });
  });
  ch.onmessage = (e) => {
    if (e.data?.t === 'rows') applyPeerRows(e.data.rows);
    else if (e.data?.t === 'ready') void loadState(); // the main screen restarted the demo
  };
  const r = roles[role];
  const device: DeviceSession = { token: 'demo', id: 'demo-' + role, restaurant_id: DEMO_ID, name: r.name, mode: r.mode, series: r.series, restaurant_name: NAME, billSeq: 0, kotSeq: 0, orderSeq: 0 };
  setDevice(device);
  await loadState();
  return device;
}

export const wantsDemo = () => new URLSearchParams(location.search).has('demo');
