import type { RestaurantHub } from './hub';

export interface AppEnv {
  ASSETS: Fetcher;
  CACHE: KVNamespace;
  /** Dish photos uploaded by owners (R2). Optional so the app still runs where the bucket is not bound. */
  PHOTOS?: R2Bucket;
  HUB: DurableObjectNamespace<RestaurantHub>;
  RL_API: RateLimit;
  RL_AUTH: RateLimit;
  RL_PUBLIC: RateLimit;
  RL_IP: RateLimit;
  RL_BURST: RateLimit;
  PUBLIC_ORIGIN: string;
  QR_ORIGIN?: string;
  ALLOWED_ORIGINS: string;
  INSFORGE_URL: string;
  INSFORGE_API_KEY: string;
  CLERK_FRONTEND_API: string;
  CLERK_PUBLISHABLE_KEY: string;
  DEVICE_TOKEN_PEPPER: string;
  /** 32 random bytes, base64: AES-256-GCM key for customer names and phones. Never rotate without re-encrypting. */
  CUSTOMER_DATA_KEY?: string;
  UPSTASH_REDIS_REST_URL?: string;
  UPSTASH_REDIS_REST_TOKEN?: string;
}

export class Fault extends Error {
  constructor(public status: number, message: string, public code = 'error') { super(message); }
}
