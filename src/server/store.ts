import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { MetaFile, SourceName } from '../shared/types.js';

let counter = 0;

/** Writes JSON via temp file + rename so readers never see a half-written file. */
export async function writeJsonAtomic(dir: string, rel: string, data: unknown): Promise<void> {
  const target = join(dir, rel);
  await mkdir(dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.${counter++}.tmp`;
  await writeFile(tmp, JSON.stringify(data));
  await rename(tmp, target);
}

export async function readJson<T>(dir: string, rel: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(join(dir, rel), 'utf8')) as T;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}

const SOURCES: SourceName[] = ['stations', 'facets', 'mapstate', 'realtime', 'geometry'];

export async function recordSource(
  dir: string,
  source: SourceName,
  result: { ok: true } | { ok: false; error: string },
  now: Date,
): Promise<void> {
  const meta = (await readJson<MetaFile>(dir, 'meta.json')) ?? ({ sources: {} } as MetaFile);
  for (const s of SOURCES) meta.sources[s] ??= { lastSuccess: null, lastError: null, error: null };
  const entry = meta.sources[source];
  if (result.ok) {
    entry.lastSuccess = now.toISOString();
    entry.error = null;
  } else {
    entry.lastError = now.toISOString();
    entry.error = result.error;
  }
  await writeJsonAtomic(dir, 'meta.json', meta);
}
