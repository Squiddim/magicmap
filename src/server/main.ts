import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { DATA_DIR, PORT, WEB_DIR, liveSources, loadAliases, log } from './config.js';
import { startScheduler } from './fetcher.js';
import { fetchGeometry } from './sources/geometry.js';
import { fetchMapboxToken } from './sources/mapstate.js';

const stop = startScheduler(DATA_DIR, liveSources, {
  aliases: loadAliases(),
  log,
  geometry: async (details) => fetchGeometry(details, { token: await fetchMapboxToken(), log }),
});
const server = serve({ fetch: createApp(DATA_DIR, WEB_DIR).fetch, port: PORT }, () => log(`listening on :${PORT}, data in ${DATA_DIR}`));

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
  process.on(sig, () => {
    stop();
    server.close(() => process.exit(0));
  });
}
