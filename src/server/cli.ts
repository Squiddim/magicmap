import { DATA_DIR, liveSources, loadAliases, log } from './config.js';
import { runCycle, runGeometry } from './fetcher.js';
import { fetchGeometry } from './sources/geometry.js';
import { fetchMapboxToken } from './sources/mapstate.js';

const cmd = process.argv[2];

if (cmd === 'fetch-once') {
  await runCycle(DATA_DIR, liveSources, ['mapstate', 'facets', 'stations', 'realtime'], { aliases: loadAliases(), log });
  log(`done, data in ${DATA_DIR}`);
} else if (cmd === 'fetch-geometry') {
  await runGeometry(DATA_DIR, async (details) => fetchGeometry(details, { token: await fetchMapboxToken(), log }), { log });
} else {
  console.error('usage: cli.ts fetch-once | fetch-geometry');
  process.exit(2);
}
