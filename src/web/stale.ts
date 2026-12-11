/** Data is refreshed by a scheduled job every 15 min that often runs late. */
export const STALE_AFTER_MS = 60 * 60_000;

export function isStale(updatedAt: string, now: Date): boolean {
  const t = Date.parse(updatedAt);
  return Number.isNaN(t) || now.getTime() - t > STALE_AFTER_MS;
}
