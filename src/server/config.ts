import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Sources } from './fetcher.js';
import { fetchMapState } from './sources/mapstate.js';
import { fetchRealtime } from './sources/realtime.js';
import { fetchFacets, fetchStationList } from './sources/stations.js';

export const DATA_DIR = resolve(process.env.DATA_DIR ?? './data-out');
export const PORT = Number(process.env.PORT ?? 8080);
export const WEB_DIR = resolve(process.env.WEB_DIR ?? './dist/web');
const ALIASES_FILE = resolve(process.env.ALIASES_FILE ?? './data/resort-aliases.json');

export function loadAliases(): Record<string, string> {
  try {
    return JSON.parse(readFileSync(ALIASES_FILE, 'utf8')) as Record<string, string>;
  } catch {
    return {};
  }
}

export const liveSources: Sources = {
  stations: () => fetchStationList(),
  facets: () => fetchFacets(),
  mapstate: () => fetchMapState(),
  realtime: () => fetchRealtime(),
};

export const log = (msg: string) => console.log(`${new Date().toISOString()} ${msg}`);
