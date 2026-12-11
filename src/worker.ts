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
      `connect-src 'self' blob: data: ${clerk} https://*.clerk.com https://*.clerk.com:* ${new URL(env.PUBLIC_ORIGIN).protocol === 'https:' ? 'wss' : 'ws'}://${new URL(env.PUBLIC_ORIGIN).host} https://clerk-telemetry.com https://cloudflareinsights.com https://ascelstack.com${new URL(env.PUBLIC_ORIGIN).protocol === 'https:' ? '' : ' http://localhost:4330'}`,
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

async function serveMedia(request: Request, env: AppEnv, url: URL) {
  const asset = await env.ASSETS.fetch(new Request(url, { method: 'GET' }));
  if (!asset.ok) return asset;
  const headers = new Headers(asset.headers);
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Cache-Control', 'public, max-age=604800');
  const head = request.method === 'HEAD';
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') ?? '');
  if (!range || (!range[1] && !range[2])) return new Response(head ? null : asset.body, { status: 200, headers });
  const data = await asset.arrayBuffer();
  const size = data.byteLength;
  const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
  const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (start >= size || end < start) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  headers.set('Content-Length', String(end - start + 1));
  return new Response(head ? null : data.slice(start, end + 1), { status: 206, headers });
}

// Owner-uploaded dish photos from R2. Keys are <restaurant uuid>/<uuid>.<webp|jpg>; nothing else is served.
const photoKey = /^\/photos\/([0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:webp|jpg))$/;
async function servePhoto(request: Request, env: AppEnv, ctx: ExecutionContext, key: string) {
  if (!env.PHOTOS) return new Response('Not found', { status: 404 });
  // Photos never change (new upload = new key), so the edge cache answers repeat loads without touching R2.
  const edge = caches.default;
  const cacheKey = new Request(new URL('/photos/' + key, env.PUBLIC_ORIGIN).toString());
  const hit = await edge.match(cacheKey);
  if (hit) {
    if (request.headers.get('If-None-Match') && request.headers.get('If-None-Match') === hit.headers.get('ETag')) return new Response(null, { status: 304, headers: hit.headers });
    return request.method === 'HEAD' ? new Response(null, { headers: hit.headers }) : hit;
  }
  const ip = request.headers.get('CF-Connecting-IP') ?? '127.0.0.1';
  try { if (!(await env.RL_IP.limit({ key: 'ip:' + ip })).success) return new Response('Too many requests', { status: 429, headers: { 'Retry-After': '60' } }); } catch { /* local: no binding */ }
  const object = await env.PHOTOS.get(key);
  if (!object) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  const headers = new Headers();
  headers.set('Content-Type', key.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  headers.set('ETag', object.httpEtag);
  headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
  if (request.headers.get('If-None-Match') === object.httpEtag) return new Response(null, { status: 304, headers });
  if (request.method === 'HEAD') return new Response(null, { headers });
  const data = await object.arrayBuffer();
  ctx.waitUntil(edge.put(cacheKey, new Response(data, { headers })).catch(() => undefined));
  return new Response(data, { headers });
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
    const photo = photoKey.exec(url.pathname);
    if (photo && (request.method === 'GET' || request.method === 'HEAD')) return securityHeaders(await servePhoto(request, env, ctx, photo[1]), env, url.pathname);
    if (url.pathname.startsWith('/photos/')) return new Response('Not found', { status: 404 });
    // Landing-page media: answer byte ranges so Safari and iOS can stream the video.
    if (url.pathname.startsWith('/media/') && (request.method === 'GET' || request.method === 'HEAD')) {
      return securityHeaders(await serveMedia(request, env, url), env, url.pathname);
    }
    // Client-routed pages: every /app/*, /sign-in/*, /sign-up/* URL serves its static shell.
    const spa = /^\/(app|sign-in|sign-up|t)(\/|$)/.exec(url.pathname);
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
