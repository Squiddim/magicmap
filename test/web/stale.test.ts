import { describe, expect, it } from 'vitest';
import { isStale } from '../../src/web/stale.js';

describe('isStale', () => {
  it('is stale after 30 minutes', () => {
    expect(isStale('2026-12-11T10:00:00Z', new Date('2026-12-11T10:31:00Z'))).toBe(true);
  });
  it('is fresh before 30 minutes', () => {
    expect(isStale('2026-12-11T10:00:00Z', new Date('2026-12-11T10:29:00Z'))).toBe(false);
  });
  it('treats an unparseable timestamp as stale', () => {
    expect(isStale('garbage', new Date())).toBe(true);
  });
});
