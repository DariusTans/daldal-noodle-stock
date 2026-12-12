import { existsSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath, URL } from 'node:url';
import { loadEnv, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const SERVER_ENV = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'SITE_URL', 'ALLOW_SHOP_CREATION', 'IAPP_API_KEY'];

/**
 * `npm run dev` only: serves /api/* from the same files Vercel deploys (api/<name>.ts),
 * with server env from .env.development.local (local Docker Supabase).
 */
function devApi(mode: string): Plugin {
  return {
    name: 'daldal-dev-api',
    apply: 'serve',
    configureServer(server) {
      if (mode !== 'development') return;
      const env = loadEnv(mode, process.cwd(), '');
      for (const key of SERVER_ENV) if (env[key] !== undefined) process.env[key] ??= env[key];

      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next) => {
        const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
        const match = /^\/api\/([a-z0-9-]+)\/?$/.exec(url.pathname);
        if (!match) return next();
        const file = fileURLToPath(new URL(`./api/${match[1]}.ts`, import.meta.url));
        if (!existsSync(file)) return next();
        try {
          const mod = (await server.ssrLoadModule(file)) as Record<string, unknown>;
          const method = (req.method ?? 'GET').toUpperCase();
          const handler = mod[method];
          if (typeof handler !== 'function') {
            res.statusCode = 405;
            return res.end();
          }
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(chunk as Buffer);
          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers))
            if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
          const request = new Request(url, {
            method,
            headers,
            body: method === 'GET' || method === 'HEAD' ? undefined : Buffer.concat(chunks),
          });
          const response = (await handler(request)) as Response;
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (err) {
          server.ssrFixStacktrace(err as Error);
          next(err);
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), devApi(mode)],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5173 },
  // main chunk = react + router + query + domain rules (~150 KB gzip); backends are lazy chunks
  build: { chunkSizeWarningLimit: 600 },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
}));
