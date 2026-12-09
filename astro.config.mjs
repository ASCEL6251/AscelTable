// @ts-check
import { defineConfig } from 'astro/config';
import { loadEnv } from 'vite';
import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';
import tailwind from '@tailwindcss/vite';

// Secrets live in the Worker's encrypted settings (wrangler secret put) or .dev.vars, never in .env:
// any library that reads import.meta.env could copy them into the client bundle.
if (process.argv.includes('build')) {
  const env = { ...loadEnv('production', process.cwd(), ''), ...process.env };
  const leaked = ['INSFORGE_API_KEY', 'CLERK_SECRET_KEY', 'DEVICE_TOKEN_PEPPER', 'UPSTASH_REDIS_REST_TOKEN'].filter((k) => env[k]);
  if (leaked.length) throw new Error(`Refusing to build with secret settings present: ${leaked.join(', ')}.`);
}

export default defineConfig({
  site: 'https://asceltable.com',
  output: 'server',
  adapter: cloudflare({ imageService: 'passthrough', sessionKVBindingName: 'CACHE' }),
  integrations: [react()],
  vite: {
    plugins: [tailwind()],
    resolve: { dedupe: ['react', 'react-dom'] },
  },
  devToolbar: { enabled: false },
});
