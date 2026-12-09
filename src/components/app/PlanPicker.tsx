import { useState } from 'react';
import { Check, Sparkles } from 'lucide-react';
import { api } from '../../client/api';
import { Btn, cx, useAction } from './ui';

export interface Subscription { plan: string; status: string; interval?: 'month' | 'year'; amount?: number; current_period_end?: string | null; active: boolean }

const MONTHLY = 699;
const YEARLY = 8000;
const SAVING = MONTHLY * 12 - YEARLY; // ₹388 a year

const features = [
  'Unlimited tables, menus and staff',
  'Waiter, kitchen display and cashier devices',
  'Offline billing that syncs when back online',
  'GST bills, split payments and daily reports',
  'Dynamic table QR codes',
  'Priority support',
];

/** Shown to the owner after sign-in until AscelTable Pro is active. */
export default function PlanPicker({ rid, restaurantName, renewal, onDone }: { rid: string; restaurantName: string; renewal?: boolean; onDone: (s: Subscription) => void }) {
  const [interval, setPeriod] = useState<'month' | 'year'>('year');
  const [busy, run] = useAction();
  const subscribe = () => run(async () => onDone(await api<Subscription>(`/restaurants/${rid}/subscribe`, { method: 'POST', auth: 'clerk', body: { interval } })), 'AscelTable Pro is active');
  const inr = (n: number) => '₹' + n.toLocaleString('en-IN');
  return <div className="plan-screen">
    <div className="plan-card" role="dialog" aria-modal="true" aria-labelledby="plan-title">
      <div className="plan-head">
        <span className="plan-badge"><Sparkles size={14} /> AscelTable Pro</span>
        <h1 id="plan-title">{renewal ? 'Renew your plan' : 'Choose your plan'}</h1>
        <p className="muted">{renewal ? `The plan for ${restaurantName} has ended.` : `One plan with everything ${restaurantName} needs.`} Cancel any time.</p>
      </div>
      <div className="plan-options" role="radiogroup" aria-label="Billing period">
        <button role="radio" aria-checked={interval === 'month'} className={cx('plan-opt', interval === 'month' && 'on')} onClick={() => setPeriod('month')}>
          <span className="plan-name">Monthly</span>
          <span className="plan-price"><b>{inr(MONTHLY)}</b>/month</span>
          <small>Billed every month</small>
        </button>
        <button role="radio" aria-checked={interval === 'year'} className={cx('plan-opt', interval === 'year' && 'on')} onClick={() => setPeriod('year')}>
          <span className="plan-save">Save {inr(SAVING)}</span>
          <span className="plan-name">Yearly</span>
          <span className="plan-price"><b>{inr(YEARLY)}</b>/year</span>
          <small><s>{inr(MONTHLY * 12)}</s> · about {inr(Math.round(YEARLY / 12))}/month</small>
        </button>
      </div>
      <ul className="plan-features">{features.map((f) => <li key={f}><Check size={16} />{f}</li>)}</ul>
      <Btn variant="primary" size="lg" busy={busy} onClick={subscribe}>
        Activate Pro · {interval === 'year' ? `${inr(YEARLY)}/year` : `${inr(MONTHLY)}/month`}
      </Btn>
      <p className="plan-note muted small">Prices include all features. Online payment is coming soon; activation is instant for now.</p>
    </div>
  </div>;
}
