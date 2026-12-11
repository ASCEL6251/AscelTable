import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Box, Copy, Expand, Grid2X2, Hand, Map as MapIcon, Minus, Plus, RotateCw, Trash2, X } from 'lucide-react';
import { saveRow, saveRows } from '../../client/actions';
import { live, sortBy, uid, useData } from '../../client/store';
import { isTableKind, type Area, type Fixture, type FixtureKind } from '../../lib/types';
import { FloorPalette } from '../FloorPalette';
import { toPlan } from './plan';
import { Btn, Confirm, cx, Empty, Field, Modal, useAction } from './ui';
import { RoomSkeleton } from './Skeleton';

const Plan2D = lazy(() => import('../Plan2D'));
const Restaurant3D = lazy(() => import('../Restaurant3D'));
const defaults: Partial<Record<FixtureKind, Partial<Fixture>>> = {
  round: { w: 1.1, h: 1.1, seats: 4, color: '#75513b' }, square: { w: 1.1, h: 1.1, seats: 4, color: '#75513b' }, rectangle: { w: 1.9, h: 1.1, seats: 6, color: '#75513b' },
  wall: { w: 3, h: 0.18, color: '#5b5348' }, partition: { w: 2, h: 0.12, color: '#8a7a64' }, entrance: { w: 1.2, h: 0.3, color: '#4c7a5a' }, exit: { w: 1.2, h: 0.3, color: '#9b4a3b' },
  kitchen: { w: 3, h: 2, color: '#6d6152' }, counter: { w: 3, h: 0.7, color: '#52644e' },
};

export default function FloorDesigner() {
  const areas = useData((s) => sortBy(live(s.area), (a) => a.position));
  const fixtures = useData((s) => live(s.fixture));
  const [areaId, setAreaId] = useState<string>('');
  const [selected, setSelected] = useState('');
  const [pan, setPan] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [editArea, setEditArea] = useState<Partial<Area> | null>(null);
  const [delArea, setDelArea] = useState<Area | null>(null);
  const [bulk, setBulk] = useState(false);
  const [three, setThree] = useState(false);
  const [focusKey, setFocusKey] = useState(0);
  useEffect(() => { if (!areas.find((a) => a.id === areaId) && areas[0]) setAreaId(areas[0].id); }, [areas, areaId]);
  const area = areas.find((a) => a.id === areaId);
  const here = useMemo(() => fixtures.filter((f) => f.area_id === areaId), [fixtures, areaId]);
  const plan = useMemo(() => area ? toPlan(area, here, here.filter((f) => isTableKind(f.kind)).map((table) => ({ table }))) : null, [area, here]);
  const sel = here.find((f) => f.id === selected);
  const allTables = fixtures.filter((f) => isTableKind(f.kind));

  const nextLabel = () => {
    const nums = allTables.map((t) => Number(t.label.replace(/\D/g, ''))).filter(Boolean);
    return 'T' + (Math.max(0, ...nums) + 1);
  };
  const add = (kind: FixtureKind, pos?: { x: number; y: number }) => {
    if (!area) return;
    const d = defaults[kind] ?? { w: 1, h: 1, color: '#75513b' };
    const f = { id: uid(), area_id: area.id, kind, label: isTableKind(kind) ? nextLabel() : kind[0].toUpperCase() + kind.slice(1), x: pos?.x ?? Number(area.width) / 2, y: pos?.y ?? Number(area.depth) / 2, w: d.w!, h: d.h!, angle: 0, seats: d.seats ?? 0, color: d.color!, deleted: false };
    void saveRow('fixture', f);
    setSelected(f.id);
  };
  const update = (id: string, patch: Partial<Fixture>) => void saveRow('fixture', { id, ...patch });

  if (!areas.length) return <div className="view"><header className="view-head"><div><h1>Floor plan</h1></div></header>
    <Empty icon={<Grid2X2 size={30} />} title="Create your first dining area"><Btn variant="primary" onClick={() => setEditArea({})}>Add area</Btn></Empty>
    {editArea && <AreaEditor area={editArea} count={0} onClose={() => setEditArea(null)} />}</div>;

  return <div className="view designer">
    <header className="view-head">
      <div><h1>Floor plan</h1><p className="muted">Drag tables into place. Waiters see the same plan on every device.</p></div>
      <div className="head-actions"><Btn onClick={() => setBulk(true)}><Plus size={16} /> Quick add tables</Btn><Btn onClick={() => setEditArea({})}><Plus size={16} /> Area</Btn></div>
    </header>
    <div className="toolbar">
      <div className="chips">{areas.map((a) => <button key={a.id} className={cx('chip', a.id === areaId && 'on')} onClick={() => { setAreaId(a.id); setSelected(''); }} onDoubleClick={() => setEditArea(a)}>{a.name}</button>)}</div>
      {area && <div className="row"><Btn size="sm" variant="ghost" onClick={() => setEditArea(area)}>Edit area</Btn>{areas.length > 1 && <Btn size="sm" variant="ghost" onClick={() => setDelArea(area)}>Delete area</Btn>}</div>}
    </div>
    <div className="designer-grid">
      <div className={cx('designer-canvas', three && 'is-3d')} id="designer-canvas">
        <div className="canvas-view-switch" role="tablist" aria-label="Plan view">
          <button role="tab" aria-selected={!three} className={cx(!three && 'on')} onClick={() => setThree(false)}><MapIcon size={15} /> Edit 2D</button>
          <button role="tab" aria-selected={three} className={cx(three && 'on')} onClick={() => { setThree(true); setFocusKey((k) => k + 1); }}><Box size={15} /> 3D view</button>
          <button className="icon-only" onClick={() => { const el = document.getElementById('designer-canvas'); if (document.fullscreenElement) void document.exitFullscreen(); else void el?.requestFullscreen?.().catch(() => undefined); }} aria-label="Full screen" title="Full screen"><Expand size={15} /></button>
        </div>
        {!three && <div className="canvas-tools">
          <button className={cx('icon-btn', pan && 'on')} aria-pressed={pan} onClick={() => setPan((p) => !p)} title="Pan"><Hand size={17} /></button>
          <button className="icon-btn" onClick={() => setZoom((z) => Math.max(0.5, z - 0.2))} aria-label="Zoom out"><Minus size={17} /></button>
          <button className="icon-btn" onClick={() => setZoom((z) => Math.min(3, z + 0.2))} aria-label="Zoom in"><Plus size={17} /></button>
        </div>}
        {plan && three && <Suspense fallback={<RoomSkeleton text="Building the 3D room…" />}>
          <Restaurant3D layout={plan.layout} tables={plan.tables} selected={selected} select={setSelected} perspective focus={selected || undefined} focusKey={focusKey} />
        </Suspense>}
        {plan && !three && <Suspense fallback={<RoomSkeleton text="Loading plan…" />}>
          <Plan2D layout={plan.layout} tables={plan.tables} selected={selected} select={setSelected} update={(id, p) => update(id, { x: p.x, y: p.y, w: p.w, h: p.h, angle: p.angle } as Partial<Fixture>)} zoom={zoom} pan={pan} snap readonly={false} fitVersion={0} add={(kind, pos) => add(kind as FixtureKind, pos)} />
        </Suspense>}
        {!three && <FloorPalette add={(k) => add(k as FixtureKind)} disabled={here.length >= 300} />}
      </div>
      <aside className={cx('inspector', sel && 'has-sel')}>
        {!sel ? <p className="muted">Select an item on the plan to edit it. Tap a shape in the palette to add it.</p> : <>
          <div className="insp-head"><h3>{isTableKind(sel.kind) ? `Table ${sel.label}` : sel.kind}</h3>
            {isTableKind(sel.kind) && <button className="insp-3d" onClick={() => { setThree(true); setFocusKey((k) => k + 1); }} title="See this table in 3D"><Box size={14} /> 3D</button>}
            <button className="insp-x" onClick={() => setSelected('')} aria-label="Done"><X size={16} /></button></div>
          <Field label="Label"><input value={sel.label} maxLength={40} onChange={(e) => update(sel.id, { label: e.target.value })} /></Field>
          {isTableKind(sel.kind) && <Field label="Seats"><input type="number" min={0} max={40} value={sel.seats} onChange={(e) => update(sel.id, { seats: Math.max(0, Math.min(40, Number(e.target.value) || 0)) })} /></Field>}
          <div className="form-grid two">
            <Field label="Width (m)"><input type="number" step={0.1} min={0.2} value={sel.w} onChange={(e) => update(sel.id, { w: Math.max(0.2, Number(e.target.value) || 0.2) })} /></Field>
            <Field label="Depth (m)"><input type="number" step={0.1} min={0.1} value={sel.h} onChange={(e) => update(sel.id, { h: Math.max(0.1, Number(e.target.value) || 0.1) })} /></Field>
          </div>
          <div className="row">
            <Btn size="sm" onClick={() => update(sel.id, { angle: (Number(sel.angle) + 45) % 360 })}><RotateCw size={14} /> Rotate</Btn>
            <Btn size="sm" onClick={() => { const id = uid(); void saveRow('fixture', { ...sel, id, x: Math.min(Number(area!.width), Number(sel.x) + 1), label: isTableKind(sel.kind) ? nextLabel() : sel.label, rev: undefined, updated_at: undefined } as never); setSelected(id); }}><Copy size={14} /> Duplicate</Btn>
          </div>
          <Btn variant="danger" size="sm" onClick={() => { void saveRow('fixture', { id: sel.id, deleted: true }); setSelected(''); }}><Trash2 size={14} /> Remove</Btn>
        </>}
        <p className="muted small">{here.filter((f) => isTableKind(f.kind)).length} tables · {here.filter((f) => isTableKind(f.kind)).reduce((x, f) => x + f.seats, 0)} seats in this area</p>
      </aside>
    </div>
    {editArea && <AreaEditor area={editArea} count={areas.length} onClose={() => setEditArea(null)} onCreated={setAreaId} />}
    {delArea && <Confirm danger title={`Delete ${delArea.name}?`} confirm="Delete area" body={<p>Its {fixtures.filter((f) => f.area_id === delArea.id).length} tables and fixtures are removed from the plan. Order history is kept.</p>} onClose={() => setDelArea(null)}
      onConfirm={() => saveRows([['area', { id: delArea.id, deleted: true }], ...fixtures.filter((f) => f.area_id === delArea.id).map((f) => ['fixture', { id: f.id, deleted: true }] as ['fixture', { id: string; deleted: boolean }])])} />}
    {bulk && area && <BulkTables area={area} start={Math.max(0, ...allTables.map((t) => Number(t.label.replace(/\D/g, '')) || 0)) + 1} onClose={() => setBulk(false)} />}
  </div>;
}

function AreaEditor({ area, count, onClose, onCreated }: { area: Partial<Area>; count: number; onClose: () => void; onCreated?: (id: string) => void }) {
  const [name, setName] = useState(area.name ?? (count ? 'Terrace' : 'Main dining'));
  const [width, setWidth] = useState(String(area.width ?? 12));
  const [depth, setDepth] = useState(String(area.depth ?? 8));
  const [busy, run] = useAction();
  const save = () => run(async () => {
    const w = Math.max(4, Math.min(80, Number(width) || 12)), d = Math.max(4, Math.min(80, Number(depth) || 8));
    if (area.id) await saveRow('area', { id: area.id, name: name.trim(), width: w, depth: d });
    else { const id = uid(); await saveRow('area', { id, name: name.trim(), position: count, width: w, depth: d, floor: '#e7ddc7', deleted: false }); onCreated?.(id); }
    onClose();
  }, 'Saved');
  return <Modal title={area.id ? 'Edit area' : 'New area'} onClose={onClose} footer={<Btn variant="primary" busy={busy} disabled={!name.trim()} onClick={save}>Save</Btn>}>
    <Field label="Name"><input autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></Field>
    <div className="form-grid two">
      <Field label="Width (metres)"><input type="number" min={4} max={80} value={width} onChange={(e) => setWidth(e.target.value)} /></Field>
      <Field label="Depth (metres)"><input type="number" min={4} max={80} value={depth} onChange={(e) => setDepth(e.target.value)} /></Field>
    </div>
  </Modal>;
}

export function layoutTables(area: Pick<Area, 'id' | 'width' | 'depth'>, count: number, seats: number, startNumber: number, shape: 'square' | 'round' | 'rectangle' = 'square') {
  const cols = Math.max(1, Math.ceil(Math.sqrt(count * Number(area.width) / Number(area.depth))));
  const rows = Math.ceil(count / cols);
  const w = shape === 'rectangle' ? 1.9 : 1.1;
  return Array.from({ length: count }, (_, i) => ({
    id: uid(), area_id: area.id, kind: shape, label: 'T' + (startNumber + i),
    x: Math.round((Number(area.width) / cols) * ((i % cols) + 0.5) * 4) / 4, y: Math.round((Number(area.depth) / rows) * (Math.floor(i / cols) + 0.5) * 4) / 4,
    w, h: 1.1, angle: 0, seats, color: '#75513b', deleted: false,
  }));
}

function BulkTables({ area, start, onClose }: { area: Area; start: number; onClose: () => void }) {
  const [count, setCount] = useState('8');
  const [seats, setSeats] = useState('4');
  const [shape, setShape] = useState<'square' | 'round' | 'rectangle'>('square');
  const [busy, run] = useAction();
  return <Modal title={`Add tables to ${area.name}`} onClose={onClose} footer={<Btn variant="primary" busy={busy} onClick={() => run(async () => {
    const n = Math.max(1, Math.min(60, Number(count) || 1));
    await saveRows(layoutTables(area, n, Math.max(1, Math.min(40, Number(seats) || 4)), start, shape).map((t) => ['fixture', t] as ['fixture', typeof t]));
    onClose();
  }, 'Tables added')}>Add tables</Btn>}>
    <div className="form-grid two">
      <Field label="How many"><input type="number" min={1} max={60} value={count} onChange={(e) => setCount(e.target.value)} /></Field>
      <Field label="Seats each"><input type="number" min={1} max={40} value={seats} onChange={(e) => setSeats(e.target.value)} /></Field>
    </div>
    <Field label="Shape"><select value={shape} onChange={(e) => setShape(e.target.value as never)}><option value="square">Square</option><option value="round">Round</option><option value="rectangle">Long</option></select></Field>
    <p className="muted small">Numbered from T{start}. You can drag them into place afterwards.</p>
  </Modal>;
}
