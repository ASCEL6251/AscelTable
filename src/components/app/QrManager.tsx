import { useEffect, useMemo, useState } from 'react';
import { Download, Link2, Plus, Printer, QrCode, Trash2 } from 'lucide-react';
import QRCode from 'qrcode';
import { api } from '../../client/api';
import { useSession } from '../../client/session';
import { useData, type State } from '../../client/store';
import { checkTarget, qrKinds, type QrCode as Code, type QrKind } from '../../lib/qr';
import { isTableKind, type Fixture } from '../../lib/types';
import { Btn, Confirm, Empty, Field, Modal, Segmented, toast, Toggle, useAction } from './ui';
import { ListSkeleton } from './Skeleton';

const tablesOf = (s: State) => [...s.fixture.values()].filter((f) => !f.deleted && isTableKind(f.kind))
  .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));

const qrImage = (url: string, width: number) => QRCode.toDataURL(url, { margin: 1, width, errorCorrectionLevel: 'M', color: { dark: '#1d2b23', light: '#ffffff' } });

/** Dynamic QR codes: the printed code never changes, the destination can be edited any time. */
export default function QrManager() {
  const session = useSession();
  const rid = session.device!.restaurant_id;
  const isOwner = session.owner?.role === 'owner';
  const tables = useData(tablesOf);
  const [data, setData] = useState<{ origin: string; codes: Code[] } | null>(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [bulk, setBulk] = useState(false);
  const [remove, setRemove] = useState<Code | null>(null);
  const load = () => api<{ origin: string; codes: Code[] }>(`/restaurants/${rid}/qr`, { auth: 'clerk' }).then((d) => {
    d.codes.sort((a, b) => Number(b.kind === 'table') - Number(a.kind === 'table') || a.label.localeCompare(b.label, undefined, { numeric: true }));
    setData(d); setError('');
  }).catch((e) => setError(e.message));
  useEffect(() => { void load(); }, [rid]);

  const missing = useMemo(() => tables.filter((t) => !data?.codes.some((c) => c.table_id === t.id)), [tables, data]);
  const tableCodes = data?.codes.filter((c) => c.kind === 'table') ?? [];

  return <>
    <div className="row spread"><div><h2>QR codes</h2><p className="muted">Print once, change the destination any time. Guests always scan the same code.</p></div>
      <div className="row gap">
        {tableCodes.length > 0 && <Btn onClick={() => printCards(data!.origin, tableCodes, tables)}><Printer size={16} /> Print table cards</Btn>}
        <Btn variant="primary" onClick={() => setAdding(true)}><Plus size={16} /> New code</Btn>
      </div>
    </div>
    {error ? <p className="notice">{error}</p> : !data ? <ListSkeleton rows={4} label="Loading QR codes" /> : <>
      {missing.length > 0 && <div className="callout row spread">
        <span><strong>{missing.length} table{missing.length > 1 ? 's' : ''} without a QR code</strong><small>One code per table, so you can tell which table a guest scanned from.</small></span>
        <Btn onClick={() => setBulk(true)}><QrCode size={16} /> Create table codes</Btn>
      </div>}
      {data.codes.length === 0 ? <Empty icon={<QrCode size={28} />} title="No QR codes yet">Create codes for your tables, menu, reviews or social pages.</Empty>
        : <ul className="qr-list">{data.codes.map((c) => <QrRow key={c.code} code={c} origin={data.origin} rid={rid} canDelete={isOwner} onChanged={load} onDelete={() => setRemove(c)} />)}</ul>}
    </>}
    {adding && <NewCode rid={rid} onClose={() => { setAdding(false); void load(); }} />}
    {bulk && <TableCodes rid={rid} tables={missing} onClose={() => { setBulk(false); void load(); }} />}
    {remove && <Confirm danger title={`Delete ${remove.label || remove.code}?`} confirm="Delete code"
      body={<p>Printed copies of this code will stop working. To pause it instead, switch it off.</p>}
      onClose={() => setRemove(null)}
      onConfirm={async () => { await api(`/restaurants/${rid}/qr/${remove.code}`, { method: 'DELETE', auth: 'clerk' }); await load(); toast('QR code deleted'); }} />}
  </>;
}

function QrRow({ code, origin, rid, canDelete, onChanged, onDelete }: { code: Code; origin: string; rid: string; canDelete: boolean; onChanged: () => void; onDelete: () => void }) {
  const url = `${origin}/${code.code}`;
  const [img, setImg] = useState('');
  const [target, setTarget] = useState(code.target);
  const [busy, run] = useAction();
  useEffect(() => { qrImage(url, 96).then(setImg).catch(() => setImg('')); }, [url]);
  useEffect(() => setTarget(code.target), [code.target]);
  const check = checkTarget(target, new URL(origin).hostname);
  const dirty = target.trim() !== code.target;
  const save = (patch: Record<string, unknown>, done: string) => run(async () => {
    await api(`/restaurants/${rid}/qr/${code.code}`, { method: 'PATCH', auth: 'clerk', body: patch });
    onChanged();
  }, done);
  return <li className={code.active && !code.blocked ? '' : 'off'}>
    {img ? <img src={img} width={72} height={72} alt={`QR code ${code.code}`} /> : <span className="qr-ph" />}
    <div className="qr-main">
      <div className="row gap wrap"><strong>{code.label || 'Untitled code'}</strong><span className="flag">{qrKinds[code.kind]}</span>
        {code.blocked && <span className="flag danger">Blocked{code.blocked_reason ? `: ${code.blocked_reason}` : ''}</span>}
        <a className="muted small mono" href={url} target="_blank" rel="noreferrer">{url.replace(/^https?:\/\//, '')}</a></div>
      <form className="row gap" onSubmit={(e) => { e.preventDefault(); if (!('error' in check)) save({ target: check.url }, 'Destination updated. Live within a minute.'); }}>
        <input aria-label="Destination" placeholder={code.kind === 'table' ? 'AscelTable table menu (or paste your own https:// link)' : 'https://… where this code should go'} value={target} maxLength={2000} onChange={(e) => setTarget(e.target.value)} />
        {dirty && <Btn type="submit" size="sm" variant="primary" busy={busy} disabled={'error' in check}>Save</Btn>}
      </form>
      {dirty && 'error' in check && <small className="error-text">{check.error}</small>}
      <small className="muted">{code.scans.toLocaleString()} scans · {code.week.toLocaleString()} this week{!code.target && (code.kind === 'table' ? ' · opens your table menu: guests order, call a waiter or ask for the bill' : ' · no destination yet, guests see a “not active” page')}</small>
    </div>
    <div className="qr-actions">
      <Toggle checked={code.active} label="" onChange={(active) => save({ active }, active ? 'Code switched on' : 'Code paused')} />
      <button className="icon-btn sm" aria-label="Download PNG" onClick={() => download(url, code.label || code.code)}><Download size={15} /></button>
      {canDelete && <button className="icon-btn sm" aria-label="Delete code" onClick={onDelete}><Trash2 size={15} /></button>}
    </div>
  </li>;
}

function NewCode({ rid, onClose }: { rid: string; onClose: () => void }) {
  const [kind, setKind] = useState<Exclude<QrKind, 'table'>>('menu');
  const [label, setLabel] = useState('Menu');
  const [target, setTarget] = useState('');
  const [busy, run] = useAction();
  const check = checkTarget(target);
  const names: Record<string, string> = { menu: 'Menu', review: 'Leave a review', social: 'Follow us', link: 'Link' };
  return <Modal title="New QR code" subtitle="You can change where it points later" onClose={onClose}>
    <Field label="Purpose"><Segmented value={kind} options={(['menu', 'review', 'social', 'link'] as const).map((k) => [k, qrKinds[k]])} onChange={(k) => { setKind(k); if (Object.values(names).includes(label)) setLabel(names[k]); }} /></Field>
    <Field label="Name"><input value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} /></Field>
    <Field label="Destination" hint="Optional now. Use a secure https:// link." error={target && 'error' in check ? check.error : undefined}>
      <input placeholder="https://" value={target} onChange={(e) => setTarget(e.target.value)} />
    </Field>
    <Btn variant="primary" size="lg" busy={busy} disabled={!label.trim() || 'error' in check} onClick={() => run(async () => {
      await api(`/restaurants/${rid}/qr`, { method: 'POST', auth: 'clerk', body: { items: [{ kind, label: label.trim(), target: 'url' in check ? check.url : '' }] } });
      onClose();
    }, 'QR code created')}><Link2 size={16} /> Create code</Btn>
  </Modal>;
}

function TableCodes({ rid, tables, onClose }: { rid: string; tables: Fixture[]; onClose: () => void }) {
  const [target, setTarget] = useState('');
  const [busy, run] = useAction();
  const check = checkTarget(target);
  return <Modal title={`QR codes for ${tables.length} table${tables.length > 1 ? 's' : ''}`} subtitle={tables.map((t) => t.label).join(', ')} onClose={onClose}>
    <Field label="Custom link (optional)" hint="Leave empty to use AscelTable’s table menu: guests order from their phone, call a waiter or ask for the bill, and your waiter confirms every order. You can change it per table later." error={target && 'error' in check ? check.error : undefined}>
      <input placeholder="https://" value={target} onChange={(e) => setTarget(e.target.value)} />
    </Field>
    <Btn variant="primary" size="lg" busy={busy} disabled={'error' in check} onClick={() => run(async () => {
      const dest = 'url' in check ? check.url : '';
      await api(`/restaurants/${rid}/qr`, { method: 'POST', auth: 'clerk', body: { items: tables.map((t) => ({ kind: 'table', label: `Table ${t.label}`, table_id: t.id, target: dest })) } });
      onClose();
    }, 'Table codes created')}>Create {tables.length} codes</Btn>
  </Modal>;
}

async function download(url: string, name: string) {
  const data = await QRCode.toDataURL(url, { margin: 2, width: 1024, errorCorrectionLevel: 'M' });
  const a = document.createElement('a');
  a.href = data;
  a.download = `qr-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
  a.click();
}

async function printCards(origin: string, codes: Code[], tables: Fixture[]) {
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const label = (c: Code) => tables.find((t) => t.id === c.table_id)?.label ?? c.label;
  const cards = await Promise.all(codes.map(async (c) => `<div class="card"><img src="${await qrImage(`${origin}/${c.code}`, 480)}" alt=""><b>${esc(label(c))}</b><small>${c.kind === 'table' && !c.target ? 'Scan to order or call your waiter' : 'Scan to view the menu'}</small><i>${esc(origin.replace(/^https?:\/\//, ''))}/${c.code}</i></div>`));
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Table QR cards</title><style>
@page{size:A4;margin:12mm}body{margin:0;font-family:system-ui,sans-serif;color:#1d2b23}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8mm}.card{border:1px dashed #b8b2a5;border-radius:4mm;padding:6mm;text-align:center;break-inside:avoid;display:grid;gap:2mm}
img{width:100%;height:auto}b{font-size:20pt}small{font-size:10pt;color:#555}i{font-size:7pt;color:#888;font-style:normal}</style></head>
<body><div class="grid">${cards.join('')}</div></body></html>`;
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0';
  document.body.appendChild(frame);
  frame.contentDocument!.open(); frame.contentDocument!.write(html); frame.contentDocument!.close();
  setTimeout(() => { frame.contentWindow!.print(); setTimeout(() => frame.remove(), 60_000); }, 400);
}
