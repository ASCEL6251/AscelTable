/**
 * Contact page: the enquiry form opens first, in a popup.
 * The visitor answers it step by step, or presses "Skip for now" and the very same
 * form (with anything already typed) goes back into the page, next to the email,
 * phone and office details.
 *
 * Markup: a [data-cpop] overlay holding [data-cpop-slot] and [data-cpop-skip] buttons.
 */
export function contactPopup(form: HTMLElement) {
  const pop = document.querySelector<HTMLElement>('[data-cpop]');
  const slot = pop?.querySelector<HTMLElement>('[data-cpop-slot]');
  if (!pop || !slot || !form.parentElement) return;

  const home = document.createComment('contact-form');
  form.parentElement.insertBefore(home, form);
  const skipLabel = pop.querySelector<HTMLElement>('[data-cpop-skip-label]');
  const root = document.documentElement;
  let lastFocus: HTMLElement | null = null;

  const focusables = () =>
    [...pop.querySelectorAll<HTMLElement>('a[href], button, input, textarea, select, [tabindex]:not([tabindex="-1"])')].filter(
      (el) => !el.hasAttribute('disabled') && el.tabIndex >= 0 && el.offsetParent !== null && !el.closest('[aria-hidden="true"]'),
    );

  const currentQuestion = () =>
    form.querySelector<HTMLElement>('[data-step]:not([hidden]) [tabindex="-1"], [data-step]:not([hidden]) input, [data-step]:not([hidden]) textarea');

  // Focus can fall back to <body> (e.g. after the cookie notice is answered). Hand the key
  // to the current question so Enter and the letter shortcuts keep working in the popup.
  const onKeyCapture = (e: KeyboardEvent) => {
    if (pop.hidden || document.activeElement !== document.body || ['Tab', 'Escape'].includes(e.key) || e.metaKey || e.altKey) return;
    const q = currentQuestion();
    if (!q) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    q.focus({ preventScroll: true });
    q.dispatchEvent(new KeyboardEvent('keydown', { key: e.key, code: e.code, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, bubbles: true, cancelable: true }));
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key !== 'Tab') return;
    const f = focusables();
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  const open = () => {
    lastFocus = document.activeElement as HTMLElement | null;
    slot.appendChild(form);
    pop.hidden = false;
    root.classList.add('cpop-lock');
    requestAnimationFrame(() => pop.classList.add('is-in'));
    document.addEventListener('keydown', onKey);
    window.addEventListener('keydown', onKeyCapture, true);
    // Focus the current question so Enter and the letter shortcuts work straight away.
    setTimeout(() => currentQuestion()?.focus({ preventScroll: true }), 60);
  };

  const close = () => {
    if (pop.hidden) return;
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('keydown', onKeyCapture, true);
    pop.classList.remove('is-in');
    home.parentNode?.insertBefore(form, home);
    pop.hidden = true;
    root.classList.remove('cpop-lock');
    window.scrollTo({ top: 0 });
    (lastFocus && lastFocus !== document.body ? lastFocus : document.querySelector<HTMLElement>('h1'))?.focus?.({ preventScroll: true });
  };

  pop.querySelectorAll('[data-cpop-skip]').forEach((b) => b.addEventListener('click', close));

  // Once the message is sent, "Skip for now" becomes a plain close.
  const done = form.querySelector<HTMLElement>('[data-wiz-done]');
  if (done && skipLabel) {
    const sync = () => { skipLabel.textContent = done.hidden ? skipLabel.dataset.skip ?? 'Skip for now' : skipLabel.dataset.close ?? 'Close'; };
    new MutationObserver(sync).observe(done, { attributes: true, attributeFilter: ['hidden'] });
  }

  open();
  return { open, close };
}
