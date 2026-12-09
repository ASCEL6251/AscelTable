// Public, non-secret configuration shared by the browser bundle.
// The Clerk publishable key identifies the Clerk instance; it is meant to be public.
const dev = import.meta.env.DEV;

export const publicConfig = {
  clerkPublishableKey: import.meta.env.PUBLIC_CLERK_PUBLISHABLE_KEY || 'pk_test_Ym9sZC1idWxsZG9nLTQyMTkuY2xlcmsuYWNjb3VudHMuZGV2JA',
  clerkFrontendApi: import.meta.env.PUBLIC_CLERK_FRONTEND_API || 'https://bold-bulldog-4219.clerk.accounts.dev',
  appName: 'AscelTable',
  supportEmail: 'support@asceltable.com',
  dev,
};
