import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Printer, ScrollText } from 'lucide-react';
import { billTemplates, paperWidth, renderBill, templateOf, type BillTemplateKind, type PrintableBill } from '../../lib/bill-templates';
import type { Settings } from '../../lib/types';
import { cx, Segmented } from './ui';

/**
 * Shows a bill design exactly as it prints: the real HTML document in a frame, scaled down to the space
 * it has. `maxHeight` crops tall full-page designs in thumbnails.
 */
export function BillPreview({ bill, settings, name, template, maxHeight, label }: { bill: PrintableBill; settings: Settings; name: string; template: string; maxHeight?: number; label?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState(400);
  const width = paperWidth[templateOf(template).paper];
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScale(Math.min(1, el.clientWidth / width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [width]);
  const html = renderBill(bill, settings, name, template);
  useEffect(() => {
    const f = frame.current;
    const d = f?.contentDocument;
    if (!f || !d) return;
    d.open(); d.write(html); d.close();
    const measure = () => setHeight(Math.max(d.documentElement.scrollHeight, d.body?.scrollHeight ?? 0));
    measure();
    const t = setTimeout(measure, 120);
    return () => clearTimeout(t);
  }, [html]);
  const shown = maxHeight ? Math.min(height * scale, maxHeight) : height * scale;
  return <div ref={box} className="bill-preview" style={{ height: shown }}>
    <iframe ref={frame} title={label ?? 'Bill preview'} tabIndex={-1} scrolling="no" style={{ width, height, transform: `scale(${scale})` }} />
  </div>;
}

/** Grid of every design, grouped thermal / full page. */
export function TemplateGallery({ value, onChange, bill, settings, name }: { value: string; onChange: (id: string) => void; bill: PrintableBill; settings: Settings; name: string }) {
  const [kind, setKind] = useState<BillTemplateKind>(templateOf(value).kind);
  const list = billTemplates.filter((t) => t.kind === kind);
  return <div className="tpl-gallery">
    <Segmented size="sm" value={kind} onChange={setKind} options={[['thermal', `Thermal receipt · ${billTemplates.filter((t) => t.kind === 'thermal').length}`], ['page', `Full page A4 / A5 · ${billTemplates.filter((t) => t.kind === 'page').length}`]]} />
    <div className={cx('tpl-grid', kind)} role="radiogroup" aria-label="Bill designs">
      {list.map((t) => <button key={t.id} type="button" role="radio" aria-checked={value === t.id} className={cx('tpl-card', value === t.id && 'on')} onClick={() => onChange(t.id)}>
        <div className="tpl-thumb"><BillPreview bill={bill} settings={settings} name={name} template={t.id} maxHeight={kind === 'thermal' ? 250 : 210} label={t.name} /></div>
        <div className="tpl-info"><b>{t.name}</b><span>{t.paper} · {t.blurb}</span></div>
        {value === t.id && <i className="tpl-check"><Check size={14} /></i>}
      </button>)}
    </div>
  </div>;
}

/** Colour chips that hint at each design in the picker. */
const swatch: Record<string, [string, string]> = {
  'thermal-80': ['#fff', '#222'], 'thermal-80-bold': ['#111', '#fff'], 'thermal-58': ['#fff', '#555'],
  classic: ['#fff', '#111'], modern: ['#f3f3f1', '#111'], forest: ['#254a37', '#c6e0ae'], royal: ['#1f2a44', '#b08d3c'],
  terracotta: ['#fbefe8', '#b4532a'], ledger: ['#22303c', '#f4f6f8'], bistro: ['#fbf6ea', '#5b3a1e'], mono: ['#000', '#fff'],
  pastel: ['#e3f1ea', '#d9779a'], spice: ['#8c1c13', '#e8a33d'], gst: ['#eee', '#111'], elegant: ['#fff', '#999'],
  ocean: ['#0f6e7a', '#e1eef0'], charcoal: ['#2b2b2b', '#f0c36b'], 'compact-a5': ['#fff', '#254a37'],
};
const Swatch = ({ id }: { id: string }) => { const [a, b] = swatch[id] ?? ['#fff', '#111']; return <i className="tpl-sw" style={{ background: `linear-gradient(135deg, ${a} 50%, ${b} 50%)` }} />; };

/** Themed dropdown for picking a design next to the bill (replaces the OS-native select). */
export function TemplateSelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const t = templateOf(value);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(value);
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    setActive(value);
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    requestAnimationFrame(() => list.current?.querySelector<HTMLElement>('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }));
    return () => document.removeEventListener('pointerdown', away);
  }, [open, value]);
  useEffect(() => { if (open) list.current?.querySelector<HTMLElement>(`[data-id="${active}"]`)?.scrollIntoView({ block: 'nearest' }); }, [active, open]);
  const choose = (id: string) => { onChange(id); setOpen(false); root.current?.querySelector<HTMLButtonElement>('.tpl-trigger')?.focus(); };
  const onKey = (e: React.KeyboardEvent) => {
    const ids = billTemplates.map((x) => x.id);
    if (e.key === 'Escape') { setOpen(false); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) { setOpen(true); return; }
      const i = ids.indexOf(active);
      setActive(ids[(i + (e.key === 'ArrowDown' ? 1 : ids.length - 1)) % ids.length]);
    }
    if ((e.key === 'Enter' || e.key === ' ') && open) { e.preventDefault(); choose(active); }
  };
  const group = (kind: BillTemplateKind, label: string) => <div role="group" aria-label={label}>
    <div className="tpl-group">{label}</div>
    {billTemplates.filter((x) => x.kind === kind).map((x) => <button key={x.id} type="button" role="option" data-id={x.id} aria-selected={x.id === value} className={cx('tpl-opt', x.id === active && 'active')} onMouseEnter={() => setActive(x.id)} onClick={() => choose(x.id)}>
      <Swatch id={x.id} /><span className="tpl-opt-name">{x.name}</span><span className="tpl-opt-paper">{x.paper}</span>{x.id === value ? <Check size={14} className="tpl-opt-check" /> : <span className="tpl-opt-check" />}
    </button>)}
  </div>;
  return <div className="tpl-dd" ref={root} onKeyDown={onKey}>
    <button type="button" className={cx('tpl-trigger', open && 'open')} aria-haspopup="listbox" aria-expanded={open} aria-label={`Bill design: ${t.name}`} onClick={() => setOpen(!open)}>
      {t.kind === 'thermal' ? <ScrollText size={15} /> : <Printer size={15} />}<span>{t.name}</span><ChevronDown size={15} className="tpl-chev" />
    </button>
    {open && <div className="tpl-pop" role="listbox" aria-label="Bill designs" ref={list}>
      {group('thermal', 'Thermal receipt')}
      {group('page', 'Full page')}
    </div>}
  </div>;
}
