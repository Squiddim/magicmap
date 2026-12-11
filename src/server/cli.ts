import { DATA_DIR, liveSources, loadAliases, log } from './config.js';
import { dueSources, geometryDue, runCycle, runGeometry } from './fetcher.js';
import { fetchGeometry } from './sources/geometry.js';
import { fetchMapboxToken } from './sources/mapstate.js';
import { readJson } from './store.js';
import type { MetaFile } from '../shared/types.js';

const cmd = process.argv[2];
const geometry = async (details: Parameters<typeof fetchGeometry>[0]) => fetchGeometry(details, { token: await fetchMapboxToken(), log });

if (cmd === 'fetch-once') {
  await runCycle(DATA_DIR, liveSources, ['mapstate', 'facets', 'stations', 'realtime'], { aliases: loadAliases(), log });
  log(`done, data in ${DATA_DIR}`);
} else if (cmd === 'fetch-geometry') {
  await runGeometry(DATA_DIR, geometry, { log });
} else if (cmd === 'fetch-scheduled') {
  // One run of a scheduled job: status every time, slow sources daily, lines weekly.
  const now = new Date();
  const which = dueSources(await readJson<MetaFile>(DATA_DIR, 'meta.json'), now);
  log(`fetching ${which.join(', ')}`);
  await runCycle(DATA_DIR, liveSources, which, { aliases: loadAliases(), log, now });
  if (geometryDue(await readJson<MetaFile>(DATA_DIR, 'meta.json'), now)) await runGeometry(DATA_DIR, geometry, { log, now });
  const meta = await readJson<MetaFile>(DATA_DIR, 'meta.json');
  if (!meta?.sources.stations.lastSuccess) {
    console.error('stations data has never been fetched successfully');
    process.exit(1);
  }
} else {
  console.error('usage: cli.ts fetch-once | fetch-geometry | fetch-scheduled');
  process.exit(2);
}
