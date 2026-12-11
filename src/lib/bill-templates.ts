import { fromMinor, minorDigits } from './billing';
import type { Bill, Payment, Settings } from './types';

/**
 * Bill designs. Every design is printed from the same bill data, so switching designs never changes an
 * amount: thermal designs are narrow receipts for 58/80 mm roll printers, full-page designs are A4/A5
 * invoices for laser or inkjet printers. Each one is a complete HTML document with its own @page size,
 * printed through the browser's print dialog.
 */

export type BillTemplateKind = 'thermal' | 'page';
export interface BillTemplate { id: string; name: string; kind: BillTemplateKind; paper: '58mm' | '80mm' | 'A4' | 'A5'; blurb: string }

export const billTemplates: BillTemplate[] = [
  { id: 'thermal-80', name: 'Classic 80 mm', kind: 'thermal', paper: '80mm', blurb: 'Monospaced, the standard POS receipt' },
  { id: 'thermal-80-bold', name: 'Bold 80 mm', kind: 'thermal', paper: '80mm', blurb: 'Large name and a solid total band' },
  { id: 'thermal-58', name: 'Compact 58 mm', kind: 'thermal', paper: '58mm', blurb: 'For small 2-inch printers' },
  { id: 'classic', name: 'Classic Serif', kind: 'page', paper: 'A4', blurb: 'Centred, timeless, black rules' },
  { id: 'modern', name: 'Modern', kind: 'page', paper: 'A4', blurb: 'Clean sans-serif with soft greys' },
  { id: 'forest', name: 'Forest', kind: 'page', paper: 'A4', blurb: 'Deep green header band' },
  { id: 'royal', name: 'Royal', kind: 'page', paper: 'A4', blurb: 'Navy and gold with a double frame' },
  { id: 'terracotta', name: 'Terracotta', kind: 'page', paper: 'A4', blurb: 'Warm clay accents, rounded panels' },
  { id: 'ledger', name: 'Ledger', kind: 'page', paper: 'A4', blurb: 'Full grid, striped rows, tabular figures' },
  { id: 'bistro', name: 'Bistro', kind: 'page', paper: 'A4', blurb: 'Cream paper, italic serif, dotted leaders' },
  { id: 'mono', name: 'Monochrome', kind: 'page', paper: 'A4', blurb: 'Heavy black band, high contrast' },
  { id: 'pastel', name: 'Café Pastel', kind: 'page', paper: 'A4', blurb: 'Mint and rose, friendly and light' },
  { id: 'spice', name: 'Spice Route', kind: 'page', paper: 'A4', blurb: 'Chilli red and saffron stripe' },
  { id: 'gst', name: 'Tax Invoice', kind: 'page', paper: 'A4', blurb: 'Formal boxed invoice with SAC code and signature' },
  { id: 'elegant', name: 'Elegant', kind: 'page', paper: 'A4', blurb: 'Fine frame, spaced capitals, lots of air' },
  { id: 'ocean', name: 'Ocean', kind: 'page', paper: 'A4', blurb: 'Teal side bar' },
  { id: 'charcoal', name: 'Charcoal', kind: 'page', paper: 'A4', blurb: 'Dark header and a shaded totals panel' },
  { id: 'compact-a5', name: 'Compact A5', kind: 'page', paper: 'A5', blurb: 'Half-page invoice' },
];
export const templateOf = (id: string) => billTemplates.find((t) => t.id === id) ?? billTemplates[0];

/** On-screen width of the paper in CSS pixels (96 dpi), used to scale previews. */
export const paperWidth = { '58mm': 219, '80mm': 302, A4: 794, A5: 559 } as const;

export type PrintableBill = Pick<Bill, 'number' | 'issued_at' | 'table_label' | 'customer_name' | 'customer_phone' | 'lines' | 'taxes' | 'subtotal' | 'discount' | 'discount_reason' | 'service_charge' | 'tax' | 'round_off' | 'total' | 'payments' | 'status' | 'created_by_name'> & { guests?: number; order_type?: string };

const methodLabel: Record<Payment['method'], string> = { cash: 'Cash', card: 'Card', upi: 'UPI', other: 'Other' };
const esc = (s: string) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

// ---------------------------------------------------------------- amount in words

const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const below1000 = (n: number): string => {
  const h = Math.floor(n / 100), r = n % 100;
  const rest = r < 20 ? ones[r] : tens[Math.floor(r / 10)] + (r % 10 ? '-' + ones[r % 10] : '');
  return [h ? ones[h] + ' Hundred' : '', rest].filter(Boolean).join(' ');
};
function wholeWords(n: number, indian: boolean): string {
  if (n === 0) return 'Zero';
  const scale: [number, string][] = indian ? [[1e7, 'Crore'], [1e5, 'Lakh'], [1e3, 'Thousand']] : [[1e9, 'Billion'], [1e6, 'Million'], [1e3, 'Thousand']];
  const out: string[] = [];
  for (const [size, word] of scale) if (n >= size) { out.push(wholeWords(Math.floor(n / size), indian) + ' ' + word); n %= size; }
  if (n) out.push(below1000(n));
  return out.join(' ');
}
const unitNames: Record<string, [string, string]> = { INR: ['Rupees', 'Paise'], USD: ['Dollars', 'Cents'], AUD: ['Dollars', 'Cents'], CAD: ['Dollars', 'Cents'], SGD: ['Dollars', 'Cents'], EUR: ['Euros', 'Cents'], GBP: ['Pounds', 'Pence'], AED: ['Dirhams', 'Fils'], BDT: ['Taka', 'Poisha'], NPR: ['Rupees', 'Paisa'], LKR: ['Rupees', 'Cents'] };
/** "Rupees One Thousand Two Hundred Sixty and Fifty Paise Only" */
export function amountInWords(minor: number, currency: string) {
  const digits = minorDigits(currency);
  const whole = Math.floor(Math.abs(minor) / 10 ** digits), fraction = Math.abs(minor) % 10 ** digits;
  const [major, sub] = unitNames[currency] ?? [currency, ''];
  const indian = ['INR', 'NPR', 'BDT', 'LKR'].includes(currency);
  return `${major} ${wholeWords(whole, indian)}${fraction && sub ? ` and ${wholeWords(fraction, indian)} ${sub}` : ''} Only`;
}

// ---------------------------------------------------------------- shared pieces

function context(bill: PrintableBill, settings: Settings, name: string) {
  const fmt = (n: number) => new Intl.NumberFormat(settings.locale, { style: 'currency', currency: settings.currency }).format(fromMinor(n, settings.currency));
  const num = (n: number) => new Intl.NumberFormat(settings.locale, { minimumFractionDigits: minorDigits(settings.currency), maximumFractionDigits: minorDigits(settings.currency) }).format(fromMinor(n, settings.currency));
  const taxOn = settings.tax.enabled !== false;
  const when = new Date(bill.issued_at);
  const date = new Intl.DateTimeFormat(settings.locale, { timeZone: settings.timezone, day: '2-digit', month: 'short', year: 'numeric' }).format(when);
  const time = new Intl.DateTimeFormat(settings.locale, { timeZone: settings.timezone, hour: '2-digit', minute: '2-digit' }).format(when);
  const number = bill.number === 'Preview' ? 'Draft' : bill.number.replace(/-0+(?=\d)/, '-'); // same short form the app shows
  const business = settings.legalName || name;
  const details = [settings.billHeader, settings.address, settings.phone && `Ph: ${settings.phone}`, settings.email].filter(Boolean) as string[];
  const taxId = taxOn && settings.taxId ? `${settings.taxIdLabel}: ${settings.taxId}` : '';
  const title = taxOn && settings.taxId ? 'Tax Invoice' : 'Bill';
  const where = bill.table_label ? `Table ${bill.table_label}` : bill.order_type === 'delivery' ? 'Delivery' : bill.order_type === 'takeaway' ? 'Takeaway' : '';
  const meta: [string, string][] = ([
    ['Bill no', number], ['Date', date], ['Time', time], ['Table', bill.table_label],
    ['Guests', settings.bill?.showGuestCount && bill.guests ? String(bill.guests) : ''],
    ['Guest', [bill.customer_name, bill.customer_phone].filter(Boolean).join(' · ')], ['Served by', bill.created_by_name],
  ] as [string, string][]).filter(([, v]) => v);
  const sums: [string, string, string?][] = [['Subtotal', fmt(bill.subtotal)]];
  if (bill.discount > 0) sums.push([`Discount${bill.discount_reason ? ` (${bill.discount_reason})` : ''}`, '−' + fmt(bill.discount)]);
  if (bill.service_charge > 0) sums.push(['Service charge', fmt(bill.service_charge)]);
  if (taxOn) for (const t of bill.taxes) sums.push([t.name + (settings.tax.mode === 'inclusive' ? ' (incl.)' : ''), fmt(t.amount)]);
  if (bill.round_off !== 0) sums.push(['Round off', (bill.round_off > 0 ? '+' : '−') + fmt(Math.abs(bill.round_off))]);
  const paid = bill.payments.map((p) => `${methodLabel[p.method]} ${fmt(p.amount)}`).join(' · ');
  return { fmt, num, taxOn, date, time, number, business, details, taxId, title, where, meta, sums, paid, words: amountInWords(bill.total, settings.currency), footer: settings.billFooter, void: bill.status === 'void', inclusive: taxOn && settings.tax.mode === 'inclusive' };
}

const doc = (title: string, css: string, body: string) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title><style>
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}html,body{margin:0;padding:0;background:#fff;color:#111}
table{border-collapse:collapse;width:100%}td,th{vertical-align:top}.r{text-align:right;white-space:nowrap}.c{text-align:center}small{display:block}
${css}</style></head><body>${body}</body></html>`;

// ---------------------------------------------------------------- thermal

function thermal(bill: PrintableBill, settings: Settings, name: string, variant: 'classic' | 'bold' | 'compact') {
  const x = context(bill, settings, name);
  const w = variant === 'compact' ? 48 : 72;
  const css = `@page{size:${variant === 'compact' ? '58mm' : '80mm'} auto;margin:0}
body{width:${variant === 'compact' ? 58 : 80}mm;padding:3mm ${variant === 'compact' ? 5 : 4}mm 6mm;font:${variant === 'compact' ? '10.5px/1.35' : '12px/1.4'} ${variant === 'bold' ? "'Helvetica Neue',Arial,sans-serif" : "ui-monospace,'SF Mono',Menlo,Consolas,monospace"}}
.hd{text-align:center;margin-bottom:6px}.hd h1{margin:0 0 3px;font-size:${variant === 'bold' ? '20px' : variant === 'compact' ? '13px' : '15px'};${variant === 'bold' ? 'font-weight:900;letter-spacing:-.02em;text-transform:uppercase' : ''}}
.hd div{font-size:.88em}.ttl{text-align:center;font-weight:700;margin:6px 0 2px;letter-spacing:.12em;text-transform:uppercase;font-size:.85em}
.rule{border:0;border-top:1px ${variant === 'bold' ? 'solid #000' : 'dashed #000'};margin:5px 0}.rule.dbl{border-top:3px double #000}
.meta{display:grid;grid-template-columns:1fr 1fr;gap:1px 8px;font-size:.9em}.meta span:nth-child(even){text-align:right}
th{text-align:left;font-weight:700;padding:2px 0;border-bottom:1px ${variant === 'bold' ? 'solid' : 'dashed'} #000}td{padding:2px 0}td small{font-size:.85em;color:#333}
.q{width:${variant === 'compact' ? 7 : 9}mm;text-align:center}.sum td{padding:1px 0}
.tot td{font-weight:800;font-size:${variant === 'compact' ? '13px' : '15px'};padding:5px ${variant === 'bold' ? '6px' : '0'};${variant === 'bold' ? 'background:#000;color:#fff' : 'border-top:1px dashed #000;border-bottom:1px dashed #000'}}
.ft{text-align:center;margin-top:8px;font-size:.92em}.void{text-align:center;font-size:18px;font-weight:900;border:2px solid #000;margin:8px 0;padding:2px}.words{font-size:.82em;margin-top:4px}`;
  const lines = bill.lines.map((l) => variant === 'compact'
    ? `<tr><td colspan="2">${esc(l.name)}${l.options ? `<small>${esc(l.options)}</small>` : ''}</td></tr><tr><td>&nbsp; ${l.qty} × ${x.num(l.unit_price)}</td><td class="r">${x.num(l.amount)}</td></tr>`
    : `<tr><td>${esc(l.name)}${l.options ? `<small>${esc(l.options)}</small>` : ''}</td><td class="q">${l.qty}</td><td class="r">${x.num(l.amount)}</td></tr>`).join('');
  const cols = variant === 'compact' ? 2 : 3;
  const sumRows = x.sums.map(([k, v]) => `<tr><td colspan="${cols - 1}">${esc(k)}</td><td class="r">${v}</td></tr>`).join('');
  const body = `<div class="hd"><h1>${esc(x.business)}</h1>${x.details.map((d) => `<div>${esc(d)}</div>`).join('')}${x.taxId ? `<div>${esc(x.taxId)}</div>` : ''}</div>
<hr class="rule${variant === 'bold' ? ' dbl' : ''}"><div class="ttl">${x.title}</div>
<div class="meta"><span>${x.number === 'Draft' ? 'Draft' : `No ${esc(x.number)}`}</span><span>${esc(x.date)}</span><span>${esc(x.where)}</span><span>${esc(x.time)}</span>${bill.customer_name ? `<span>${esc(bill.customer_name)}</span><span></span>` : ''}</div><hr class="rule">
<table><thead><tr>${variant === 'compact' ? '<th>Item</th><th class="r">Amt</th>' : '<th>Item</th><th class="q">Qty</th><th class="r">Amount</th>'}</tr></thead><tbody>${lines}</tbody></table><hr class="rule">
<table class="sum">${sumRows}<tr class="tot"><td colspan="${cols - 1}">TOTAL</td><td class="r">${x.fmt(bill.total)}</td></tr></table>
${x.paid ? `<div class="words">Paid: ${esc(x.paid)}</div>` : ''}${variant !== 'compact' && x.taxOn ? `<div class="words">${esc(x.words)}</div>` : ''}
${x.void ? '<div class="void">VOID</div>' : ''}${bill.created_by_name ? `<div class="ft" style="margin-top:4px;font-size:.85em">Served by ${esc(bill.created_by_name)}</div>` : ''}${x.footer ? `<div class="ft">${esc(x.footer)}</div>` : ''}`;
  return doc(`Bill ${x.number}`, css, body);
}

// ---------------------------------------------------------------- full page

interface PageStyle { font: string; head?: string; accent: string; ink?: string; css: string; layout: 'left' | 'center' | 'band' | 'side' | 'formal'; paper?: 'A4' | 'A5' }

const serif = "Georgia,'Times New Roman',serif";
const sans = "'Helvetica Neue',Helvetica,Arial,system-ui,sans-serif";
const book = "'Palatino Linotype',Palatino,'Book Antiqua',Georgia,serif";

const pageStyles: Record<string, PageStyle> = {
  classic: { font: serif, accent: '#111', layout: 'center', css: `
.top{border-bottom:2px solid #111;padding-bottom:14px}.items thead th{border-top:1px solid #111;border-bottom:1px solid #111}.items td{border-bottom:1px solid #ddd}
.sum .tot td{border-top:2px solid #111;border-bottom:2px solid #111}.doc-title{letter-spacing:.3em}` },
  modern: { font: sans, accent: '#111', layout: 'left', css: `
.brand h1{font-weight:800;letter-spacing:-.03em}.doc-title{color:#888;font-weight:600}.items thead th{background:#f3f3f1;color:#555;font-weight:600;text-transform:uppercase;font-size:10px;letter-spacing:.08em}
.items td{border-bottom:1px solid #eee}.sum .tot td{background:#111;color:#fff}.sum .tot td:first-child{border-radius:6px 0 0 6px}.sum .tot td:last-child{border-radius:0 6px 6px 0}` },
  forest: { font: sans, accent: '#254a37', layout: 'band', css: `
.top{background:#254a37;color:#fff}.top .biz,.top .doc-meta dt{color:#c9dcc9}.doc-title{color:#c6e0ae}.items thead th{color:#254a37;border-bottom:2px solid #254a37;text-transform:uppercase;font-size:10px;letter-spacing:.08em}
.items tbody tr:nth-child(even) td{background:#f2f6ef}.sum .tot td{background:#254a37;color:#fff}.notes{border-left:3px solid #c6e0ae}` },
  royal: { font: book, accent: '#1f2a44', layout: 'center', css: `
.inv{border:5px double #b08d3c;padding:30px 34px}.brand h1{color:#1f2a44;font-variant:small-caps;letter-spacing:.06em}.doc-title{color:#b08d3c;letter-spacing:.35em}
.items thead th{background:#1f2a44;color:#f1e4c2;font-variant:small-caps;letter-spacing:.06em}.items td{border-bottom:1px solid #e6dcc4}
.sum .tot td{color:#1f2a44;border-top:2px solid #b08d3c;border-bottom:2px solid #b08d3c}.top{border-bottom:1px solid #b08d3c}` },
  terracotta: { font: sans, accent: '#b4532a', layout: 'left', css: `
.top{background:#fbefe8;border-radius:16px;padding:22px 24px}.brand h1{color:#8f3d1d}.doc-title{color:#b4532a}
.items{border:1px solid #efd5c7;border-radius:14px;overflow:hidden;border-collapse:separate;border-spacing:0}.items thead th{background:#b4532a;color:#fff}.items td{border-bottom:1px solid #f3e1d7}
.sum{border:1px solid #efd5c7;border-radius:14px;border-collapse:separate;overflow:hidden}.sum .tot td{background:#b4532a;color:#fff}` },
  ledger: { font: sans, head: serif, accent: '#22303c', layout: 'left', css: `
.items,.items th,.items td{border:1px solid #9aa5ae}.items thead th{background:#22303c;color:#fff}.items tbody tr:nth-child(odd) td{background:#f4f6f8}
.items td.r,.sum td.r{font-family:ui-monospace,Menlo,Consolas,monospace;font-variant-numeric:tabular-nums}.sum,.sum td{border:1px solid #9aa5ae}.sum .tot td{background:#22303c;color:#fff}` },
  bistro: { font: book, accent: '#5b3a1e', layout: 'center', css: `
html,body,.inv{background:#fbf6ea}.brand h1{font-style:italic;font-size:34px;color:#5b3a1e}.doc-title{font-style:italic;letter-spacing:.1em;color:#8a6a45}
.items thead th{border-bottom:1px solid #5b3a1e;font-style:italic}.items td{border-bottom:1px dotted #b9a27f}.items td.name{background:none}
.sum td{border-bottom:1px dotted #b9a27f}.sum .tot td{font-size:18px;border-bottom:3px double #5b3a1e}.top{border-bottom:1px solid #d7c6a6}` },
  mono: { font: sans, accent: '#000', layout: 'band', css: `
.top{background:#000;color:#fff}.brand h1{font-weight:900;text-transform:uppercase;letter-spacing:-.01em;font-size:32px}.top .biz,.top .doc-meta dt{color:#bbb}.doc-title{color:#fff;border:2px solid #fff;display:inline-block;padding:2px 10px}
.items thead th{border-bottom:3px solid #000;text-transform:uppercase;font-weight:900}.items td{border-bottom:1px solid #000}.sum .tot td{background:#000;color:#fff;font-size:18px;font-weight:900}` },
  pastel: { font: sans, accent: '#2f6b55', layout: 'band', css: `
.top{background:linear-gradient(120deg,#e3f1ea,#fbe6ee);color:#2a3b33;border-radius:0 0 22px 22px}.doc-title{color:#d9779a}.brand h1{color:#2f6b55}
.items thead th{color:#d9779a;border-bottom:2px dashed #f2c2d3}.items td{border-bottom:1px dashed #e3ece7}.sum .tot td{background:#e3f1ea;color:#2f6b55}.sum .tot td:first-child{border-radius:12px 0 0 12px}.sum .tot td:last-child{border-radius:0 12px 12px 0}` },
  spice: { font: sans, head: serif, accent: '#8c1c13', layout: 'left', css: `
.inv{border-top:14px solid #8c1c13;box-shadow:inset 0 6px 0 #e8a33d}.brand h1{color:#8c1c13}.doc-title{color:#e8a33d}
.items thead th{background:#fdf1dc;color:#8c1c13;border-bottom:2px solid #e8a33d}.items td{border-bottom:1px solid #f1e2c8}.sum .tot td{background:#8c1c13;color:#fff}.notes{background:#fdf6ea}` },
  gst: { font: sans, accent: '#111', layout: 'formal', css: `
.inv{border:1.5px solid #111;padding:0}.formal-title{text-align:center;font-weight:800;letter-spacing:.2em;border-bottom:1.5px solid #111;padding:6px;text-transform:uppercase}
.formal-top{display:grid;grid-template-columns:1.3fr 1fr;border-bottom:1.5px solid #111}.formal-top>div{padding:12px 14px}.formal-top>div+div{border-left:1.5px solid #111}
.items th,.items td{border:1px solid #111}.items thead th{background:#eee}.items{border-left:0;border-right:0}.bottom{padding:0;gap:0;border-top:0}.bottom>.notes{padding:12px 14px;border-right:1.5px solid #111;border-radius:0;background:none}
.sum td{border-bottom:1px solid #111;padding:5px 14px}.sum .tot td{background:#eee}.sign{display:flex;justify-content:space-between;padding:26px 14px 10px;border-top:1.5px solid #111}.sign b{display:block;margin-top:34px;border-top:1px solid #111;padding-top:3px}` },
  elegant: { font: book, accent: '#333', layout: 'center', css: `
.inv{outline:1px solid #bbb;outline-offset:-14px;padding:46px 52px}.brand h1{font-weight:400;letter-spacing:.28em;text-transform:uppercase;font-size:24px}.doc-title{letter-spacing:.4em;color:#999;font-weight:400}
.items thead th{font-weight:400;text-transform:uppercase;letter-spacing:.18em;font-size:9.5px;color:#777;border-bottom:1px solid #bbb}.items td{border-bottom:1px solid #eee;padding-top:9px;padding-bottom:9px}
.sum .tot td{letter-spacing:.12em;border-top:1px solid #333}` },
  ocean: { font: sans, accent: '#0f6e7a', layout: 'side', css: `
body{border-left:16px solid #0f6e7a}.brand h1{color:#0f6e7a}.doc-title{color:#4fb3bf}.items thead th{color:#0f6e7a;border-bottom:2px solid #0f6e7a;text-transform:uppercase;font-size:10px;letter-spacing:.08em}
.items td{border-bottom:1px solid #e1eef0}.sum .tot td{background:#0f6e7a;color:#fff}.notes{background:#eef7f8}` },
  charcoal: { font: sans, accent: '#2b2b2b', layout: 'band', css: `
.top{background:#2b2b2b;color:#f4f4f4}.top .biz,.top .doc-meta dt{color:#aaa}.doc-title{color:#f0c36b}.items thead th{background:#f1f1f1;border-bottom:2px solid #2b2b2b}
.items td{border-bottom:1px solid #e6e6e6}.sum{background:#f4f4f4}.sum td{padding:6px 12px}.sum .tot td{background:#2b2b2b;color:#f0c36b;font-size:18px}` },
  'compact-a5': { font: sans, accent: '#254a37', layout: 'left', paper: 'A5', css: `
.inv{padding:22px 24px;font-size:11px}.brand h1{font-size:20px;color:#254a37}.doc-title{font-size:13px;color:#254a37}.items thead th{border-bottom:1.5px solid #254a37;font-size:9.5px;text-transform:uppercase}
.items td{border-bottom:1px solid #eee;padding:5px 6px}.sum td{padding:3px 6px}.sum .tot td{border-top:1.5px solid #254a37;color:#254a37}` },
};

function page(bill: PrintableBill, settings: Settings, name: string, id: string) {
  const st = pageStyles[id] ?? pageStyles.modern;
  const x = context(bill, settings, name);
  const a5 = st.paper === 'A5';
  const showTax = x.taxOn && bill.lines.some((l) => l.tax_rate > 0);
  const showSac = id === 'gst' && x.taxOn;
  const base = `@page{size:${a5 ? 'A5' : 'A4'};margin:${a5 ? '8mm' : '12mm'}}
body{font:${a5 ? '11px' : '12.5px'}/1.5 ${st.font};color:${st.ink ?? '#1a1a1a'}}
.inv{max-width:${a5 ? 559 : 794}px;margin:0 auto;padding:${a5 ? 22 : 40}px ${a5 ? 24 : 44}px}
h1{margin:0;font:700 ${a5 ? 20 : 28}px/1.15 ${st.head ?? st.font}}
.top{display:flex;justify-content:space-between;gap:24px;align-items:flex-start;padding:0 0 18px;margin-bottom:20px}
.brand{min-width:0}.biz{margin-top:6px;font-size:.92em;color:#555;line-height:1.45}.doc{text-align:right;flex:none}
.doc-title{font:700 ${a5 ? 13 : 15}px/1.2 ${st.head ?? st.font};text-transform:uppercase;letter-spacing:.14em;color:${st.accent};margin-bottom:8px}
.doc-meta{display:grid;grid-template-columns:auto auto;gap:2px 12px;margin:0;font-size:.92em}.doc-meta dt{color:#777}.doc-meta dd{margin:0;font-weight:600;text-align:right}
.items th{padding:8px;text-align:left;font-size:.86em}.items th.r{text-align:right}.items th.c,.items td.c{text-align:center}.items td{padding:7px 8px}.items .n{width:28px;color:#888}.items td small{color:#777;font-size:.88em}
.bottom{display:grid;grid-template-columns:1fr ${a5 ? 210 : 280}px;gap:22px;margin-top:18px;align-items:start}
.notes{font-size:.9em;color:#444;padding:12px 14px;border-radius:8px;background:#f7f7f5}.notes p{margin:0 0 6px}.notes b{color:#111}
.sum td{padding:5px 10px}.sum .tot td{font-weight:800;font-size:${a5 ? 14 : 16}px;padding:9px 10px}
.foot{text-align:center;margin-top:28px;color:#555;font-size:.95em}.void{position:fixed;top:40%;left:0;right:0;text-align:center;font:900 90px/1 ${sans};color:#c0392b33;transform:rotate(-18deg);pointer-events:none}
${st.layout === 'center' ? '.top{flex-direction:column;align-items:center;text-align:center}.doc{text-align:center}.doc-meta{grid-template-columns:repeat(4,auto);justify-content:center}.doc-meta dd{text-align:left}' : ''}
${st.layout === 'band' ? `.top{margin:-${a5 ? 22 : 40}px -${a5 ? 24 : 44}px 22px;padding:${a5 ? 22 : 34}px ${a5 ? 24 : 44}px}.biz{color:inherit;opacity:.85}` : ''}
${st.layout === 'side' ? '.inv{padding-left:36px}' : ''}`;
  const head = `<div class="brand"><h1>${esc(x.business)}</h1><div class="biz">${x.details.map(esc).join('<br>')}${x.taxId ? `<br><b>${esc(x.taxId)}</b>` : ''}</div></div>`;
  const meta = `<dl class="doc-meta">${x.meta.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
  const rows = bill.lines.map((l, i) => `<tr><td class="n">${i + 1}</td><td class="name">${esc(l.name)}${l.options ? `<small>${esc(l.options)}</small>` : ''}</td>${showSac ? '<td class="c">996331</td>' : ''}<td class="r">${l.qty}</td><td class="r">${x.num(l.unit_price)}</td>${showTax ? `<td class="r">${l.tax_rate / 100}%</td>` : ''}<td class="r">${x.num(l.amount)}</td></tr>`).join('');
  const table = `<table class="items"><thead><tr><th class="n">#</th><th>Item</th>${showSac ? '<th class="c">SAC</th>' : ''}<th class="r">Qty</th><th class="r">Rate</th>${showTax ? `<th class="r">${esc(settings.tax.label)}</th>` : ''}<th class="r">Amount</th></tr></thead><tbody>${rows}</tbody></table>`;
  const sums = `<table class="sum">${x.sums.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="r">${v}</td></tr>`).join('')}<tr class="tot"><td>Total</td><td class="r">${x.fmt(bill.total)}</td></tr></table>`;
  const notes = `<div class="notes"><p><b>Amount in words:</b> ${esc(x.words)}</p>${x.paid ? `<p><b>Paid:</b> ${esc(x.paid)}</p>` : `<p><b>Status:</b> ${bill.status === 'void' ? 'Void' : 'Payment due'}</p>`}${x.inclusive ? `<p>Prices include ${esc(settings.tax.label)}.</p>` : ''}${!x.taxOn ? '<p>No tax charged.</p>' : ''}</div>`;
  const body = st.layout === 'formal'
    ? `<div class="inv"><div class="formal-title">${x.title}</div><div class="formal-top"><div>${head}</div><div>${meta}</div></div>${table}<div class="bottom">${notes}${sums}</div>
<div class="sign"><span>${esc(x.footer || '')}</span><span style="text-align:right">For ${esc(x.business)}<b>Authorised signatory</b></span></div></div>`
    : `<div class="inv"><header class="top">${head}<div class="doc"><div class="doc-title">${x.title}</div>${meta}</div></header>${table}<div class="bottom">${notes}${sums}</div>${x.footer ? `<p class="foot">${esc(x.footer)}</p>` : ''}</div>`;
  return doc(`${x.title} ${x.number}`, base + st.css, body + (x.void ? '<div class="void">VOID</div>' : ''));
}

/** Full HTML document for one bill in one design. */
export function renderBill(bill: PrintableBill, settings: Settings, name: string, templateId: string) {
  const t = templateOf(templateId);
  if (t.id === 'thermal-80') return thermal(bill, settings, name, 'classic');
  if (t.id === 'thermal-80-bold') return thermal(bill, settings, name, 'bold');
  if (t.id === 'thermal-58') return thermal(bill, settings, name, 'compact');
  return page(bill, settings, name, t.id);
}

/** A believable bill for previews in Settings, using the restaurant's own tax setup. */
export function sampleBill(settings: Settings): PrintableBill {
  const unit = 10 ** minorDigits(settings.currency);
  const rate = settings.tax.enabled === false ? 0 : settings.tax.defaultRate;
  const lines = [['Paneer Tikka', 2, 260, 'Extra mint chutney'], ['Butter Chicken', 1, 340, 'Full'], ['Garlic Naan', 3, 80, ''], ['Fresh Lime Soda', 2, 90, 'Sweet']] as const;
  const bl = lines.map(([n, q, p, o]) => ({ name: n, qty: q, unit_price: p * unit, tax_rate: rate, amount: q * p * unit, options: o || undefined }));
  const subtotal = bl.reduce((s, l) => s + l.amount, 0);
  const inclusive = settings.tax.mode === 'inclusive';
  const tax = rate ? Math.round(inclusive ? subtotal - subtotal / (1 + rate / 10000) : subtotal * rate / 10000) : 0;
  const taxes = !rate ? [] : settings.tax.split
    ? [{ name: `${settings.tax.splitNames[0]} @${rate / 200}%`, rate: rate / 2, amount: Math.floor(tax / 2) }, { name: `${settings.tax.splitNames[1]} @${rate / 200}%`, rate: rate / 2, amount: tax - Math.floor(tax / 2) }]
    : [{ name: `${settings.tax.label} @${rate / 100}%`, rate, amount: tax }];
  const before = subtotal + (inclusive ? 0 : tax);
  const total = settings.roundOff ? Math.round(before / unit) * unit : before;
  return { number: 'A-0142', issued_at: new Date().toISOString(), table_label: 'T4', customer_name: '', customer_phone: '', lines: bl, taxes, subtotal, discount: 0, discount_reason: '', service_charge: 0, tax, round_off: total - before, total, payments: [], status: 'open', created_by_name: 'Ravi', guests: 4, order_type: 'dine_in' };
}

/** Prints a bill through a hidden frame (works with thermal printers set as the default printer). */
export function printBill(html: string) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
  document.body.appendChild(frame);
  const d = frame.contentDocument!;
  d.open(); d.write(html); d.close();
  setTimeout(() => { frame.contentWindow?.focus(); frame.contentWindow?.print(); setTimeout(() => frame.remove(), 1500); }, 200);
}
