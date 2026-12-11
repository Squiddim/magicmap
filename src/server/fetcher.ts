import type { ItemStatus, MetaFile, ResortDetail, ResortsFile } from '../shared/types.js';
import { merge } from './merge.js';
import type { MapItem } from './sources/mapstate.js';
import { applyFacets, type FacetMap, type StationEntry } from './sources/stations.js';
import { readJson, recordSource, writeJsonAtomic } from './store.js';

export interface Sources {
  stations: () => Promise<StationEntry[]>;
  facets: () => Promise<FacetMap>;
  mapstate: () => Promise<MapItem[]>;
  realtime: () => Promise<Map<string, ItemStatus>>;
}
type Name = keyof Sources;

interface Raw<T> { fetchedAt: string; data: T }

export const INTERVALS_MS: Record<Name, number> = {
  stations: 10 * 60_000,
  realtime: 5 * 60_000,
  facets: 24 * 3_600_000,
  mapstate: 24 * 3_600_000,
};

/** A source that hangs must not block the serialised cycle chain forever. */
export const SOURCE_TIMEOUT_MS = 90_000;

function withTimeout<T>(p: Promise<T>, ms: number, name: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${name} timed out after ${ms} ms`)), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

const serialise = (name: Name, v: unknown) => (name === 'realtime' ? Object.fromEntries(v as Map<string, ItemStatus>) : v);

/**
 * Fetches the named sources (raw copies kept under raw/), then rebuilds the output
 * files from the latest raw copy of every source. Failed sources keep their last raw copy.
 */
export async function runCycle(
  dir: string,
  sources: Sources,
  which: Name[],
  opts: { now?: Date; aliases?: Record<string, string>; log?: (msg: string) => void; timeoutMs?: number } = {},
): Promise<void> {
  const now = opts.now ?? new Date();
  const timeoutMs = opts.timeoutMs ?? SOURCE_TIMEOUT_MS;
  const log = opts.log ?? (() => {});
  for (const name of which) {
    try {
      const data: unknown = await withTimeout<unknown>(sources[name](), timeoutMs, name);
      await writeJsonAtomic(dir, `raw/${name}.json`, { fetchedAt: now.toISOString(), data: serialise(name, data) });
      await recordSource(dir, name, { ok: true }, now);
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      log(`source ${name} failed: ${error}`);
      await recordSource(dir, name, { ok: false, error }, now);
    }
  }

  const stations = await readJson<Raw<StationEntry[]>>(dir, 'raw/stations.json');
  const items = await readJson<Raw<MapItem[]>>(dir, 'raw/mapstate.json');
  if (!stations || !items) return;
  const facets = await readJson<Raw<FacetMap>>(dir, 'raw/facets.json');
  const rt = await readJson<Raw<Record<string, ItemStatus>>>(dir, 'raw/realtime.json');

  const result = merge(
    applyFacets(stations.data, facets?.data ?? {}),
    items.data,
    new Map(Object.entries(rt?.data ?? {})),
    opts.aliases ?? {},
    new Date(stations.fetchedAt),
  );
  if (result.unmatched.length) log(`unmatched resorts: ${result.unmatched.join(', ')}`);
  for (const d of result.details) await writeJsonAtomic(dir, `resorts/${d.id}.json`, d);
  await writeJsonAtomic(dir, 'resorts.json', result.resorts);
  await writeJsonAtomic(dir, 'status.json', result.status);
}

/** Runs a full cycle now, then each source on its interval; slope/lift lines when due. Cycles never overlap. Returns stop(). */
export function startScheduler(
  dir: string,
  sources: Sources,
  opts: { aliases?: Record<string, string>; log?: (msg: string) => void; geometry?: GeometryFetcher } = {},
): () => void {
  let chain: Promise<void> = Promise.resolve();
  const run = (job: () => Promise<void>) => {
    chain = chain.then(job).catch((e) => opts.log?.(`cycle failed: ${e instanceof Error ? e.message : String(e)}`));
  };
  const enqueue = (which: Name[]) => run(() => runCycle(dir, sources, which, opts));
  const geometryIfDue = () =>
    run(async () => {
      if (!opts.geometry || !geometryDue(await readJson<MetaFile>(dir, 'meta.json'), new Date())) return;
      await runGeometry(dir, opts.geometry, opts);
    });
  enqueue(['mapstate', 'facets', 'stations', 'realtime']);
  geometryIfDue();
  const timers = (Object.keys(INTERVALS_MS) as Name[]).map((n) => setInterval(() => enqueue([n]), INTERVALS_MS[n]));
  timers.push(setInterval(geometryIfDue, 3_600_000));
  return () => timers.forEach(clearInterval);
}

export type GeometryFetcher = (details: ResortDetail[]) => Promise<Map<string, GeoJSON.FeatureCollection>>;

/** Manual, once-a-season: downloads slope/lift lines for the current resort details into geometry/<id>.geojson. */
export async function runGeometry(
  dir: string,
  fetchGeometry: GeometryFetcher,
  opts: { now?: Date; log?: (msg: string) => void } = {},
): Promise<void> {
  const now = opts.now ?? new Date();
  const resorts = await readJson<ResortsFile>(dir, 'resorts.json');
  if (!resorts) throw new Error('no resort data yet — run fetch-once first');
  const details: ResortDetail[] = [];
  for (const r of resorts.resorts) {
    const d = await readJson<ResortDetail>(dir, `resorts/${r.id}.json`);
    if (d) details.push(d);
  }
  try {
    const geometry = await fetchGeometry(details);
    for (const [id, fc] of geometry) await writeJsonAtomic(dir, `geometry/${id}.geojson`, fc);
    opts.log?.(`geometry written for ${geometry.size} of ${details.length} resorts`);
    await recordSource(dir, 'geometry', { ok: true }, now);
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    opts.log?.(`geometry failed: ${error}`);
    await recordSource(dir, 'geometry', { ok: false, error }, now);
  }
}

export const GEOMETRY_MAX_AGE_MS = 7 * 24 * 3_600_000;

/** Lines are due when never downloaded or older than a week. */
export function geometryDue(meta: MetaFile | null, now: Date): boolean {
  const last = meta?.sources?.geometry?.lastSuccess;
  return !last || now.getTime() - Date.parse(last) > GEOMETRY_MAX_AGE_MS;
}

const SLOW_SOURCES: Name[] = ['facets', 'mapstate'];

/** For one-shot scheduled runs: status sources every run, slow sources when older than their interval. */
export function dueSources(meta: MetaFile | null, now: Date): Name[] {
  return (['stations', 'realtime', ...SLOW_SOURCES] as Name[]).filter((n) => {
    if (!SLOW_SOURCES.includes(n)) return true;
    const last = meta?.sources?.[n]?.lastSuccess;
    return !last || now.getTime() - Date.parse(last) >= INTERVALS_MS[n] - 30 * 60_000;
  });
}
