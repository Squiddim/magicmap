import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readJson, recordSource, writeJsonAtomic } from '../src/server/store.js';
import type { MetaFile } from '../src/shared/types.js';

const tmp = () => mkdtempSync(join(tmpdir(), 'mp-store-'));

describe('store', () => {
  it('round-trips JSON into nested dirs without leaving temp files', async () => {
    const dir = tmp();
    await writeJsonAtomic(dir, 'resorts/a.json', { a: 1 });
    expect(await readJson(dir, 'resorts/a.json')).toEqual({ a: 1 });
    expect(readdirSync(join(dir, 'resorts'))).toEqual(['a.json']);
  });

  it('returns null for a missing file', async () => {
    expect(await readJson(tmp(), 'nope.json')).toBeNull();
  });

  it('records success and errors per source', async () => {
    const dir = tmp();
    await recordSource(dir, 'stations', { ok: true }, new Date('2026-12-11T10:00:00Z'));
    await recordSource(dir, 'stations', { ok: false, error: 'boom' }, new Date('2026-12-11T10:10:00Z'));
    const meta = (await readJson<MetaFile>(dir, 'meta.json'))!;
    expect(meta.sources.stations).toEqual({ lastSuccess: '2026-12-11T10:00:00.000Z', lastError: '2026-12-11T10:10:00.000Z', error: 'boom' });
    expect(meta.sources.realtime).toEqual({ lastSuccess: null, lastError: null, error: null });
  });
});
