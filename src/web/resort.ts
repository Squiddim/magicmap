import type { Difficulty, ItemStatus, Lift, Slope } from '../shared/types.js';
import { COLOURS } from './marker.js';

export function itemColour(s: ItemStatus): string {
  return s === 'open' ? COLOURS.green : s === 'closed' ? COLOURS.red : '#8a8f98';
}

const STATUS_ORDER: Record<ItemStatus, number> = { open: 0, closed: 1, unknown: 2 };
const byStatusThenName = <T extends { status: ItemStatus; name: string }>(a: T, b: T) =>
  STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.name.localeCompare(b.name, 'de', { numeric: true });

/** Lifts grouped by type (types alphabetical); within a group open first, then name. */
export function groupLifts(lifts: Lift[]): Record<string, Lift[]> {
  const out: Record<string, Lift[]> = {};
  for (const l of [...lifts].sort((a, b) => a.type.localeCompare(b.type))) (out[l.type] ??= []).push(l);
  for (const k of Object.keys(out)) out[k]!.sort(byStatusThenName);
  return out;
}

export const DIFFICULTY_ORDER: Array<Difficulty | 'other'> = ['novice', 'easy', 'intermediate', 'advanced', 'route', 'other'];
export const DIFFICULTY_LABEL: Record<Difficulty | 'other', string> = {
  novice: 'Beginner', easy: 'Blue', intermediate: 'Red', advanced: 'Black', route: 'Ski route', other: 'Other',
};
export const DIFFICULTY_COLOUR: Record<Difficulty | 'other', string> = {
  novice: '#3aa655', easy: '#2b6fd6', intermediate: '#d93a3a', advanced: '#1d2330', route: '#e2a400', other: '#8a8f98',
};

/** Slopes grouped by difficulty in DIFFICULTY_ORDER; within a group open first, then name. */
export function groupSlopes(slopes: Slope[]): Record<string, Slope[]> {
  const out: Record<string, Slope[]> = {};
  for (const d of DIFFICULTY_ORDER) {
    const list = slopes.filter((s) => (s.difficulty ?? 'other') === d).sort(byStatusThenName);
    if (list.length) out[d] = list;
  }
  return out;
}

/** Resort routes live in the hash (`#/resort/<id>`) so a static host needs no rewrites. */
export function resortIdFromHash(hash: string): string | null {
  const m = /^#\/resort\/([^/]+)\/?$/.exec(hash);
  return m ? decodeURIComponent(m[1]!) : null;
}

export function resortHash(id: string): string {
  return `#/resort/${encodeURIComponent(id)}`;
}
