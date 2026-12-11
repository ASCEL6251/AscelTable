import { useMemo, useRef, useState } from 'react';
import { Check, GripVertical, ImageOff, ImagePlus, Pencil, Plus, Search, Trash2, Upload, UtensilsCrossed } from 'lucide-react';
import { DISH_PHOTOS, photoFor, photoUrl, validPhoto } from '../../lib/dish-photos';
import { saveRow, saveRows } from '../../client/actions';
import { isDemo, savedDevice, uploadDishPhoto } from '../../client/api';
import { live, settingsOf, sortBy, uid, useData } from '../../client/store';
import { fromMinor, toMinor } from '../../lib/billing';
import type { Category, Item, ItemOption } from '../../lib/types';
import { Btn, Confirm, cx, Empty, Field, Modal, toast, useAction, useMoney } from './ui';

export default function MenuManager() {
  const categories = useData((s) => sortBy(live(s.category), (c) => c.position));
  const items = useData((s) => live(s.item));
  const fmt = useMoney();
  const [cat, setCat] = useState<string>('all');
  const [q, setQ] = useState('');
  const [editItem, setEditItem] = useState<Partial<Item> | null>(null);
  const [editCat, setEditCat] = useState<Partial<Category> | null>(null);
  const [del, setDel] = useState<Category | null>(null);
  const shown = useMemo(() => sortBy(items.filter((i) => (cat === 'all' || i.category_id === cat) && i.name.toLowerCase().includes(q.toLowerCase())), (i) => (categories.findIndex((c) => c.id === i.category_id) + 1) * 10000 + i.position), [items, cat, q, categories]);

  return <div className="view">
    <header className="view-head">
      <div><h1>Menu</h1><p className="muted">{items.length} dishes in {categories.length} categories. Changes reach every device instantly.</p></div>
      <div className="head-actions">
        <Btn onClick={() => setEditCat({})}><Plus size={16} /> Category</Btn>
        <Btn variant="primary" disabled={!categories.length} onClick={() => setEditItem({ category_id: cat !== 'all' ? cat : categories[0]?.id })}><Plus size={16} /> Dish</Btn>
      </div>
    </header>
    <div className="menu-admin">
      <aside className="cat-list">
        <button className={cx('cat', cat === 'all' && 'on')} onClick={() => setCat('all')}>All dishes <small>{items.length}</small></button>
        {categories.map((c, idx) => <div key={c.id} className={cx('cat', cat === c.id && 'on')}>
          <button className="cat-name" onClick={() => setCat(c.id)}><GripVertical size={14} className="muted" />{c.name}<small>{items.filter((i) => i.category_id === c.id).length}</small></button>
          <span className="cat-tools">
            <button className="icon-btn sm" aria-label="Move up" disabled={idx === 0} onClick={() => void saveRows([['category', { id: c.id, position: categories[idx - 1].position }], ['category', { id: categories[idx - 1].id, position: c.position === categories[idx - 1].position ? c.position + 1 : c.position }]])}>↑</button>
            <button className="icon-btn sm" aria-label="Edit" onClick={() => setEditCat(c)}><Pencil size={13} /></button>
            <button className="icon-btn sm" aria-label="Delete" onClick={() => setDel(c)}><Trash2 size={13} /></button>
          </span>
        </div>)}
      </aside>
      <section>
        <label className="menu-search"><Search size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search dishes" /></label>
        {!categories.length ? <Empty icon={<UtensilsCrossed size={28} />} title="Start with a category"><Btn variant="primary" onClick={() => setEditCat({})}>Add category</Btn></Empty>
          : !shown.length ? <Empty title="No dishes here yet" /> :
          <table className="data-table">
            <thead><tr><th>Dish</th><th>Category</th><th className="r">Price</th><th>Tax</th><th>Available</th><th /></tr></thead>
            <tbody>{shown.map((i) => <tr key={i.id}>
              <td><span className={cx('diet', i.diet && 'diet-' + i.diet)} /> <b>{i.name}</b>{i.short_code && <small className="muted"> · {i.short_code}</small>}{i.options.length > 0 && <small className="muted"> · {i.options.length} options</small>}</td>
              <td>{categories.find((c) => c.id === i.category_id)?.name}</td>
              <td className="r">{fmt(i.price)}</td><td>{i.tax_rate / 100}%</td>
              <td><button className={cx('pill-toggle', i.available ? 'on' : 'off')} onClick={() => void saveRow('item', { id: i.id, available: !i.available })}>{i.available ? 'Yes' : 'Sold out'}</button></td>
              <td className="r"><button className="icon-btn sm" aria-label="Edit" onClick={() => setEditItem(i)}><Pencil size={14} /></button></td>
            </tr>)}</tbody>
          </table>}
      </section>
    </div>
    {editItem && <ItemEditor item={editItem} categories={categories} onClose={() => setEditItem(null)} />}
    {editCat && <CategoryEditor category={editCat} count={categories.length} onClose={() => setEditCat(null)} />}
    {del && <Confirm danger title={`Delete ${del.name}?`} confirm="Delete" body={<p>{items.filter((i) => i.category_id === del.id).length} dishes in it will be deleted too. Past bills keep their lines.</p>} onClose={() => setDel(null)}
      onConfirm={() => saveRows([['category', { id: del.id, deleted: true }], ...items.filter((i) => i.category_id === del.id).map((i) => ['item', { id: i.id, deleted: true }] as ['item', { id: string; deleted: boolean }])])} />}
  </div>;
}

function CategoryEditor({ category, count, onClose }: { category: Partial<Category>; count: number; onClose: () => void }) {
  const settings = useData(settingsOf);
  const [name, setName] = useState(category.name ?? '');
  const [station, setStation] = useState(category.station ?? settings.kitchenStations[0] ?? 'kitchen');
  const [busy, run] = useAction();
  const save = () => run(async () => {
    await saveRow('category', category.id ? { id: category.id, name: name.trim(), station } : { id: uid(), name: name.trim(), station, position: count, color: '', deleted: false });
    onClose();
  }, 'Saved');
  return <Modal title={category.id ? 'Edit category' : 'New category'} onClose={onClose} footer={<Btn variant="primary" busy={busy} disabled={!name.trim()} onClick={save}>Save</Btn>}>
    <Field label="Name"><input autoFocus value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. Starters" /></Field>
    {settings.kitchenStations.length > 1 && <Field label="Kitchen station" hint="Where KOT lines of this category are prepared"><select value={station} onChange={(e) => setStation(e.target.value)}>{settings.kitchenStations.map((s) => <option key={s}>{s}</option>)}</select></Field>}
  </Modal>;
}

function ItemEditor({ item, categories, onClose }: { item: Partial<Item>; categories: Category[]; onClose: () => void }) {
  const settings = useData(settingsOf);
  const [form, setForm] = useState({
    name: item.name ?? '', short_code: item.short_code ?? '', description: item.description ?? '',
    price: item.price !== undefined ? String(fromMinor(item.price, settings.currency)) : '',
    tax_rate: String((item.tax_rate ?? settings.tax.defaultRate) / 100), diet: item.diet ?? '', category_id: item.category_id ?? categories[0]?.id ?? '',
    station: item.station ?? '', available: item.available ?? true,
  });
  const [options, setOptions] = useState<ItemOption[]>(item.options ?? []);
  const [image, setImage] = useState(item.image ?? '');
  const [picking, setPicking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try { setImage(await uploadDishPhoto(file, savedDevice()?.restaurant_id ?? '')); setPicking(false); toast('Photo added'); }
    catch (e) { toast(e instanceof Error ? e.message : 'The upload failed.', 'error'); }
    finally { setUploading(false); if (fileInput.current) fileInput.current.value = ''; }
  };
  const [busy, run] = useAction();
  const set = (k: keyof typeof form, v: string | boolean) => setForm((f) => ({ ...f, [k]: v }));
  const save = () => run(async () => {
    if (!form.name.trim()) throw new Error('Enter a name.');
    if (!form.price || toMinor(form.price, settings.currency) < 0) throw new Error('Enter a price.');
    if (!validPhoto(image.trim(), savedDevice()?.restaurant_id, isDemo())) throw new Error('Upload a photo or choose one from the list.');
    const row = {
      name: form.name.trim(), short_code: form.short_code.trim(), description: form.description.trim(), price: toMinor(form.price, settings.currency),
      tax_rate: Math.round(Number(form.tax_rate || 0) * 100), diet: form.diet, category_id: form.category_id, station: form.station, available: form.available,
      image: image.trim(),
      options: options.filter((o) => o.name.trim()).map((o) => ({ ...o, name: o.name.trim(), group: o.group.trim() || 'Extras' })),
    };
    await saveRow('item', item.id ? { id: item.id, ...row } : { id: uid(), ...row, position: Date.now() % 1_000_000, deleted: false });
    onClose();
  }, 'Dish saved');
  return <Modal wide title={item.id ? `Edit ${item.name}` : 'New dish'} onClose={onClose} footer={<>
    {item.id && <Btn variant="danger" onClick={() => run(async () => { await saveRow('item', { id: item.id!, deleted: true }); onClose(); }, 'Dish deleted')}><Trash2 size={15} /> Delete</Btn>}
    <span className="grow" />
    <Btn variant="ghost" onClick={onClose}>Cancel</Btn><Btn variant="primary" busy={busy} onClick={save}>Save dish</Btn>
  </>}>
    <div className="form-grid">
      <Field label="Name"><input autoFocus value={form.name} maxLength={100} onChange={(e) => set('name', e.target.value)} /></Field>
      <Field label={`Price (${settings.currency})`}><input inputMode="decimal" value={form.price} onChange={(e) => set('price', e.target.value.replace(/[^0-9.]/g, ''))} /></Field>
      <Field label="Category"><select value={form.category_id} onChange={(e) => set('category_id', e.target.value)}>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label={`${settings.tax.label} rate %`}><select value={form.tax_rate} onChange={(e) => set('tax_rate', e.target.value)}>{['0', '5', '12', '18', '28', ...(['0', '5', '12', '18', '28'].includes(form.tax_rate) ? [] : [form.tax_rate])].map((r) => <option key={r} value={r}>{r}%</option>)}</select></Field>
      <Field label="Food type"><select value={form.diet} onChange={(e) => set('diet', e.target.value)}><option value="">Not shown</option><option value="veg">Veg</option><option value="nonveg">Non-veg</option><option value="egg">Contains egg</option><option value="vegan">Vegan</option></select></Field>
      <Field label="Short code" hint="Type it in search for speed"><input value={form.short_code} maxLength={12} onChange={(e) => set('short_code', e.target.value.toUpperCase())} /></Field>
    </div>
    <Field label="Description" hint="Optional"><input value={form.description} maxLength={400} onChange={(e) => set('description', e.target.value)} /></Field>
    <fieldset className="box dish-photo">
      <legend>Photo</legend>
      <div className="dp-row">
        <div className={cx('dp-preview', uploading && 'sk')}>{uploading ? null : image ? <img src={image} alt="" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} onLoad={(e) => { e.currentTarget.style.visibility = ''; }} /> : <ImageOff size={22} />}</div>
        <div className="dp-body">
          <p className="muted small">Guests see this on the QR menu. Upload your own photo, or pick a free one.</p>
          <div className="dp-actions">
            <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => void upload(e.target.files?.[0])} />
            <Btn size="sm" variant="primary" busy={uploading} onClick={() => fileInput.current?.click()}><Upload size={14} /> {uploading ? 'Uploading…' : 'Upload photo'}</Btn>
            <Btn size="sm" onClick={() => setPicking(!picking)}><ImagePlus size={14} /> {picking ? 'Hide free photos' : 'Free photos'}</Btn>
            {!image && photoFor(form.name) && <Btn size="sm" variant="ghost" onClick={() => setImage(photoFor(form.name))}>Use photo for “{form.name.trim()}”</Btn>}
            {image && <Btn size="sm" variant="ghost" onClick={() => setImage('')}>Remove</Btn>}
          </div>
        </div>
      </div>
      {picking && <div className="dp-grid" role="listbox" aria-label="Free dish photos">
        {DISH_PHOTOS.map(([slug, name]) => { const url = photoUrl(slug); return <button key={slug} type="button" role="option" aria-selected={image === url} className={cx('dp-pick', image === url && 'on')} onClick={() => { setImage(url); setPicking(false); }}>
          <img src={url} alt="" loading="lazy" /><span>{name}</span>{image === url && <i><Check size={13} /></i>}
        </button>; })}
      </div>}
      <p className="muted small">Free photos from Wikimedia Commons · <a href="/menu/credits.html" target="_blank" rel="noopener">credits</a></p>
    </fieldset>
    <fieldset className="box">
      <legend>Options & add-ons</legend>
      <p className="muted small">Group name “Size” or “Portion” makes guests pick one. Other groups allow several.</p>
      {options.map((o, i) => <div key={o.id} className="opt-row">
        <input value={o.group} placeholder="Group (e.g. Size)" onChange={(e) => setOptions(options.map((x, j) => j === i ? { ...x, group: e.target.value } : x))} />
        <input value={o.name} placeholder="Name (e.g. Large)" onChange={(e) => setOptions(options.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
        <input className="num" inputMode="decimal" value={String(fromMinor(o.price, settings.currency))} onChange={(e) => setOptions(options.map((x, j) => j === i ? { ...x, price: toMinor(e.target.value, settings.currency) } : x))} aria-label="Extra price" />
        <button className="icon-btn sm" aria-label="Remove" onClick={() => setOptions(options.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
      </div>)}
      <Btn size="sm" onClick={() => options.length < 30 ? setOptions([...options, { id: uid(), group: options.at(-1)?.group ?? 'Extras', name: '', price: 0 }]) : toast('Up to 30 options', 'info')}><Plus size={14} /> Add option</Btn>
    </fieldset>
  </Modal>;
}
