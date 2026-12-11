import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dueSources, geometryDue, runCycle, runGeometry, type Sources } from '../src/server/fetcher.js';
import { readJson } from '../src/server/store.js';
import { extractItems } from '../src/server/sources/mapstate.js';
import { parseNuxtState } from '../src/server/sources/nuxt.js';
import { parseRealtime } from '../src/server/sources/realtime.js';
import { parseStations } from '../src/server/sources/stations.js';
import type { MetaFile, ResortDetail, ResortsFile, StatusFile } from '../src/shared/types.js';

const fx = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
const stations = parseStations(fx('stations.html'));
const items = extractItems(parseNuxtState(fx('map.html')));
const realtime = parseRealtime(JSON.parse(fx('realtime.json')));

const working = (): Sources => ({
  stations: async () => structuredClone(stations),
  facets: async () => ({ Anzère: ['large', 'black'] }),
  mapstate: async () => items,
  realtime: async () => realtime,
});
const ALL = ['stations', 'facets', 'mapstate', 'realtime'] as const;
const T1 = new Date('2026-12-11T10:00:00Z');
const T2 = new Date('2026-12-11T10:10:00Z');

describe('runCycle', () => {
  it('writes resorts, status, details and meta', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mp-fetch-'));
    await runCycle(dir, working(), [...ALL], { now: T1 });
    const status = (await readJson<StatusFile>(dir, 'status.json'))!;
    expect(status.updatedAt).toBe(T1.toISOString());
    expect(status.resorts).toHaveLength(95);
    const resorts = (await readJson<ResortsFile>(dir, 'resorts.json'))!;
    expect(resorts.resorts.find((r) => r.name === 'Anzère')!.size).toBe('large');
    expect(await readJson<ResortDetail>(dir, 'resorts/anzere.json')).not.toBeNull();
    expect((await readJson<MetaFile>(dir, 'meta.json'))!.sources.stations.lastSuccess).toBe(T1.toISOString());
  });

  it('keeps the last good status when the stations page breaks', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mp-fetch-'));
    await runCycle(dir, working(), [...ALL], { now: T1 });
    const broken = { ...working(), stations: async () => { throw new Error('0 resorts'); } };
    await runCycle(dir, broken, ['stations', 'realtime'], { now: T2 });
    const status = (await readJson<StatusFile>(dir, 'status.json'))!;
    expect(status.updatedAt).toBe(T1.toISOString());
    expect(status.resorts).toHaveLength(95);
    const meta = (await readJson<MetaFile>(dir, 'meta.json'))!;
    expect(meta.sources.stations).toMatchObject({ error: '0 resorts', lastSuccess: T1.toISOString(), lastError: T2.toISOString() });
    expect(meta.sources.realtime.lastSuccess).toBe(T2.toISOString());
  });

  it('still writes outputs when realtime is down, with unknown item status', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mp-fetch-'));
    const noRt = { ...working(), realtime: async () => { throw new Error('503'); } };
    await runCycle(dir, noRt, [...ALL], { now: T1 });
    expect(await readJson(dir, 'status.json')).not.toBeNull();
    const d = (await readJson<ResortDetail>(dir, 'resorts/grimentz-zinal.json'))!;
    expect(d.lifts.every((l) => l.status === 'unknown')).toBe(true);
  });

  it('writes nothing but meta before stations and map data have ever succeeded', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mp-fetch-'));
    const noMap = { ...working(), mapstate: async () => { throw new Error('down'); } };
    await runCycle(dir, noMap, [...ALL], { now: T1 });
    expect(await readJson(dir, 'status.json')).toBeNull();
    expect((await readJson<MetaFile>(dir, 'meta.json'))!.sources.mapstate.error).toBe('down');
  });

  it('gives up on a source that never answers so later cycles still run', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mp-fetch-'));
    const hung = { ...working(), realtime: () => new Promise<never>(() => {}) };
    await runCycle(dir, hung, [...ALL], { now: T1, timeoutMs: 50 });
    const meta = (await readJson<MetaFile>(dir, 'meta.json'))!;
    expect(meta.sources.realtime.error).toMatch(/timed out/);
    expect(await readJson(dir, 'status.json')).not.toBeNull();
  });
});

describe('runGeometry', () => {
  const fc = (id: string): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { itemId: id }, geometry: { type: 'LineString', coordinates: [[7, 46], [7.1, 46.1]] } }] });

  it('writes one geojson per resort from the current details', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mp-geo-'));
    await runCycle(dir, working(), [...ALL], { now: T1 });
    let seen = 0;
    await runGeometry(dir, async (details) => { seen = details.length; return new Map([['anzere', fc('L1')]]); }, { now: T2 });
    expect(seen).toBe(95);
    expect(await readJson(dir, 'geometry/anzere.geojson')).toEqual(fc('L1'));
    expect((await readJson<MetaFile>(dir, 'meta.json'))!.sources.geometry.lastSuccess).toBe(T2.toISOString());
  });

  it('keeps existing geometry and records the error when the download fails', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mp-geo-'));
    await runCycle(dir, working(), [...ALL], { now: T1 });
    await runGeometry(dir, async () => new Map([['anzere', fc('L1')]]), { now: T1 });
    await runGeometry(dir, async () => { throw new Error('tile 401'); }, { now: T2 });
    expect(await readJson(dir, 'geometry/anzere.geojson')).toEqual(fc('L1'));
    expect((await readJson<MetaFile>(dir, 'meta.json'))!.sources.geometry.error).toBe('tile 401');
  });

  it('refuses to run before resort details exist', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mp-geo-'));
    await expect(runGeometry(dir, async () => new Map(), { now: T1 })).rejects.toThrow(/fetch-once/);
  });
});

describe('geometryDue', () => {
  const meta = (lastSuccess: string | null): MetaFile => ({ sources: { geometry: { lastSuccess, lastError: null, error: null } } } as MetaFile);
  const now = new Date('2026-12-20T00:00:00Z');
  it('is due when lines were never downloaded', () => {
    expect(geometryDue(null, now)).toBe(true);
    expect(geometryDue(meta(null), now)).toBe(true);
  });
  it('is due after 7 days', () => {
    expect(geometryDue(meta('2026-12-12T23:00:00Z'), now)).toBe(true);
  });
  it('is not due within 7 days', () => {
    expect(geometryDue(meta('2026-12-14T00:00:00Z'), now)).toBe(false);
  });
});

describe('dueSources', () => {
  const now = new Date('2026-12-20T12:00:00Z');
  const meta = (o: Partial<Record<'stations' | 'facets' | 'mapstate' | 'realtime', string | null>>): MetaFile =>
    ({ sources: Object.fromEntries((['stations', 'facets', 'mapstate', 'realtime', 'geometry'] as const).map((k) => [k, { lastSuccess: (o as any)[k] ?? null, lastError: null, error: null }])) } as MetaFile);

  it('fetches everything on the first run', () => {
    expect(dueSources(null, now).sort()).toEqual(['facets', 'mapstate', 'realtime', 'stations']);
  });
  it('always fetches status, slow sources only once a day', () => {
    const fresh = '2026-12-20T06:00:00Z';
    expect(dueSources(meta({ stations: fresh, realtime: fresh, facets: fresh, mapstate: fresh }), now).sort()).toEqual(['realtime', 'stations']);
  });
  it('refetches slow sources after a day', () => {
    const old = '2026-12-19T11:00:00Z';
    expect(dueSources(meta({ stations: old, realtime: old, facets: old, mapstate: old }), now).sort()).toEqual(['facets', 'mapstate', 'realtime', 'stations']);
  });
});
