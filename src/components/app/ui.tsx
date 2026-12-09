import { useEffect, useId, useRef, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from 'react';
import { X, Loader2 } from 'lucide-react';
import { money } from '../../lib/billing';
import { settingsOf, useData } from '../../client/store';

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

type Variant = 'primary' | 'ghost' | 'soft' | 'danger' | 'quiet' | 'accent';
export function Btn({ variant = 'soft', size, busy, className, children, ...props }: ComponentProps<'button'> & { variant?: Variant; size?: 'sm' | 'lg'; busy?: boolean }) {
  return <button type="button" className={cx('btn', 'btn-' + variant, size && 'btn-' + size, className)} disabled={busy || props.disabled} {...props}>
    {busy && <Loader2 className="spin" size={16} />}{children}
  </button>;
}

export function Modal({ title, subtitle, onClose, children, wide, footer, className }: { title: ReactNode; subtitle?: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean | 'xl'; footer?: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current; if (!d) return;
    if (!d.open) d.showModal();
    const cancel = (e: Event) => { e.preventDefault(); onClose(); };
    d.addEventListener('cancel', cancel);
    return () => d.removeEventListener('cancel', cancel);
  }, [onClose]);
  return <dialog ref={ref} className={cx('modal', wide === 'xl' ? 'modal-xl' : wide && 'modal-wide', className)} aria-labelledby={id} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="modal-body">
      <header className="modal-head"><div><h2 id={id}>{title}</h2>{subtitle && <p>{subtitle}</p>}</div><button className="icon-btn" aria-label="Close" onClick={onClose}><X size={18} /></button></header>
      <div className="modal-content">{children}</div>
      {footer && <footer className="modal-foot">{footer}</footer>}
    </div>
  </dialog>;
}

export function Field({ label, hint, children, error }: { label: string; hint?: ReactNode; children: ReactNode; error?: string }) {
  return <label className="field"><span className="field-label">{label}</span>{children}{error ? <span className="field-error">{error}</span> : hint && <span className="field-hint">{hint}</span>}</label>;
}

export function Toggle({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: ReactNode; disabled?: boolean }) {
  return <label className={cx('toggle-row', disabled && 'disabled')}>
    <span><strong>{label}</strong>{hint && <small>{hint}</small>}</span>
    <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    <i aria-hidden="true" />
  </label>;
}

export function Segmented<T extends string>({ value, options, onChange, size }: { value: T; options: [T, ReactNode][]; onChange: (v: T) => void; size?: 'sm' }) {
  return <div className={cx('segmented', size && 'segmented-sm')} role="radiogroup">
    {options.map(([v, label]) => <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>{label}</button>)}
  </div>;
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return <div className="empty">{icon}<h3>{title}</h3>{children && <div className="empty-body">{children}</div>}</div>;
}

export function useMoney() {
  const settings = useData(settingsOf);
  return (amount: number) => money(amount, settings.currency, settings.locale);
}

// ---------------------------------------------------------------- toasts

type Toast = { id: number; text: string; tone: 'ok' | 'error' | 'info' };
let toasts: Toast[] = [];
const toastListeners = new Set<() => void>();
export function toast(text: string, tone: Toast['tone'] = 'ok') {
  const id = Date.now() + Math.random();
  toasts = [...toasts, { id, text, tone }].slice(-4);
  toastListeners.forEach((l) => l());
  setTimeout(() => { toasts = toasts.filter((t) => t.id !== id); toastListeners.forEach((l) => l()); }, tone === 'error' ? 6000 : 3200);
}
export function Toasts() {
  const list = useSyncExternalStore((l) => { toastListeners.add(l); return () => toastListeners.delete(l); }, () => toasts, () => toasts);
  return <div className="toasts" role="status" aria-live="polite">{list.map((t) => <div key={t.id} className={'toast toast-' + t.tone}>{t.text}</div>)}</div>;
}

/** Runs an async action with busy state and error toast. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const run = async <T,>(fn: () => Promise<T>, ok?: string): Promise<T | undefined> => {
    setBusy(true);
    try { const r = await fn(); if (ok) toast(ok); return r; }
    catch (e) { toast((e as Error).message || 'Something went wrong.', 'error'); return undefined; }
    finally { setBusy(false); }
  };
  return [busy, run] as const;
}

export function Confirm({ title, body, confirm, danger, onConfirm, onClose, reason }: { title: string; body?: ReactNode; confirm: string; danger?: boolean; reason?: string; onConfirm: (reason: string) => void | Promise<void>; onClose: () => void }) {
  const [text, setText] = useState('');
  const [busy, run] = useAction();
  return <Modal title={title} onClose={onClose} footer={<>
    <Btn variant="ghost" onClick={onClose}>Back</Btn>
    <Btn variant={danger ? 'danger' : 'primary'} busy={busy} disabled={!!reason && text.trim().length < 3} onClick={() => run(async () => { await onConfirm(text.trim()); onClose(); })}>{confirm}</Btn>
  </>}>
    {body && <div className="confirm-body">{body}</div>}
    {reason && <Field label={reason}><input autoFocus value={text} maxLength={200} onChange={(e) => setText(e.target.value)} placeholder="Required" /></Field>}
  </Modal>;
}

export function Elapsed({ since, warnAfter = 15 }: { since: string | null; warnAfter?: number }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 15_000); return () => clearInterval(t); }, []);
  if (!since) return null;
  const mins = Math.max(0, Math.floor((Date.now() - Date.parse(since)) / 60_000));
  const label = mins < 60 ? `${mins}m` : `${Math.floor(mins / 60)}h ${mins % 60}m`;
  return <span className={cx('elapsed', mins >= warnAfter && 'late', mins >= warnAfter * 2 && 'very-late')}>{label}</span>;
}

export const timeOf = (iso: string | null, tz?: string) => iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: tz }) : '';
export const dateTimeOf = (iso: string | null, tz?: string) => iso ? new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: tz }) : '';
