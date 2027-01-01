import { normalizeStoreName } from './branding';

export function nameStamp(value: unknown): string {
  if (typeof value !== 'string') return '';
  const time = Date.parse(value);
  return Number.isFinite(time) && time > 0 ? new Date(time).toISOString() : '';
}

/** Missing legacy timestamps rank below explicit edits; ties prefer cloud. */
export function mergeStoreName(local: any, cloud: any) {
  const l = nameStamp(local?.storeNameUpdatedAt);
  const c = nameStamp(cloud?.storeNameUpdatedAt);
  const localWins = Boolean(local?.storeName) && (!cloud?.storeName || ((Date.parse(l) || 0) > (Date.parse(c) || 0)));
  const winner = localWins ? local : cloud;
  return {
    storeName: normalizeStoreName(winner?.storeName || local?.storeName),
    storeNameUpdatedAt: localWins ? l : c,
  };
}

export function nextNameStamp(previous: string, now = Date.now()): string {
  return new Date(Math.max(now, (Date.parse(previous) || 0) + 1)).toISOString();
}
