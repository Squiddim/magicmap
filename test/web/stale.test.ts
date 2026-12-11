import { describe, expect, it } from 'vitest';
import { isStale } from '../../src/web/stale.js';

describe('isStale', () => {
  it('is stale after 60 minutes', () => {
    expect(isStale('2026-12-11T10:00:00Z', new Date('2026-12-11T11:01:00Z'))).toBe(true);
  });
  it('is fresh before 60 minutes (scheduled refresh runs are often late)', () => {
    expect(isStale('2026-12-11T10:00:00Z', new Date('2026-12-11T10:59:00Z'))).toBe(false);
  });
  it('treats an unparseable timestamp as stale', () => {
    expect(isStale('garbage', new Date())).toBe(true);
  });
});
