import { readFile, stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { Hono } from 'hono';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

/** Resolves `rel` inside `root`; null if it escapes root or is not a file. */
async function safeFile(root: string, rel: string): Promise<string | null> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rel);
  } catch {
    return null;
  }
  const base = resolve(root);
  const full = resolve(join(base, decoded));
  if (full !== base && !full.startsWith(base + sep)) return null;
  try {
    return (await stat(full)).isFile() ? full : null;
  } catch {
    return null;
  }
}

async function send(path: string, cacheControl: string): Promise<Response> {
  return new Response(await readFile(path), {
    headers: { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': cacheControl },
  });
}

export function createApp(dataDir: string, webDir: string): Hono {
  const app = new Hono();

  app.get('/healthz', (c) => c.text('ok'));

  app.get('/data/*', async (c) => {
    const rel = c.req.path.slice('/data/'.length);
    if (/(^|\/)raw(\/|$)/.test(decodeURIComponent(rel))) return c.notFound();
    const file = await safeFile(dataDir, rel);
    return file ? send(file, 'public, max-age=60') : c.notFound();
  });

  app.get('*', async (c) => {
    const rel = c.req.path.replace(/^\/+/, '');
    const file = rel ? await safeFile(webDir, rel) : null;
    if (file) return send(file, rel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
    const index = await safeFile(webDir, 'index.html');
    return index ? send(index, 'no-cache') : c.notFound();
  });

  return app;
}
