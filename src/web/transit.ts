import type { LatLng } from './geo.js';

/**
 * Public-transport travel times from transport.opendata.ch (Swiss national timetable, no API key,
 * CORS enabled). The service is shared and asks clients to cache, so results are kept in
 * localStorage per start point, resort and departure, and only a few requests run at once.
 */

export const API = 'https://transport.opendata.ch/v1';
const CACHE_PREFIX = 'magicmap-tt:v1:';
const CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60_000;
const CONCURRENCY = 3;
const DEPART_HOUR = 8;

export interface Travel { minutes: number; transfers: number }
/** null = no connection found; undefined = not fetched (yet). */
export type TravelResult = Travel | null;

/** "00d01:23:00" → 83 */
export function parseDuration(d: string | null | undefined): number | null {
  const m = /^(\d+)d(\d{2}):(\d{2}):(\d{2})$/.exec(d ?? '');
  if (!m) return null;
  return Number(m[1]) * 1440 + Number(m[2]) * 60 + Number(m[3]) + (Number(m[4]) >= 30 ? 1 : 0);
}

/** The next Saturday (today if it's Saturday before the departure hour), as YYYY-MM-DD in local time. */
export function travelDay(now: Date): string {
  const d = new Date(now);
  let add = (6 - d.getDay() + 7) % 7;
  if (add === 0 && d.getHours() >= DEPART_HOUR) add = 7;
  d.setDate(d.getDate() + add);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export const departTime = () => `${String(DEPART_HOUR).padStart(2, '0')}:00`;

/** Local departure date (YYYY-MM-DD) and time (HH:MM). */
export interface Departure { day: string; time: string }

/** Default: next Saturday at 08:00. */
export function defaultDeparture(now: Date): Departure {
  return { day: travelDay(now), time: departTime() };
}

export function isDeparture(v: unknown): v is Departure {
  const d = v as Departure;
  return !!d && /^\d{4}-\d{2}-\d{2}$/.test(d.day ?? '') && /^\d{2}:\d{2}$/.test(d.time ?? '');
}

/** Round to ~1 km so nearby start points share cache entries. */
const coord = (p: LatLng) => `${p.lat.toFixed(2)},${p.lng.toFixed(2)}`;
const precise = (p: LatLng) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;

export function cacheKey(from: LatLng, resortId: string, dep: Departure): string {
  return `${CACHE_PREFIX}${coord(from)}:${resortId}:${dep.day}T${dep.time.replace(':', '')}`;
}

export function connectionsUrl(from: LatLng, to: LatLng, dep: Departure): string {
  const q = new URLSearchParams({ from: precise(from), to: precise(to), date: dep.day, time: dep.time, limit: '4' });
  for (const f of ['connections/duration', 'connections/transfers', 'connections/sections/journey/category']) q.append('fields[]', f);
  return `${API}/connections?${q}`;
}

interface Connection {
  duration?: string | null;
  transfers?: number | null;
  sections?: Array<{ journey?: unknown }> | null;
}
interface ConnectionsResponse { connections?: Connection[] }

/** `transfers` when the API gives it, else vehicle legs minus one. */
function transfers(c: Connection): number {
  if (typeof c.transfers === 'number') return c.transfers;
  const rides = (c.sections ?? []).filter((s) => s.journey).length;
  return Math.max(0, rides - 1);
}

/** Fastest of the returned connections, or null when there is none. */
export function fastest(res: ConnectionsResponse): TravelResult {
  let best: Travel | null = null;
  for (const c of res.connections ?? []) {
    const minutes = parseDuration(c.duration);
    if (minutes === null) continue;
    if (!best || minutes < best.minutes) best = { minutes, transfers: transfers(c) };
  }
  return best;
}

export function formatMinutes(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}

function readCache(key: string): TravelResult | undefined {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return undefined;
    const v = JSON.parse(raw) as { at: number; t: TravelResult };
    return Date.now() - v.at < CACHE_MAX_AGE_MS ? v.t : undefined;
  } catch {
    return undefined;
  }
}

function writeCache(key: string, t: TravelResult): void {
  try {
    localStorage.setItem(key, JSON.stringify({ at: Date.now(), t }));
  } catch {
    // storage full or blocked: just don't cache
  }
}

/** Drop entries for past travel days so localStorage doesn't fill up. */
export function pruneCache(today: string): void {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (!k?.startsWith(CACHE_PREFIX)) continue;
      const day = k.slice(k.lastIndexOf(':') + 1, k.lastIndexOf(':') + 11);
      if (day < today) localStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}

export interface Target { id: string; lat: number; lng: number }

/**
 * Fetches travel times from `from` to each target, cached, a few at a time. Calls `onResult` as each
 * arrives. Starting a new run (another start point) cancels the previous one.
 */
export class TravelTimes {
  private results = new Map<string, TravelResult>();
  /** Targets queued or in flight in the current run, so overlapping requests don't fetch twice. */
  private pending = new Set<string>();
  private run = 0;
  private from: LatLng | null = null;
  private dep: Departure = defaultDeparture(new Date());

  constructor(private onResult: () => void, private fetcher: typeof fetch = (...a) => fetch(...a)) {
    const n = new Date();
    pruneCache(`${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`);
  }

  get departure(): Departure {
    return this.dep;
  }

  /** New departure time: forget results and stop fetching for the old one. */
  setDeparture(dep: Departure): void {
    if (dep.day === this.dep.day && dep.time === this.dep.time) return;
    this.dep = dep;
    this.reset();
  }

  private reset(): void {
    this.run++;
    this.results.clear();
    this.pending.clear();
    this.onResult();
  }

  get(id: string): TravelResult | undefined {
    return this.results.get(id);
  }

  get label(): string {
    const d = new Date(`${this.dep.day}T00:00:00`);
    return `${d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })} ${this.dep.time}`;
  }

  /** New start point: forget results and stop fetching for the old one. */
  setStart(from: LatLng | null): void {
    if (this.from && from && precise(this.from) === precise(from)) return;
    this.from = from;
    this.reset();
  }

  /** Fetches whatever of `targets` isn't known yet (in the given order). */
  async request(targets: Target[]): Promise<void> {
    const from = this.from;
    if (!from) return;
    const run = this.run;
    const queue: Target[] = [];
    let cached = false;
    for (const t of targets) {
      if (this.results.has(t.id) || this.pending.has(t.id)) continue;
      const hit = readCache(cacheKey(from, t.id, this.dep));
      if (hit !== undefined) {
        this.results.set(t.id, hit);
        cached = true;
      } else {
        queue.push(t);
        this.pending.add(t.id);
      }
    }
    if (cached) this.onResult();
    const worker = async () => {
      for (let t = queue.shift(); t && run === this.run; t = queue.shift()) {
        if (this.results.has(t.id)) continue;
        const result = await this.fetchOne(from, t);
        if (run !== this.run) return;
        this.pending.delete(t.id);
        if (result === undefined) continue; // network/server error: leave unknown, retry next time
        this.results.set(t.id, result);
        writeCache(cacheKey(from, t.id, this.dep), result);
        this.onResult();
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  }

  private async fetchOne(from: LatLng, t: Target): Promise<TravelResult | undefined> {
    try {
      const r = await this.fetcher(connectionsUrl(from, t, this.dep));
      if (!r.ok) return undefined;
      return fastest((await r.json()) as ConnectionsResponse);
    } catch {
      return undefined;
    }
  }
}

export interface Place { name: string; lat: number; lng: number }

/** Station / address suggestions for the start-location box. */
export async function searchPlaces(query: string, fetcher: typeof fetch = (...a) => fetch(...a)): Promise<Place[]> {
  if (query.trim().length < 2) return [];
  try {
    const r = await fetcher(`${API}/locations?${new URLSearchParams({ query: query.trim() })}`);
    if (!r.ok) return [];
    type Coord = { x?: number | null; y?: number | null };
    const j = (await r.json()) as { stations?: Array<{ name?: string; coordinate?: Coord; coordinates?: Coord }> };
    return (j.stations ?? []).flatMap((s) => {
      const c = s.coordinate ?? s.coordinates;
      const x = c?.x;
      const y = c?.y;
      // the API's coordinate is WGS84 with x = latitude, y = longitude
      return s.name && typeof x === 'number' && typeof y === 'number' ? [{ name: s.name, lat: x, lng: y }] : [];
    });
  } catch {
    return [];
  }
}
