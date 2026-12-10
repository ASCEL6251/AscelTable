import type { ClerkLike } from './clerk';

/**
 * AscelTable's own sign-in and sign-up forms, built on Clerk's headless JavaScript API
 * (no prebuilt widget, no Clerk branding). Clerk still verifies passwords, codes and Google.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Mode = 'in' | 'up';
type Clerk = ClerkLike & { client: any; setActive(p: { session: string | null; redirectUrl?: string }): Promise<void>; handleRedirectCallback(p: Record<string, unknown>): Promise<void> };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
/** Version of the Terms and Privacy policy a new account agrees to (their "last updated" date). */
export const CONSENT_VERSION = '2026-12-10';

const google = '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.3 0-9.7-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';

function message(e: unknown, fallback = 'Something went wrong. Try again.') {
  const err = (e as any)?.errors?.[0];
  const code: string = err?.code ?? '';
  const known: Record<string, string> = {
    form_identifier_not_found: 'No account uses that email. Create an account first.',
    form_password_incorrect: 'That password is wrong. Try again or reset it.',
    form_code_incorrect: 'That code is wrong. Check the email and try again.',
    verification_expired: 'That code has expired. Send a new one.',
    form_identifier_exists: 'An account already uses that email. Sign in instead.',
    form_password_pwned: 'That password appeared in a data breach. Choose a different one.',
    form_password_length_too_short: 'Use at least 8 characters for the password.',
    strategy_for_user_invalid: 'This account signs in with Google. Use “Continue with Google”.',
    too_many_requests: 'Too many attempts. Wait a minute and try again.',
    user_locked: 'This account is locked after too many attempts. Try again later.',
  };
  return known[code] ?? err?.longMessage ?? err?.message ?? (e as Error)?.message ?? fallback;
}

export function mountAuth(el: HTMLElement, clerk: Clerk, mode: Mode, redirect: string) {
  const ctx = { email: '' };
  let attempt: any = null; // the current signIn / signUp resource
  let stage: 'first' | 'second' | 'verify' | 'reset' = 'first';

  const done = async (sessionId: string | null) => {
    await clerk.setActive({ session: sessionId });
    location.replace(redirect);
  };

  const card = (body: string) => {
    el.innerHTML = `<div class="af-card">${body}</div>`;
    el.querySelector<HTMLInputElement>('input:not([type=hidden])')?.focus();
  };
  const field = (name: string, label: string, type = 'text', extra = '') =>
    `<label class="af-field"><span>${label}</span><input name="${name}" type="${type}" ${extra} /></label>`;
  const errorBox = '<p class="af-error" role="alert" hidden></p>';
  const showError = (text: string) => { const p = el.querySelector<HTMLElement>('.af-error'); if (p) { p.textContent = text; p.hidden = false; } };
  const busy = (form: HTMLFormElement, on: boolean) => { form.querySelectorAll('button').forEach((b) => { b.disabled = on; }); form.classList.toggle('is-busy', on); };
  const onSubmit = (handler: (data: FormData, form: HTMLFormElement) => Promise<void>) => {
    const form = el.querySelector('form')!;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      busy(form, true);
      try { await handler(new FormData(form), form); } catch (err) { showError(message(err)); } finally { busy(form, false); }
    });
  };
  const on = (sel: string, fn: () => void | Promise<void>) => el.querySelector(sel)?.addEventListener('click', (e) => { e.preventDefault(); void Promise.resolve(fn()).catch((err) => showError(message(err))); });

  const googleButton = `<button type="button" class="af-google" data-google>${google}<span>Continue with Google</span></button><div class="af-or"><span>or</span></div>`;
  const ssoBack = `/${mode === 'in' ? 'sign-in' : 'sign-up'}?sso=1&redirect_url=${encodeURIComponent(redirect)}`;
  const withGoogle = () => on('[data-google]', async () => {
    if (mode === 'up') {
      if (!consented()) return needConsent();
      await clerk.client.signUp.authenticateWithRedirect({ strategy: 'oauth_google', redirectUrl: ssoBack, redirectUrlComplete: redirect, unsafeMetadata: { consent: consentRecord('google') } });
      return;
    }
    await clerk.client.signIn.authenticateWithRedirect({ strategy: 'oauth_google', redirectUrl: ssoBack, redirectUrlComplete: redirect });
  });

  // DPDP Act 2023 / DPDP Rules 2025: free, specific, informed consent given by a clear affirmative
  // action (an unticked box), with an itemised notice and a record of what was agreed and when.
  const consented = () => !!el.querySelector<HTMLInputElement>('input[name=consent]')?.checked;
  const needConsent = () => {
    const box = el.querySelector<HTMLElement>('.af-consent');
    box?.classList.add('is-missing');
    box?.querySelector('input')?.focus();
    showError('Please confirm you are 18 or over and agree to the Terms and Privacy policy to continue.');
  };
  const consentRecord = (method: 'email' | 'google') => ({ terms: CONSENT_VERSION, privacy: CONSENT_VERSION, age18: true, method, at: new Date().toISOString() });
  const consentBlock = `
    <details class="af-notice"><summary>What we collect and why</summary>
      <ul>
        <li><b>Your name and email</b>, to create your account, sign you in and send essential service messages.</li>
        <li><b>Your restaurant's data</b> (menu, tables, orders, staff), to run your workspace. We process it for you and never sell it or use it for ads.</li>
        <li><b>Device and log data</b> (IP, browser), to keep the service secure.</li>
      </ul>
      <p>Stored with Clerk, Cloudflare and InsForge, who may process it outside India. You can access, correct or erase your data, nominate someone, and <b>withdraw consent at any time</b> by writing to <a href="mailto:privacy@ascelstack.com">privacy@ascelstack.com</a> (our Grievance Officer, reply within 30 days). You can also complain to the Data Protection Board of India. <a href="/privacy" target="_blank" rel="noopener">Full privacy policy</a></p>
    </details>
    <label class="af-consent"><input type="checkbox" name="consent" value="yes" required /><span>I am 18 or older, I agree to the <a href="/terms" target="_blank" rel="noopener">Terms of service</a> and <a href="/refunds" target="_blank" rel="noopener">Refund policy</a>, and I consent to Ascelstack processing my personal data as described in the <a href="/privacy" target="_blank" rel="noopener">Privacy policy</a>.</span></label>`;

  // ---------------------------------------------------------------- sign in

  const signInStart = () => {
    stage = 'first';
    card(`<h2>Sign in to AscelTable</h2><p class="af-sub">Owners, managers and staff</p>${googleButton}
      <form novalidate>
        ${field('email', 'Email address', 'email', `autocomplete="username" required maxlength="200" value="${esc(ctx.email)}" placeholder="you@restaurant.com"`)}
        <label class="af-field"><span>Password <a href="#" class="af-link" data-forgot>Forgot password?</a></span><input name="password" type="password" autocomplete="current-password" maxlength="128" /></label>
        ${errorBox}
        <button class="af-primary" type="submit">Sign in</button>
        <button class="af-secondary" type="button" data-code>Email me a sign-in code</button>
      </form>
      <div class="af-new"><div><b>New to AscelTable?</b><span>Set up your restaurant in minutes. Staff: ask your owner to add your email first.</span></div><a href="/sign-up?redirect_url=${encodeURIComponent(redirect)}">Create an account</a></div>`);
    withGoogle();
    const email = () => (el.querySelector<HTMLInputElement>('input[name=email]')!.value || '').trim();
    on('[data-forgot]', () => { ctx.email = email(); resetStart(); });
    on('[data-code]', async () => {
      ctx.email = email();
      if (!ctx.email.includes('@')) return showError('Enter your email address first.');
      attempt = await clerk.client.signIn.create({ identifier: ctx.email });
      const factor = attempt.supportedFirstFactors?.find((f: any) => f.strategy === 'email_code');
      if (!factor) return showError('Email codes are not available for this account. Use your password or Google.');
      await attempt.prepareFirstFactor({ strategy: 'email_code', emailAddressId: factor.emailAddressId });
      codeStep('first');
    });
    onSubmit(async (data) => {
      ctx.email = String(data.get('email') ?? '').trim();
      const password = String(data.get('password') ?? '');
      if (!ctx.email.includes('@')) throw new Error('Enter your email address.');
      if (!password) throw new Error('Enter your password, or choose “Email me a sign-in code”.');
      attempt = await clerk.client.signIn.create({ identifier: ctx.email, password });
      await afterSignIn();
    });
  };

  const afterSignIn = async () => {
    if (attempt.status === 'complete') return done(attempt.createdSessionId);
    if (attempt.status === 'needs_second_factor' || attempt.status === 'needs_client_trust') {
      const factor = attempt.supportedSecondFactors?.find((f: any) => f.strategy === 'email_code');
      if (factor) { await attempt.prepareSecondFactor({ strategy: 'email_code', emailAddressId: factor.emailAddressId }); return codeStep('second'); }
      const totp = attempt.supportedSecondFactors?.find((f: any) => f.strategy === 'totp');
      if (totp) return codeStep('second', 'totp');
    }
    throw new Error('This sign-in needs another step we do not support yet. Use “Continue with Google” or contact support.');
  };

  const codeStep = (which: 'first' | 'second', strategy: 'email_code' | 'totp' = 'email_code') => {
    stage = which;
    const totp = strategy === 'totp';
    card(`<h2>${totp ? 'Enter your authenticator code' : 'Check your email'}</h2>
      <p class="af-sub">${totp ? 'Open your authenticator app.' : `We sent a 6-digit code to <b>${esc(ctx.email)}</b>.`}${which === 'second' && !totp ? ' This confirms it is really you on a new device.' : ''}</p>
      <form novalidate>${field('code', 'Code', 'text', 'inputmode="numeric" autocomplete="one-time-code" maxlength="8" class="af-code" required')}${errorBox}
        <button class="af-primary" type="submit">Continue</button></form>
      <p class="af-foot">${totp ? '' : '<a href="#" data-resend>Send a new code</a> · '}<a href="#" data-back>Use another email</a></p>`);
    on('[data-back]', signInStart);
    on('[data-resend]', async () => {
      const list = which === 'first' ? attempt.supportedFirstFactors : attempt.supportedSecondFactors;
      const factor = list?.find((f: any) => f.strategy === 'email_code');
      if (which === 'first') await attempt.prepareFirstFactor({ strategy: 'email_code', emailAddressId: factor?.emailAddressId });
      else await attempt.prepareSecondFactor({ strategy: 'email_code', emailAddressId: factor?.emailAddressId });
      showError('A new code is on its way.');
    });
    onSubmit(async (data) => {
      const code = String(data.get('code') ?? '').replace(/\s/g, '');
      attempt = which === 'first'
        ? await attempt.attemptFirstFactor({ strategy: 'email_code', code })
        : await attempt.attemptSecondFactor({ strategy, code });
      await afterSignIn();
    });
  };

  const resetStart = () => {
    stage = 'reset';
    card(`<h2>Reset your password</h2><p class="af-sub">We will email you a code to set a new password.</p>
      <form novalidate>${field('email', 'Email address', 'email', `autocomplete="username" required maxlength="200" value="${esc(ctx.email)}"`)}${errorBox}
        <button class="af-primary" type="submit">Send code</button></form>
      <p class="af-foot"><a href="#" data-back>Back to sign in</a></p>`);
    on('[data-back]', signInStart);
    onSubmit(async (data) => {
      ctx.email = String(data.get('email') ?? '').trim();
      attempt = await clerk.client.signIn.create({ strategy: 'reset_password_email_code', identifier: ctx.email });
      card(`<h2>Set a new password</h2><p class="af-sub">Enter the code sent to <b>${esc(ctx.email)}</b> and your new password.</p>
        <form novalidate>${field('code', 'Code', 'text', 'inputmode="numeric" autocomplete="one-time-code" maxlength="8" class="af-code" required')}
          ${field('password', 'New password', 'password', 'autocomplete="new-password" minlength="8" maxlength="128" required')}${errorBox}
          <button class="af-primary" type="submit">Save and sign in</button></form>
        <p class="af-foot"><a href="#" data-back>Back to sign in</a></p>`);
      on('[data-back]', signInStart);
      onSubmit(async (d) => {
        attempt = await attempt.attemptFirstFactor({ strategy: 'reset_password_email_code', code: String(d.get('code') ?? '').trim(), password: String(d.get('password') ?? '') });
        await afterSignIn();
      });
    });
  };

  // ---------------------------------------------------------------- sign up

  const signUpStart = () => {
    card(`<h2>Create your account</h2><p class="af-sub">Staff: use the email your owner added. Owners: set up your restaurant next.</p>${googleButton}
      <form novalidate>
        <div class="af-row">${field('first', 'First name', 'text', 'autocomplete="given-name" maxlength="60"')}${field('last', 'Last name', 'text', 'autocomplete="family-name" maxlength="60"')}</div>
        ${field('email', 'Email address', 'email', `autocomplete="email" required maxlength="200" value="${esc(ctx.email)}" placeholder="you@restaurant.com"`)}
        ${field('password', 'Password', 'password', 'autocomplete="new-password" minlength="8" maxlength="128" required placeholder="At least 8 characters"')}
        ${consentBlock}
        <div id="clerk-captcha"></div>${errorBox}
        <button class="af-primary" type="submit">Agree and create account</button>
      </form>
      <p class="af-foot">Already have an account? <a href="/sign-in?redirect_url=${encodeURIComponent(redirect)}">Sign in</a></p>`);
    withGoogle();
    el.querySelector('input[name=consent]')?.addEventListener('change', () => { el.querySelector('.af-consent')?.classList.remove('is-missing'); const p = el.querySelector<HTMLElement>('.af-error'); if (p) p.hidden = true; });
    onSubmit(async (data) => {
      ctx.email = String(data.get('email') ?? '').trim();
      const password = String(data.get('password') ?? '');
      if (!ctx.email.includes('@')) throw new Error('Enter your email address.');
      if (password.length < 8) throw new Error('Use at least 8 characters for the password.');
      if (!consented()) return needConsent();
      const base = { emailAddress: ctx.email, password, unsafeMetadata: { consent: consentRecord('email') } };
      const names: Record<string, string> = {};
      if (String(data.get('first') ?? '').trim()) names.firstName = String(data.get('first')).trim();
      if (String(data.get('last') ?? '').trim()) names.lastName = String(data.get('last')).trim();
      try { attempt = await clerk.client.signUp.create({ ...base, ...names }); } catch (e) {
        // Some instances do not collect names: retry without them.
        if (Object.keys(names).length && /first_name|last_name/.test(JSON.stringify((e as any)?.errors ?? ''))) attempt = await clerk.client.signUp.create(base);
        else throw e;
      }
      await afterSignUp();
    });
  };

  const afterSignUp = async () => {
    if (attempt.status === 'complete') return done(attempt.createdSessionId);
    if (attempt.unverifiedFields?.includes('email_address')) {
      if (stage !== 'verify') await attempt.prepareEmailAddressVerification({ strategy: 'email_code' });
      return verifyStep();
    }
    const missing: string[] = attempt.missingFields ?? [];
    throw new Error(missing.length ? `Please also provide: ${missing.join(', ').replace(/_/g, ' ')}.` : 'We could not finish creating the account. Try again.');
  };

  const verifyStep = () => {
    stage = 'verify';
    card(`<h2>Verify your email</h2><p class="af-sub">We sent a 6-digit code to <b>${esc(ctx.email)}</b>.</p>
      <form novalidate>${field('code', 'Code', 'text', 'inputmode="numeric" autocomplete="one-time-code" maxlength="8" class="af-code" required')}${errorBox}
        <button class="af-primary" type="submit">Verify and continue</button></form>
      <p class="af-foot"><a href="#" data-resend>Send a new code</a> · <a href="#" data-back>Change email</a></p>`);
    on('[data-back]', () => { stage = 'first'; signUpStart(); });
    on('[data-resend]', async () => { await attempt.prepareEmailAddressVerification({ strategy: 'email_code' }); showError('A new code is on its way.'); });
    onSubmit(async (data) => {
      attempt = await attempt.attemptEmailAddressVerification({ code: String(data.get('code') ?? '').replace(/\s/g, '') });
      await afterSignUp();
    });
  };

  if (mode === 'in') signInStart(); else signUpStart();
}

/** Finishes a Google sign-in or sign-up after Clerk redirects back here. */
export async function finishSso(clerk: Clerk, redirect: string) {
  await clerk.handleRedirectCallback({
    signInForceRedirectUrl: redirect, signUpForceRedirectUrl: redirect,
    signInUrl: '/sign-in', signUpUrl: '/sign-up', continueSignUpUrl: '/sign-up',
  });
}
export { message as authErrorMessage };
