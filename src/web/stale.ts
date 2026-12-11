export const STALE_AFTER_MS = 30 * 60_000;

export function isStale(updatedAt: string, now: Date): boolean {
  const t = Date.parse(updatedAt);
  return Number.isNaN(t) || now.getTime() - t > STALE_AFTER_MS;
}
