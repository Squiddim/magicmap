import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app.js';

const root = mkdtempSync(join(tmpdir(), 'mp-srv-'));
const dataDir = join(root, 'data');
const webDir = join(root, 'web');
mkdirSync(dataDir);
mkdirSync(join(webDir, 'assets'), { recursive: true });
writeFileSync(join(dataDir, 'status.json'), JSON.stringify({ updatedAt: 'x', resorts: [] }));
mkdirSync(join(dataDir, 'raw'));
writeFileSync(join(dataDir, 'raw', 'stations.json'), '{}');
writeFileSync(join(webDir, 'index.html'), '<html>app</html>');
writeFileSync(join(webDir, 'assets', 'main.js'), 'console.log(1)');
writeFileSync(join(webDir, 'assets', 'worker.mjs'), 'self.x=1');
writeFileSync(join(root, 'secret.txt'), 'nope');
const app = createApp(dataDir, webDir);

describe('server', () => {
  it('answers health checks', async () => {
    const r = await app.request('/healthz');
    expect(r.status).toBe(200);
    expect(await r.text()).toBe('ok');
  });

  it('serves data files with a short cache', async () => {
    const r = await app.request('/data/status.json');
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ updatedAt: 'x', resorts: [] });
    expect(r.headers.get('cache-control')).toBe('public, max-age=60');
  });

  it('404s missing data files instead of the app shell', async () => {
    expect((await app.request('/data/nope.json')).status).toBe(404);
  });

  it('does not serve raw upstream copies', async () => {
    expect((await app.request('/data/raw/stations.json')).status).toBe(404);
  });

  it('blocks path traversal', async () => {
    // '/data/../x' is normalised to '/x' before routing and gets the app shell, never the file
    expect(await (await app.request('/data/../secret.txt')).text()).not.toContain('nope');
    expect(await (await app.request('/data/%2e%2e/secret.txt')).text()).not.toContain('nope');
    expect((await app.request('/data/..%2fsecret.txt')).status).toBe(404);
    expect(await (await app.request('/..%2fsecret.txt')).text()).not.toContain('nope');
  });

  it('serves static assets and falls back to index.html for app routes', async () => {
    expect(await (await app.request('/assets/main.js')).text()).toBe('console.log(1)');
    const r = await app.request('/resort/anzere');
    expect(r.status).toBe(200);
    expect(await r.text()).toBe('<html>app</html>');
  });

  it('serves module workers as JavaScript', async () => {
    expect((await app.request('/assets/worker.mjs')).headers.get('content-type')).toMatch(/^text\/javascript/);
  });
});
