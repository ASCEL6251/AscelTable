/**
 * Step-by-step form: one question per screen, progress bar, keyboard shortcuts, a review screen and
 * a loader while sending. Framework-free. Kept identical in ascelstack-web and ascelstack-table.
 *
 * Markup:
 *   <form data-wiz>
 *     <div data-wiz-bar></div> <span data-wiz-count></span>
 *     <section data-step data-label="Your name" [data-min="2"] [data-optional]> …inputs… <p data-wiz-err></p></section>
 *     <section data-step data-review> <div data-wiz-summary></div> <p data-wiz-err></p></section>
 *     <button data-wiz-back> <button data-wiz-next>
 *     <div data-wiz-loader> <span data-wiz-loader-text></span></div>
 *     <div data-wiz-done hidden></div>
 *   </form>
 * Choice inputs (radio/checkbox) sit in <label data-key="A">. A radio choice moves on by itself.
 */
export interface WizardOptions {
  /** Sends the answers. Resolve with anything to show the done screen; throw an Error with a readable message to stay. */
  submit: (data: FormData) => Promise<unknown>;
  /** Lines shown one after another on the loader. */
  loading?: string[];
  /** Shortest time the loader stays up, so it reads as deliberate rather than a flicker. */
  minLoadingMs?: number;
  onDone?: (result: unknown) => void;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function wizard(form: HTMLFormElement, opts: WizardOptions) {
  const steps = [...form.querySelectorAll<HTMLElement>('[data-step]')];
  const bar = form.querySelector<HTMLElement>('[data-wiz-bar]');
  const count = form.querySelector<HTMLElement>('[data-wiz-count]');
  const back = form.querySelector<HTMLButtonElement>('[data-wiz-back]');
  const next = form.querySelector<HTMLButtonElement>('[data-wiz-next]');
  const nextLabel = next?.querySelector<HTMLElement>('[data-wiz-next-label]') ?? next;
  const loader = form.querySelector<HTMLElement>('[data-wiz-loader]');
  const loaderText = form.querySelector<HTMLElement>('[data-wiz-loader-text]');
  const done = form.querySelector<HTMLElement>('[data-wiz-done]');
  const body = form.querySelector<HTMLElement>('[data-wiz-body]');
  let at = 0;
  let sending = false;
  const pad = (n: number) => String(n).padStart(2, '0');

  const fieldsOf = (step: HTMLElement) => [...step.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input:not([type=hidden]), textarea, select')]
    .filter((el) => !el.closest('[aria-hidden="true"]'));

  const setError = (step: HTMLElement, text = '') => {
    const p = step.querySelector<HTMLElement>('[data-wiz-err]');
    if (p) { p.textContent = text; p.hidden = !text; }
    step.classList.toggle('wz-invalid', !!text);
  };

  /** Returns an error message, or '' when the step can be left. */
  const problem = (step: HTMLElement) => {
    if (step.hasAttribute('data-optional') || step.hasAttribute('data-review')) return '';
    const fields = fieldsOf(step);
    const choices = fields.filter((f) => f instanceof HTMLInputElement && (f.type === 'radio' || f.type === 'checkbox')) as HTMLInputElement[];
    if (choices.length && !choices.some((c) => c.checked)) return step.dataset.msg ?? 'Choose at least one option to continue.';
    for (const f of fields) {
      if (f instanceof HTMLInputElement && (f.type === 'radio' || f.type === 'checkbox')) continue;
      const v = f.value.trim();
      const min = Number(f.dataset.min ?? step.dataset.min ?? (f.required ? 1 : 0));
      if (v.length < min) return f.dataset.msg ?? step.dataset.msg ?? (min > 1 ? `Please write at least ${min} characters.` : 'This one is needed to continue.');
      if (v && f instanceof HTMLInputElement && f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return 'That email address doesn’t look right.';
      if (v && f instanceof HTMLInputElement && f.type === 'tel' && !/^[0-9+()\-\s]{6,32}$/.test(v)) return 'Use digits, spaces and + only.';
    }
    return '';
  };

  /** Plain-text answer for the review screen. */
  const answer = (step: HTMLElement) => {
    const parts: string[] = [];
    for (const f of fieldsOf(step)) {
      if (f instanceof HTMLInputElement && (f.type === 'radio' || f.type === 'checkbox')) {
        if (f.checked) parts.push((f.closest('label')?.querySelector('[data-text]') ?? f.closest('label'))?.textContent?.trim() ?? f.value);
      } else if (f.value.trim()) {
        const label = f.closest('label')?.querySelector('[data-text]')?.textContent?.trim();
        parts.push(label && fieldsOf(step).length > 1 ? `${label}: ${f.value.trim()}` : f.value.trim());
      }
    }
    return parts.join(', ');
  };

  const renderSummary = (step: HTMLElement) => {
    const box = step.querySelector<HTMLElement>('[data-wiz-summary]');
    if (!box) return;
    box.innerHTML = steps.filter((s) => !s.hasAttribute('data-review')).map((s) => {
      const k = steps.indexOf(s);
      const a = answer(s);
      return `<div class="wz-row"><span class="wz-row-q">${esc(s.dataset.label ?? '')}</span><span class="wz-row-a${a ? '' : ' wz-empty'}">${esc(a || 'Skipped')}</span><button type="button" class="wz-edit" data-goto="${k}">Edit</button></div>`;
    }).join('');
    box.querySelectorAll<HTMLButtonElement>('[data-goto]').forEach((b) => b.addEventListener('click', () => go(Number(b.dataset.goto))));
  };

  const go = (n: number, focus = true) => {
    const dir = n >= at ? 'f' : 'b';
    at = Math.max(0, Math.min(steps.length - 1, n));
    steps.forEach((s, k) => {
      s.hidden = k !== at;
      s.classList.remove('wz-in-f', 'wz-in-b');
    });
    const step = steps[at];
    void step.offsetWidth;
    step.classList.add(dir === 'f' ? 'wz-in-f' : 'wz-in-b');
    setError(step);
    if (bar) bar.style.transform = `scaleX(${(at + (step.hasAttribute('data-review') ? 1 : 0)) / Math.max(1, steps.length - 1) || 0.02})`;
    if (count) count.textContent = `${pad(at + 1)} / ${pad(steps.length)}`;
    if (back) back.hidden = at === 0;
    const last = at === steps.length - 1;
    if (nextLabel) nextLabel.textContent = last ? (next?.dataset.send ?? 'Send') : step.hasAttribute('data-optional') && !answer(step) ? 'Skip' : 'Continue';
    next?.classList.toggle('wz-send', last);
    if (step.hasAttribute('data-review')) renderSummary(step);
    if (focus) {
      const first = fieldsOf(step).find((f) => !(f instanceof HTMLInputElement && f.type === 'radio' && !f.checked)) ?? step.querySelector<HTMLElement>('h2, h3');
      (first ?? step).focus({ preventScroll: true });
      const top = form.getBoundingClientRect().top;
      if (top < 0 || top > innerHeight * 0.6) form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const forward = async () => {
    if (sending) return;
    const step = steps[at];
    const msg = problem(step);
    if (msg) { setError(step, msg); fieldsOf(step)[0]?.focus(); return; }
    if (at < steps.length - 1) return go(at + 1);
    await send();
  };

  const send = async () => {
    const step = steps[at];
    // Any earlier step that is still incomplete (e.g. after editing) wins.
    const bad = steps.findIndex((s) => problem(s));
    if (bad >= 0) { go(bad); setError(steps[bad], problem(steps[bad])); return; }
    sending = true;
    form.classList.add('wz-busy');
    if (next) next.disabled = true;
    if (back) back.disabled = true;
    if (loader) loader.hidden = false;
    const lines = opts.loading ?? ['Sending…'];
    let li = 0;
    if (loaderText) loaderText.textContent = lines[0];
    const timer = setInterval(() => { li = Math.min(li + 1, lines.length - 1); if (loaderText) loaderText.textContent = lines[li]; }, 850);
    try {
      const [result] = await Promise.all([opts.submit(new FormData(form)), wait(opts.minLoadingMs ?? 1800)]);
      clearInterval(timer);
      if (loader) loader.hidden = true;
      if (body) body.hidden = true;
      if (done) done.hidden = false;
      form.classList.add('wz-complete');
      opts.onDone?.(result);
      done?.querySelector<HTMLElement>('h2, h3')?.focus();
    } catch (err) {
      clearInterval(timer);
      if (loader) loader.hidden = true;
      setError(step, err instanceof Error && err.message ? err.message : 'We could not send this. Please try again.');
    } finally {
      sending = false;
      form.classList.remove('wz-busy');
      if (next) next.disabled = false;
      if (back) back.disabled = false;
    }
  };

  next?.addEventListener('click', (e) => { e.preventDefault(); void forward(); });
  back?.addEventListener('click', (e) => { e.preventDefault(); if (!sending) go(at - 1); });
  form.addEventListener('submit', (e) => { e.preventDefault(); void forward(); });

  form.addEventListener('input', () => {
    const step = steps[at];
    if (step.classList.contains('wz-invalid') && !problem(step)) setError(step);
    if (nextLabel && at < steps.length - 1) nextLabel.textContent = step.hasAttribute('data-optional') && !answer(step) ? 'Skip' : 'Continue';
  });

  // A single choice moves on by itself, like answering out loud.
  form.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.type === 'radio' && steps[at].contains(t) && !sending) setTimeout(() => { if (steps[at].contains(t)) void forward(); }, 320);
  });

  // Another dialog on top (cookie notice, menu) keeps its own keys.
  const modalOpen = () => [...document.querySelectorAll<HTMLElement>('dialog[open], [role="dialog"], [aria-modal="true"]')].some((d) => {
    const st = getComputedStyle(d);
    const r = d.getBoundingClientRect();
    return st.display !== 'none' && st.visibility !== 'hidden' && Number(st.opacity) > 0.1 && r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
  });
  const onScreen = () => { const r = form.getBoundingClientRect(); return r.bottom > 80 && r.top < innerHeight - 80 && !form.classList.contains('wz-complete'); };
  document.addEventListener('keydown', (e) => {
    if (sending || e.defaultPrevented) return;
    const t = e.target as HTMLElement;
    // Inside the form, or nothing in particular focused while the form is on screen.
    if (!form.contains(t) && !(t === document.body && onScreen())) return;
    if (!form.contains(t) && modalOpen()) return;
    if (e.key === 'Enter') {
      if (t instanceof HTMLTextAreaElement && !(e.metaKey || e.ctrlKey)) return;
      if (t instanceof HTMLButtonElement || t instanceof HTMLAnchorElement) return;
      e.preventDefault();
      void forward();
      return;
    }
    // Letter shortcuts on choice steps, when not typing.
    if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey && !(t instanceof HTMLTextAreaElement) && !(t instanceof HTMLInputElement && !['radio', 'checkbox'].includes(t.type))) {
      const opt = steps[at].querySelector<HTMLLabelElement>(`label[data-key="${CSS.escape(e.key.toUpperCase())}"]`);
      const input = opt?.querySelector('input');
      if (input) {
        e.preventDefault();
        input.checked = input.type === 'radio' ? true : !input.checked;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        input.focus();
      }
    }
  });

  const reset = () => {
    form.reset();
    form.classList.remove('wz-complete');
    if (done) done.hidden = true;
    if (body) body.hidden = false;
    go(0);
  };

  go(0, false);
  return { go, reset };
}
