import { gunzipSync } from 'node:zlib';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import type { ResortDetail } from '../../shared/types.js';

export const TILESETS = {
  slopes: 'mmc-resalocal.magic-pass-alpin-ski-trails',
  lifts: 'mmc-resalocal.magic-pass-lifts',
} as const;
const ZOOM = 12;

export interface TileId { x: number; y: number; z: number }

export function tileForPoint(lat: number, lng: number, z: number): TileId {
  const n = 2 ** z;
  const x = Math.floor(((lng + 180) / 360) * n);
  const r = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  return { x, y, z };
}

/** Distinct tiles covering the points, each padded by `pad` tiles in every direction. */
export function tilesForPoints(points: Array<{ lat: number; lng: number }>, z: number, pad: number): TileId[] {
  const seen = new Map<string, TileId>();
  for (const p of points) {
    const t = tileForPoint(p.lat, p.lng, z);
    for (let dx = -pad; dx <= pad; dx++) {
      for (let dy = -pad; dy <= pad; dy++) {
        const id = { x: t.x + dx, y: t.y + dy, z };
        seen.set(`${id.x}/${id.y}`, id);
      }
    }
  }
  return [...seen.values()];
}

/** [west, south, east, north] */
export function tileBounds(t: TileId): [number, number, number, number] {
  const n = 2 ** t.z;
  const lng = (x: number) => (x / n) * 360 - 180;
  const lat = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return [lng(t.x), lat(t.y + 1), lng(t.x + 1), lat(t.y)];
}

/** Line features of every layer in the tile, as lon/lat GeoJSON; polygons are skipped. */
export function decodeTile(buf: Uint8Array, t: TileId): GeoJSON.Feature[] {
  const bytes = buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf) : buf;
  const tile = new VectorTile(new PbfReader(bytes));
  const out: GeoJSON.Feature[] = [];
  for (const layer of Object.values(tile.layers)) {
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      if (f.type !== 2) continue; // 2 = LineString
      out.push(f.toGeoJSON(t.x, t.y, t.z) as GeoJSON.Feature);
    }
  }
  return out;
}

function lines(g: GeoJSON.Geometry): GeoJSON.Position[][] {
  if (g.type === 'LineString') return [g.coordinates];
  if (g.type === 'MultiLineString') return g.coordinates;
  return [];
}

/** Features grouped per resort (by item uuid); pieces of one item become one MultiLineString with `itemId`. */
export function joinFeatures(features: GeoJSON.Feature[], details: ResortDetail[]): Map<string, GeoJSON.FeatureCollection> {
  const owner = new Map<string, { resort: string; kind: 'lift' | 'slope' }>();
  for (const d of details) {
    for (const l of d.lifts) owner.set(l.id, { resort: d.id, kind: 'lift' });
    for (const s of d.slopes) owner.set(s.id, { resort: d.id, kind: 'slope' });
  }
  const pieces = new Map<string, GeoJSON.Position[][]>();
  for (const f of features) {
    const id = String(f.properties?.uuid ?? '');
    if (!owner.has(id)) continue;
    const list = pieces.get(id) ?? [];
    list.push(...lines(f.geometry));
    pieces.set(id, list);
  }
  const out = new Map<string, GeoJSON.FeatureCollection>();
  for (const [id, coords] of pieces) {
    const { resort, kind } = owner.get(id)!;
    const fc = out.get(resort) ?? { type: 'FeatureCollection', features: [] };
    fc.features.push({
      type: 'Feature',
      properties: { itemId: id, kind },
      geometry: coords.length === 1 ? { type: 'LineString', coordinates: coords[0]! } : { type: 'MultiLineString', coordinates: coords },
    });
    out.set(resort, fc);
  }
  return out;
}

export interface GeometryOptions {
  /** Public Mapbox token of the map site (see fetchMapboxToken). */
  token: string;
  fetchFn?: typeof fetch;
  delayMs?: number;
  pad?: number;
  log?: (msg: string) => void;
}

/** Downloads the slope/lift tiles around every resort's items and returns line geometry per resort id. */
export async function fetchGeometry(details: ResortDetail[], opts: GeometryOptions): Promise<Map<string, GeoJSON.FeatureCollection>> {
  const fetchFn = opts.fetchFn ?? fetch;
  const delayMs = opts.delayMs ?? 200;
  const points = details.flatMap((d) => [...d.lifts, ...d.slopes]);
  const tiles = tilesForPoints(points, ZOOM, opts.pad ?? 1);
  const features: GeoJSON.Feature[] = [];
  let n = 0;
  for (const t of tiles) {
    for (const ts of Object.values(TILESETS)) {
      const url = `https://api.mapbox.com/v4/${ts}/${t.z}/${t.x}/${t.y}.vector.pbf?access_token=${encodeURIComponent(opts.token)}`;
      const res = await fetchFn(url, { headers: { Referer: 'https://map.magicpass.ch/' } });
      if (res.status === 404 || res.status === 204) continue;
      if (!res.ok) throw new Error(`tile ${ts} ${t.z}/${t.x}/${t.y} -> ${res.status}`);
      features.push(...decodeTile(new Uint8Array(await res.arrayBuffer()), t));
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    }
    if (++n % 50 === 0) opts.log?.(`geometry: ${n}/${tiles.length} tiles`);
  }
  return joinFeatures(features, details);
}
