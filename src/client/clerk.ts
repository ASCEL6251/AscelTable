import { publicConfig } from '../lib/config';

/* Minimal typing of the parts of Clerk's browser SDK we use. */
export interface ClerkLike {
  load(options?: Record<string, unknown>): Promise<void>;
  loaded: boolean;
  user: { id: string; fullName: string | null; primaryEmailAddress?: { emailAddress: string } | null; firstName: string | null } | null;
  session: { getToken(options?: { skipCache?: boolean }): Promise<string | null> } | null;
  mountSignIn(el: HTMLElement, props?: Record<string, unknown>): void;
  mountSignUp(el: HTMLElement, props?: Record<string, unknown>): void;
  mountUserButton(el: HTMLElement, props?: Record<string, unknown>): void;
  unmountSignIn(el: HTMLElement): void;
  unmountSignUp(el: HTMLElement): void;
  openUserProfile(): void;
  signOut(options?: { redirectUrl?: string }): Promise<void>;
  addListener(cb: (e: { user: unknown }) => void): () => void;
}
declare global { interface Window { Clerk?: ClerkLike; __internal_ClerkUICtor?: unknown } }

let loading: Promise<ClerkLike | null> | null = null;

const appearance = {
  variables: { colorPrimary: '#4a7099', colorText: '#15171c', borderRadius: '8px', fontFamily: 'Inter, system-ui, sans-serif' },
  elements: { card: { boxShadow: '0 1px 2px #0f141c0a, 0 12px 32px #0f141c14' }, footer: { background: 'transparent' } },
};

/** Loads Clerk from its Frontend API. Resolves null when offline or blocked, so the app keeps working. */
export function loadClerk(): Promise<ClerkLike | null> {
  if (loading) return loading;
  loading = new Promise<ClerkLike | null>((resolve) => {
    if (typeof window === 'undefined' || !navigator.onLine) { loading = null; resolve(null); return; }
    const finish = async () => {
      try {
        const clerk = window.Clerk!;
        const ClerkUI = await uiReady;
        if (!clerk.loaded) await clerk.load({ ui: { ClerkUI }, appearance, signInUrl: '/sign-in', signUpUrl: '/sign-up', afterSignOutUrl: '/', signInFallbackRedirectUrl: '/app', signUpFallbackRedirectUrl: '/app' });
        resolve(clerk);
      } catch (e) {
        console.warn('Clerk failed to load', e);
        loading = null;
        resolve(null);
      }
    };
    // Clerk v6 ships the prebuilt UI (sign-in, profile) as a separate script.
    const uiReady = new Promise<unknown>((done) => {
      if (window.__internal_ClerkUICtor) { done(window.__internal_ClerkUICtor); return; }
      const ui = document.createElement('script');
      ui.src = `${publicConfig.clerkFrontendApi}/npm/@clerk/ui@1/dist/ui.browser.js`;
      ui.async = true;
      ui.crossOrigin = 'anonymous';
      ui.dataset.clerkPublishableKey = publicConfig.clerkPublishableKey;
      ui.onload = () => done(window.__internal_ClerkUICtor);
      ui.onerror = () => done(undefined);
      document.head.appendChild(ui);
    });
    if (window.Clerk) { void finish(); return; }
    const script = document.createElement('script');
    script.src = `${publicConfig.clerkFrontendApi}/npm/@clerk/clerk-js@6/dist/clerk.browser.js`;
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.dataset.clerkPublishableKey = publicConfig.clerkPublishableKey;
    script.onload = () => void finish();
    script.onerror = () => { loading = null; resolve(null); };
    setTimeout(() => { if (!window.Clerk?.loaded) { resolve(null); } }, 15_000);
    document.head.appendChild(script);
  });
  return loading;
}

export async function clerkToken(): Promise<string | null> {
  const clerk = await loadClerk();
  if (!clerk?.session) return null;
  try { return await clerk.session.getToken(); } catch { return null; }
}
