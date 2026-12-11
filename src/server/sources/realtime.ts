import type { ItemStatus } from '../../shared/types.js';

export const REALTIME_URL = 'https://realtime.resalocal.com/api/v1/groups/uuids/by-status?groups=magic-pass';

/** Resalocal status codes: 2xx open, 1xx/3xx closed (incl. "will open"), >=500 no info. */
export function statusFromCode(code: number): ItemStatus {
  if (code >= 200 && code < 300) return 'open';
  if (code >= 100 && code < 400) return 'closed';
  return 'unknown';
}

/** `{ "<code>": [uuid…] }` → uuid → status. */
export function parseRealtime(json: unknown): Map<string, ItemStatus> {
  if (json === null || typeof json !== 'object' || Array.isArray(json)) throw new Error('realtime payload is not an object');
  const out = new Map<string, ItemStatus>();
  for (const [code, uuids] of Object.entries(json as Record<string, unknown>)) {
    if (!Array.isArray(uuids)) throw new Error(`realtime bucket ${code} is not a list`);
    const status = statusFromCode(Number(code));
    for (const u of uuids) out.set(String(u), status);
  }
  return out;
}

export async function fetchRealtime(fetchFn: typeof fetch = fetch): Promise<Map<string, ItemStatus>> {
  const res = await fetchFn(REALTIME_URL, { headers: { 'User-Agent': 'magicpass-map/0.1' } });
  if (!res.ok) throw new Error(`GET realtime -> ${res.status}`);
  return parseRealtime(await res.json());
}
