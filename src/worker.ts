import { handle } from '@astrojs/cloudflare/handler';
import { handleApi, housekeeping } from './server/api';
import type { AppEnv } from './server/env';

export { RestaurantHub } from './server/hub';

const clerkHost = (env: AppEnv) => env.CLERK_FRONTEND_API.replace(/\/$/, '');

function securityHeaders(response: Response, env: AppEnv, path: string) {
  const headers = new Headers(response.headers);
  const clerk = clerkHost(env);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  headers.set('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=()');
  if (new URL(env.PUBLIC_ORIGIN).protocol === 'https:') headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  if (!headers.has('Content-Security-Policy') && (headers.get('Content-Type') ?? '').includes('text/html')) {
    headers.set('Content-Security-Policy', [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' ${clerk} https://*.clerk.com https://challenges.cloudflare.com https://static.cloudflareinsights.com`,
      `connect-src 'self' blob: data: ${clerk} https://*.clerk.com https://*.clerk.com:* ${new URL(env.PUBLIC_ORIGIN).protocol === 'https:' ? 'wss' : 'ws'}://${new URL(env.PUBLIC_ORIGIN).host} https://clerk-telemetry.com https://cloudflareinsights.com`,
      "img-src 'self' data: blob: https://img.clerk.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      'frame-src https://challenges.cloudflare.com',
      "worker-src 'self' blob:",
      "manifest-src 'self'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '));
  }
  if (path.startsWith('/app') || path.startsWith('/api') || path.startsWith('/sign-')) headers.set('X-Robots-Tag', 'noindex');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers, webSocket: (response as Response & { webSocket?: WebSocket }).webSocket });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.hostname.startsWith('www.')) {
      url.hostname = url.hostname.slice(4);
      return Response.redirect(url.toString(), 301);
    }
    if (url.pathname.startsWith('/api/v1/')) {
      const response = await handleApi(request, env, ctx);
      return response.status === 101 ? response : securityHeaders(response, env, url.pathname);
    }
    // Client-routed pages: every /app/*, /sign-in/*, /sign-up/* URL serves its static shell.
    const spa = /^\/(app|sign-in|sign-up)(\/|$)/.exec(url.pathname);
    if (spa && (request.method === 'GET' || request.method === 'HEAD') && !/\.[a-z0-9]+$/i.test(url.pathname)) {
      let shell = await env.ASSETS.fetch(new Request(new URL(`/${spa[1]}/`, url), { headers: request.headers }));
      if (shell.status >= 300 && shell.status < 400) shell = await env.ASSETS.fetch(new Request(new URL(`/${spa[1]}`, url), { headers: request.headers }));
      if (shell.ok) {
        const res = securityHeaders(shell, env, url.pathname);
        res.headers.set('Cache-Control', 'no-cache');
        return res;
      }
    }
    return securityHeaders(await handle(request, env as never, ctx), env, url.pathname);
  },
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(housekeeping(env));
  },
} satisfies ExportedHandler<AppEnv>;
