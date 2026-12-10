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
  variables: {
    colorPrimary: '#263c31', colorText: '#1d2b23', colorTextSecondary: '#5d6b62', colorBackground: '#fffef7', colorInputBackground: '#ffffff',
    colorInputText: '#1d2b23', colorNeutral: '#1d2b23', colorSuccess: '#2f7a4f', colorDanger: '#b3412f',
    borderRadius: '7px', fontFamily: '"DM Sans", Inter, system-ui, sans-serif', fontWeight: { normal: 400, medium: 500, bold: 700 },
  },
  elements: {
    rootBox: { width: '100%' },
    cardBox: { width: '100%', boxShadow: '0 1px 2px #101e180d, 0 18px 50px #101e181f', border: '1px solid #e2e0d0', borderRadius: '14px' },
    card: { boxShadow: 'none', background: '#fffef7', padding: '28px 28px 22px' },
    headerTitle: { fontSize: '1.35rem', fontWeight: 700, letterSpacing: '-.02em' },
    formButtonPrimary: { background: '#263c31', boxShadow: 'none', fontWeight: 700, textTransform: 'none', fontSize: '.92rem', height: '40px', '&:hover': { background: '#1d3a2d' } },
    socialButtonsBlockButton: { borderColor: '#d3d3c0', background: '#ffffff', height: '40px' },
    formFieldInput: { borderColor: '#d3d3c0', height: '40px' },
    footer: { background: '#f4f2e6' },
    footerActionLink: { color: '#263c31', fontWeight: 700 },
  },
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
