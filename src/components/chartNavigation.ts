export interface PriceRange {
  min: number;
  max: number;
}
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Keep the price under the pointer fixed as the range changes. */
export function zoomPrice(range: PriceRange, yFraction: number, factor: number): PriceRange {
  const ratio = clamp(yFraction, 0, 1);
  const oldSpan = range.max - range.min;
  const anchor = range.max - ratio * oldSpan;
  const span = clamp(
    oldSpan * factor,
    Math.max(1e-12, Math.abs(anchor) * 1e-9),
    Math.max(1e10, Math.abs(anchor) * 1e8),
  );
  return { min: anchor - (1 - ratio) * span, max: anchor + ratio * span };
}

export function zoomTime(
  total: number,
  start: number,
  end: number,
  bars: number,
  fraction: number,
  factor: number,
) {
  const nextBars = clamp(Math.round(bars * factor), 18, 360);
  const anchor = start + clamp(fraction, 0, 1) * (end - start);
  const nextStart = clamp(
    Math.round(anchor - clamp(fraction, 0, 1) * Math.min(nextBars, total)),
    0,
    Math.max(0, total - nextBars),
  );
  return { bars: nextBars, end: Math.min(total, nextStart + nextBars) };
}

export function barAtOrBefore<T extends { openTime: number }>(candles: readonly T[], timestamp: number) {
  let lo = 0,
    hi = candles.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (candles[mid].openTime <= timestamp) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}
