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

export function computeAutoPriceRange(
  visibleCandles: readonly { low: number; high: number; volume: number }[],
): { min: number; max: number; maxVol: number } {
  if (visibleCandles.length === 0) {
    return { min: 0, max: 1, maxVol: 1 };
  }
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let maxVol = 0;
  for (const c of visibleCandles) {
    if (c.low < min) min = c.low;
    if (c.high > max) max = c.high;
    if (c.volume > maxVol) maxVol = c.volume;
  }
  const span = Math.max(max - min, Math.abs(max) * 0.0005 || 1);
  const rawMin = min - span * 0.14;
  // Positive-price instruments must never pad into negative prices on wide-range charts (e.g., 1w).
  const safeMin = min > 0 ? Math.max(min * 0.05, rawMin) : rawMin;
  return {
    min: safeMin,
    max: max + span * 0.14,
    maxVol: Math.max(maxVol, 1e-9),
  };
}

