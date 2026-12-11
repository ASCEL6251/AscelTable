import type { BillLine, OrderItem, Settings, TaxLine } from './types';

const formatters = new Map<string, Intl.NumberFormat>();
export function money(amount: number, currency = 'INR', locale = 'en-IN') {
  const key = currency + locale;
  let f = formatters.get(key);
  if (!f) { f = new Intl.NumberFormat(locale, { style: 'currency', currency }); formatters.set(key, f); }
  const digits = f.resolvedOptions().maximumFractionDigits ?? 2;
  return f.format(amount / 10 ** digits);
}
export function minorDigits(currency = 'INR') {
  return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
}
/** Converts a typed amount ("120.50") to minor units. */
export function toMinor(value: string | number, currency = 'INR') {
  const n = typeof value === 'number' ? value : Number(String(value).replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 10 ** minorDigits(currency)) : 0;
}
export function fromMinor(value: number, currency = 'INR') {
  return value / 10 ** minorDigits(currency);
}

export interface BillInput { discount: { kind: 'amount' | 'percent'; value: number }; serviceCharge?: number }
export interface BillTotals { lines: BillLine[]; taxes: TaxLine[]; subtotal: number; discount: number; service_charge: number; tax: number; round_off: number; total: number }

export const lineTotal = (i: Pick<OrderItem, 'qty' | 'unit_price'>) => i.qty * i.unit_price;

/**
 * Computes a bill from the live (non-void) items of an order.
 * Exclusive tax: tax is added on top of the discounted base. Inclusive: prices already contain tax.
 * Discount is spread over lines in proportion to their amount before tax is calculated, so tax is
 * charged on what the guest actually pays. Service charge is taxed at the default rate.
 */
export function computeBill(items: OrderItem[], settings: Settings, input: BillInput): BillTotals {
  const live = items.filter((i) => i.status !== 'void' && !i.deleted);
  const merged = new Map<string, BillLine>();
  for (const i of live) {
    const opts = i.options.map((o) => o.name).join(', ');
    const key = [i.name, i.unit_price, i.tax_rate, opts].join('|');
    const line = merged.get(key) ?? { name: i.name, qty: 0, unit_price: i.unit_price, tax_rate: i.tax_rate, amount: 0, options: opts || undefined };
    line.qty += i.qty; line.amount += lineTotal(i);
    merged.set(key, line);
  }
  const lines = [...merged.values()];
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const rawDiscount = input.discount.kind === 'percent'
    ? Math.round(subtotal * Math.min(Math.max(input.discount.value, 0), 100) / 100)
    : Math.round(input.discount.value);
  const discount = Math.min(Math.max(rawDiscount, 0), subtotal);
  const ratio = subtotal > 0 ? (subtotal - discount) / subtotal : 0;
  const scRate = input.serviceCharge ?? settings.serviceCharge;
  const afterDiscount = subtotal - discount;
  const inclusive = settings.tax.enabled !== false && settings.tax.mode === 'inclusive';
  const service_charge = Math.round(afterDiscount * scRate / 10000);

  const byRate = new Map<number, number>();
  for (const l of lines) byRate.set(l.tax_rate, (byRate.get(l.tax_rate) ?? 0) + l.amount * ratio);
  if (service_charge > 0) byRate.set(settings.tax.defaultRate, (byRate.get(settings.tax.defaultRate) ?? 0) + service_charge);

  const taxes: TaxLine[] = [];
  let tax = 0;
  for (const [rate, base] of [...byRate.entries()].sort((a, b) => a[0] - b[0])) {
    if (rate <= 0 || base <= 0 || settings.tax.enabled === false) continue;
    const amount = inclusive ? Math.round(base - base / (1 + rate / 10000)) : Math.round(base * rate / 10000);
    tax += amount;
    if (settings.tax.split) {
      const half = Math.floor(amount / 2);
      taxes.push({ name: `${settings.tax.splitNames[0]} @${rate / 200}%`, rate: rate / 2, amount: half });
      taxes.push({ name: `${settings.tax.splitNames[1]} @${rate / 200}%`, rate: rate / 2, amount: amount - half });
    } else {
      taxes.push({ name: `${settings.tax.label} @${rate / 100}%`, rate, amount });
    }
  }
  const beforeRound = afterDiscount + service_charge + (inclusive ? 0 : tax);
  const unit = 10 ** minorDigits(settings.currency);
  const rounded = settings.roundOff ? Math.round(beforeRound / unit) * unit : beforeRound;
  return { lines, taxes, subtotal, discount, service_charge, tax, round_off: rounded - beforeRound, total: Math.max(rounded, 0) };
}

export const paidAmount = (payments: { amount: number }[]) => payments.reduce((s, p) => s + p.amount, 0);
