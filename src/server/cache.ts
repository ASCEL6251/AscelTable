import type { AppEnv } from './env';

/**
 * Small cache + counter layer. Uses Upstash Redis (REST, works from Workers) when
 * UPSTASH_REDIS_REST_URL/TOKEN are set; otherwise falls back to Workers KV, whose counters are
 * approximate (eventually consistent) but still bound abuse alongside the edge rate limiter.
 */
export interface Cache {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
  /** Increments a fixed-window counter and returns the new count. */
  hit(key: string, windowSeconds: number): Promise<number>;
}

const PREFIX = 'at:';

function redis(env: AppEnv): Cache {
  const call = async (commands: (string | number)[][]) => {
    const response = await fetch(`${env.UPSTASH_REDIS_REST_URL}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.UPSTASH_REDIS_REST_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(3_000),
    });
    if (!response.ok) throw new Error('redis ' + response.status);
    return (await response.json()) as { result: unknown; error?: string }[];
  };
  return {
    async get(key) {
      const [r] = await call([['GET', PREFIX + key]]);
      return typeof r?.result === 'string' ? JSON.parse(r.result) : null;
    },
    async set(key, value, ttl) { await call([['SET', PREFIX + key, JSON.stringify(value), 'EX', Math.max(1, ttl)]]); },
    async del(key) { await call([['DEL', PREFIX + key]]); },
    async hit(key, window) {
      const [r] = await call([['INCR', PREFIX + key], ['EXPIRE', PREFIX + key, window, 'NX']]);
      return Number(r?.result ?? 0);
    },
  };
}

function kv(env: AppEnv): Cache {
  return {
    async get(key) { return (await env.CACHE.get(PREFIX + key, 'json')) as never; },
    async set(key, value, ttl) { await env.CACHE.put(PREFIX + key, JSON.stringify(value), { expirationTtl: Math.max(60, ttl) }); },
    async del(key) { await env.CACHE.delete(PREFIX + key); },
    async hit(key, window) {
      const bucket = Math.floor(Date.now() / 1000 / window);
      const k = `${PREFIX}hit:${key}:${bucket}`;
      const n = Number((await env.CACHE.get(k)) ?? 0) + 1;
      await env.CACHE.put(k, String(n), { expirationTtl: Math.max(60, window * 2) });
      return n;
    },
  };
}

/** Never lets a cache outage take the app down: failures degrade to "miss". */
function resilient(primary: Cache, fallback: Cache): Cache {
  const guard = async <T>(a: () => Promise<T>, b: () => Promise<T>) => {
    const started = Date.now();
    try { return await a(); } catch (e) {
      // Visible in Workers Logs, so a slow or failing Redis shows up instead of silently costing latency.
      console.warn(JSON.stringify({ event: 'redis_fallback', ms: Date.now() - started, error: e instanceof Error ? e.name + ': ' + e.message.slice(0, 120) : String(e) }));
      return b();
    }
  };
  return {
    get: (k) => guard(() => primary.get(k), () => fallback.get(k)),
    set: (k, v, t) => guard(() => primary.set(k, v, t), () => fallback.set(k, v, t)),
    del: (k) => guard(() => primary.del(k), () => fallback.del(k)),
    hit: (k, w) => guard(() => primary.hit(k, w), () => fallback.hit(k, w)),
  };
}

export function cache(env: AppEnv): Cache {
  const base = kv(env);
  return env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN ? resilient(redis(env), base) : base;
}
