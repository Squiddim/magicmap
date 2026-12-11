import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseRealtime, statusFromCode } from '../../src/server/sources/realtime.js';

const json = JSON.parse(readFileSync(new URL('../fixtures/realtime.json', import.meta.url), 'utf8'));

describe('statusFromCode', () => {
  it('maps Resalocal status codes', () => {
    expect(statusFromCode(200)).toBe('open');
    expect(statusFromCode(201)).toBe('open');
    expect(statusFromCode(100)).toBe('closed');
    expect(statusFromCode(300)).toBe('closed');
    expect(statusFromCode(302)).toBe('closed');
    expect(statusFromCode(500)).toBe('unknown');
    expect(statusFromCode(501)).toBe('unknown');
  });
});

describe('parseRealtime', () => {
  const m = parseRealtime(json);
  it('indexes every uuid', () => {
    const total = Object.values(json as Record<string, string[]>).reduce((n, v) => n + v.length, 0);
    expect(m.size).toBe(total);
  });
  it('assigns statuses by bucket', () => {
    expect(m.get((json as Record<string, string[]>)['200']![0]!)).toBe('open');
    expect(m.get((json as Record<string, string[]>)['100']![0]!)).toBe('closed');
  });
  it('rejects a malformed payload', () => {
    expect(() => parseRealtime([1, 2])).toThrow();
  });
});
