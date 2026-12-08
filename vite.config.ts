/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Lokal dieselben API-Routen wie auf Vercel: /api/<pfad> lädt api/<pfad>.ts und ruft dessen
 * GET/POST-Export mit einem Web-Request auf.
 */
function localApi(): Plugin {
  return {
    name: 'local-api',
    configureServer(server: ViteDevServer) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/api/')) return next();
        const url = new URL(req.url, 'http://localhost');
        try {
          const mod = await server.ssrLoadModule(`/api${url.pathname.slice(4)}.ts`);
          const fn = mod[req.method ?? 'GET'];
          if (typeof fn !== 'function') {
            res.statusCode = 405;
            return res.end();
          }
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c as Buffer);
          const body = chunks.length ? Buffer.concat(chunks) : undefined;
          const request = new Request(url, {
            method: req.method,
            headers: req.headers as Record<string, string>,
            body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
          });
          const response: Response = await fn(request);
          res.statusCode = response.status;
          response.headers.forEach((v, k) => res.setHeader(k, v));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (e) {
          console.error(e);
          res.statusCode = 500;
          res.end(JSON.stringify({ error: String(e) }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  // Server-Variablen (GEMINI_API_KEY usw.) für die lokalen API-Routen bereitstellen.
  Object.assign(process.env, loadEnv(mode, '.', ''));
  return {
    server: { port: 3000, host: '127.0.0.1' },
    plugins: [react(), tailwindcss(), localApi()],
    test: { include: ['src/**/*.test.ts', 'server/**/*.test.ts'] },
  };
});
