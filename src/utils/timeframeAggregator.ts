import {
  LIVE_TIMEFRAMES,
  type LiveCandle,
  type LiveTimeframe,
  type SeriesContinuityReport,
  type SeriesDiscontinuity,
  type TimeBasis,
  type TimeframeCapability,
} from '../types/liveMarking';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;
// 1970-01-01 was Thursday; Monday 1970-01-05 00:00 UTC is +4 days from epoch
const MONDAY_OFFSET_MS = 4 * DAY_MS;

export const TIMEFRAME_APPROX_MS: Record<LiveTimeframe, number> = {
  '1m': MINUTE_MS,
  '5m': 5 * MINUTE_MS,
  '15m': 15 * MINUTE_MS,
  '30m': 30 * MINUTE_MS,
  '1h': HOUR_MS,
  '2h': 2 * HOUR_MS,
  '4h': 4 * HOUR_MS,
  '12h': 12 * HOUR_MS,
  '1d': DAY_MS,
  '1w': WEEK_MS,
  '1M': 30 * DAY_MS,
};

/**
 * Valid aggregation fallback chains in priority order (largest divisor first for performance & history depth).
 */
const AGGREGATION_SOURCES: Record<LiveTimeframe, readonly LiveTimeframe[]> = {
  '1m': [],
  '5m': ['1m'],
  '15m': ['5m', '1m'],
  '30m': ['15m', '5m', '1m'],
  '1h': ['30m', '15m', '5m', '1m'],
  '2h': ['1h', '30m', '15m', '5m'],
  '4h': ['2h', '1h', '30m', '15m'],
  '12h': ['4h', '2h', '1h', '30m'],
  '1d': ['12h', '4h', '2h', '1h'],
  '1w': ['1d', '12h', '4h', '1h'],
  '1M': ['1d', '12h', '4h', '1h'],
};

export function getTimeBasisForCapability(
  capability?: Pick<TimeframeCapability, 'mode'> | null,
): TimeBasis {
  return capability?.mode === 'aggregated' ? 'calendar-resampled' : 'provider-native';
}

export function getCloseBoundaryTimeMs(closeTimeMs: number): number {
  return closeTimeMs + 1;
}

/** A documented gap before a complete native bar is not a gap inside that bar. */
export function isCompleteStudyEvidenceBar(bar: LiveCandle): boolean {
  return bar.isClosed && !bar.isPartial && !bar.hasConflict && (!bar.hasGap || (bar.gapBeforeMs ?? 0) > 0);
}

export function areContiguousStudyEvidenceBars(previous: LiveCandle, current: LiveCandle): boolean {
  return isCompleteStudyEvidenceBar(previous) && isCompleteStudyEvidenceBar(current) &&
    current.openTime === getCloseBoundaryTimeMs(previous.closeTime);
}

/**
 * Returns the UTC-aligned [bucketStart, bucketEndExclusive] for any timestamp and target timeframe.
 */
export function getUtcBucketBounds(
  timestampMs: number,
  timeframe: LiveTimeframe,
): { start: number; endExclusive: number } {
  if (timeframe === '1M') {
    const d = new Date(timestampMs);
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth();
    const start = Date.UTC(y, m, 1, 0, 0, 0, 0);
    const endExclusive = Date.UTC(y, m + 1, 1, 0, 0, 0, 0);
    return { start, endExclusive };
  }

  if (timeframe === '1w') {
    const shifted = timestampMs - MONDAY_OFFSET_MS;
    const weekIdx = Math.floor(shifted / WEEK_MS);
    const start = weekIdx * WEEK_MS + MONDAY_OFFSET_MS;
    return { start, endExclusive: start + WEEK_MS };
  }

  const step = TIMEFRAME_APPROX_MS[timeframe];
  const start = Math.floor(timestampMs / step) * step;
  return { start, endExclusive: start + step };
}

/**
 * Determines whether a Hyperliquid interval bar is closed at `nowMs`.
 * Hyperliquid candle `T` is inclusive end ms (e.g. openTime + duration - 1).
 * Confirmation occurs strictly at the exclusive boundary `T + 1 <= nowMs` (`nowMs > closeTimeMs`).
 */
export function isCandleClosedAt(closeTimeMs: number, nowMs: number = Date.now()): boolean {
  return nowMs > closeTimeMs;
}

function hasKnownActivity(c: LiveCandle): boolean {
  return !c.activityUnknown && Number.isFinite(c.volume) && c.volume >= 0 &&
    Number.isSafeInteger(c.trades) && c.trades >= 0;
}

function isCarryForward(c: LiveCandle): boolean {
  return c.volume === 0 && c.trades === 0 && !c.activityUnknown &&
    c.open === c.high && c.high === c.low && c.low === c.close;
}

/**
 * Aggregates smaller-timeframe candles into UTC-aligned buckets for `targetTf`.
 * Preserves causal accuracy:
 * - An aggregated bar is strictly `isClosed: true` ONLY when `nowMs >= bucket.endExclusive`,
 *   all constituent bars are closed, there are zero interior gaps, the trailing bar closes at
 *   `bucket.endExclusive - 1`, and fixed-interval buckets have complete leading coverage.
 * - Incomplete constituents (e.g., minutes :00 + :14 alone for 15m) NEVER yield `isClosed: true`.
 */
export function aggregateCandlesUtc(
  sourceCandles: readonly LiveCandle[],
  targetTf: LiveTimeframe,
  sourceTf: LiveTimeframe,
  nowMs: number = Date.now(),
): LiveCandle[] {
  if (sourceCandles.length === 0) return [];
  const deduped = new Map<number, LiveCandle>();
  const disputed = new Set<number>();
  for (const c of sourceCandles) {
    const prior = deduped.get(c.openTime);
    if (prior?.hasConflict) continue;
    if (c.hasConflict) { deduped.set(c.openTime, c); continue; }
    if (prior && isCompleteStudyEvidenceBar(prior)) {
      if (!isCompleteStudyEvidenceBar(c)) continue;
      if (prior.closeTime !== c.closeTime || prior.open !== c.open || prior.high !== c.high ||
          prior.low !== c.low || prior.close !== c.close) disputed.add(c.openTime);
    }
    const keepUnobserved = prior && isCompleteStudyEvidenceBar(prior) &&
      isCompleteStudyEvidenceBar(c) && prior.scheduledOpenObserved === false;
    deduped.set(c.openTime, keepUnobserved ? {...c,scheduledOpenObserved:false} : c);
  }
  const sorted = Array.from(deduped.values()).sort((a, b) => a.openTime - b.openTime);
  const buckets = new Map<
    number,
    {
      start: number;
      endExclusive: number;
      items: LiveCandle[];
    }
  >();

  for (const candle of sorted) {
    const { start, endExclusive } = getUtcBucketBounds(candle.openTime, targetTf);
    let bucket = buckets.get(start);
    if (!bucket) {
      bucket = { start, endExclusive, items: [] };
      buckets.set(start, bucket);
    }
    bucket.items.push(candle);
  }

  const out: LiveCandle[] = [];
  const orderedStarts = Array.from(buckets.keys()).sort((a, b) => a - b);


  for (let bucketIdx = 0; bucketIdx < orderedStarts.length; bucketIdx += 1) {
    const start = orderedStarts[bucketIdx];
    const bucket = buckets.get(start)!;
    const items = bucket.items;
    const first = items[0];
    const last = items[items.length - 1];
    // A flat, explicitly empty interval carries the prior price. It covers
    // time but cannot supply a trade price in a bucket that has real trades.
    // For wholly empty windows retain the provider's original price path.
    const hasTrades = items.some(c => (Number.isSafeInteger(c.trades) && c.trades > 0) ||
      (Number.isFinite(c.volume) && c.volume > 0));
    let firstPrice: LiveCandle | undefined;
    let lastPrice: LiveCandle | undefined;
    let high = -Infinity;
    let low = Infinity;
    let volume = 0;
    let trades = 0;
    let activityUnknown = false;
    let hasInteriorGap = false;
    let anyOpenConstituent = false;
    let anyPartialConstituent = false;
    let hasConflict = false;
    const sourceGapBeforeMs = first.hasGap ? first.gapBeforeMs ?? 0 : 0;

    for (let idx = 0; idx < items.length; idx += 1) {
      const c = items[idx];
      if (!hasTrades || !isCarryForward(c)) {
        firstPrice ??= c;
        lastPrice = c;
        if (c.high > high) high = c.high;
        if (c.low < low) low = c.low;
      }
      if (!hasKnownActivity(c)) activityUnknown = true;
      if (Number.isFinite(c.volume) && c.volume >= 0) volume += c.volume;
      if (Number.isSafeInteger(c.trades) && c.trades >= 0) trades += c.trades;
      if (!c.isClosed) {
        anyOpenConstituent = true;
      }
      if (c.isPartial) {
        anyPartialConstituent = true;
      }
      if (disputed.has(c.openTime) || c.hasConflict) hasConflict = true;
      if (hasConflict || (c.hasGap && (idx !== 0 || sourceGapBeforeMs <= 0))) {
        hasInteriorGap = true;
      }
      const sourceBounds = getUtcBucketBounds(c.openTime, sourceTf);
      if (c.openTime !== sourceBounds.start || c.closeTime + 1 !== sourceBounds.endExclusive ||
          c.closeTime >= bucket.endExclusive) {
        hasInteriorGap = true;
      }
      if (idx > 0) {
        const prev = items[idx - 1];
        if (c.openTime !== prev.closeTime + 1) {
          hasInteriorGap = true;
        }
      }
    }

    const closeTime = bucket.endExclusive - 1;
    const missingHead = first.openTime > bucket.start;
    const missingTail = last.closeTime + 1 < bucket.endExclusive;
    const prevBucketGapMs = bucketIdx > 0 ? Math.max(0, bucket.start - out[bucketIdx - 1].closeTime - 1) : 0;
    const gapBeforeMs = Math.max(prevBucketGapMs, sourceGapBeforeMs);
    const hasGap = hasInteriorGap || missingHead || gapBeforeMs > 0;
    const isPartial =
      hasInteriorGap ||
      missingHead ||
      missingTail ||
      anyPartialConstituent ||
      anyOpenConstituent;
    const bucketCompleteByClock = nowMs >= bucket.endExclusive;
    const closed = bucketCompleteByClock && !anyOpenConstituent && !isPartial;

    out.push({
      openTime: bucket.start,
      closeTime,
      open: (firstPrice ?? first).open,
      high,
      low,
      close: (lastPrice ?? last).close,
      volume,
      trades,
      ...(activityUnknown ? { activityUnknown: true } : {}),
      isClosed: closed,
      aggregatedFrom: sourceTf,
      // OHLC may intentionally use a later traded child when the opening
      // child only carries a prior price. It is not a scheduled entry open.
      scheduledOpenObserved: first.openTime === bucket.start && !isCarryForward(first) &&
        first.scheduledOpenObserved !== false && firstPrice === first,
      timeBasis: 'calendar-resampled',
      firstKnownTime: closed ? bucket.endExclusive : undefined,
      isPartial,
      ...(hasConflict ? { hasConflict: true } : {}),
      hasGap,
      gapBeforeMs: gapBeforeMs > 0 ? gapBeforeMs : undefined,
    });
  }

  return out;
}

/**
 * Inspects a chronologically ordered candle series for temporal discontinuities / missing intervals.
 */
export function detectSeriesDiscontinuities(
  candles: readonly LiveCandle[],
  timeframe: LiveTimeframe,
  timeBasis: TimeBasis = 'provider-native',
  feed: string = 'hyperliquid',
  instrument: string = 'BTC',
): SeriesContinuityReport {
  const sorted = [...candles].sort((a, b) => a.openTime - b.openTime);
  const discontinuities: SeriesDiscontinuity[] = [];
  let incompleteBarCount = 0;

  for (let i = 0; i < sorted.length; i += 1) {
    const curr = sorted[i];
    if (curr.isPartial) incompleteBarCount += 1;
    if (i === 0) continue;
    const prev = sorted[i - 1];
    const expectedNextOpenTime = prev.closeTime + 1;
    if (curr.openTime > expectedNextOpenTime) {
      const gapMs = curr.openTime - expectedNextOpenTime;
      const gapDays = Number((gapMs / DAY_MS).toFixed(2));
      discontinuities.push({
        prevOpenTime: prev.openTime,
        prevCloseTime: prev.closeTime,
        nextOpenTime: curr.openTime,
        expectedNextOpenTime,
        gapMs,
        gapDays,
        reason: `${timeframe} (${timeBasis}) gap: expected open ${new Date(expectedNextOpenTime).toISOString()}, observed ${new Date(curr.openTime).toISOString()} (+${gapDays}d)`,
      });
    }
  }

  return {
    timeframe,
    timeBasis,
    feed,
    instrument,
    barCount: sorted.length,
    closedBarCount: sorted.filter((c) => c.isClosed).length,
    gapCount: discontinuities.length,
    incompleteBarCount,
    conflictBarCount: sorted.filter(bar => bar.hasConflict).length,
    discontinuities,
  };
}

/**
 * Given the set of intervals confirmed natively supported by Hyperliquid for an asset,
 * builds the capability table across all 11 target timeframes (`1m`..`1M`).
 */
export function buildTimeframeCapabilities(
  nativeSupported: ReadonlySet<LiveTimeframe>,
): Record<LiveTimeframe, TimeframeCapability> {
  const result = {} as Record<LiveTimeframe, TimeframeCapability>;

  for (const tf of LIVE_TIMEFRAMES) {
    if (nativeSupported.has(tf)) {
      result[tf] = {
        timeframe: tf,
        mode: 'native',
        sourceTimeframe: tf,
        label: 'native',
      };
      continue;
    }

    const candidateSource = AGGREGATION_SOURCES[tf].find((src) =>
      nativeSupported.has(src),
    );
    if (candidateSource) {
      result[tf] = {
        timeframe: tf,
        mode: 'aggregated',
        sourceTimeframe: candidateSource,
        label: `aggregated from ${candidateSource}`,
      };
    } else {
      result[tf] = {
        timeframe: tf,
        mode: 'unavailable',
        label: 'unavailable',
      };
    }
  }

  return result;
}

/**
 * Merges and deduplicates candle arrays by `openTime`, keeping the freshest update per bar.
 * Keeps observed closure only; elapsed wall time never finalizes a stored forming candle.
 */
export function mergeCandlesByOpenTime(
  existing: readonly LiveCandle[],
  incoming: readonly LiveCandle[],
  nowMs: number = Date.now(),
): LiveCandle[] {
  const map = new Map<number, LiveCandle>();
  const upsert = (c: LiveCandle) => {
    const isClosed = c.isClosed && !c.isPartial && isCandleClosedAt(c.closeTime, nowMs);
    const previous = map.get(c.openTime);
    const prices = (bar: LiveCandle) => [bar.closeTime, bar.open, bar.high, bar.low, bar.close].join(':');
    if (previous?.hasConflict || c.hasConflict ||
        (previous?.isClosed && isClosed && prices(previous) !== prices(c))) {
      // Quarantine until the series is rebuilt from independently reconciled evidence.
      // Placeholder prices cannot confirm structure or a fill.
      const placeholder = !previous || prices(c) < prices(previous) ? c : previous;
      map.set(c.openTime, { ...placeholder, closeTime: Math.max(c.closeTime, previous?.closeTime ?? c.closeTime),
        hasConflict: true, isClosed: false, isPartial: true, hasGap: true, gapBeforeMs: undefined, firstKnownTime: undefined });
      return;
    }
    if (!isClosed && previous?.isClosed) return;
    // REST snapshots are stamped when requested. A delayed response may fill
    // gaps, but must not rewind a forming candle observed later on the stream.
    if (!isClosed && previous?.firstKnownTime != null && c.firstKnownTime != null &&
        previous.firstKnownTime > c.firstKnownTime) return;
    map.set(c.openTime, {
      ...c,
      isClosed,
      // Preserve the negative provenance of an identical closed copy. It
      // does not invalidate OHLC for structural markings.
      ...(isClosed && previous?.isClosed && previous.scheduledOpenObserved === false
        ? {scheduledOpenObserved:false} : {}),
      firstKnownTime: isClosed ? getCloseBoundaryTimeMs(c.closeTime) : c.firstKnownTime ?? nowMs,
    });
  };
  for (const c of existing) upsert(c);
  for (const c of incoming) upsert(c);

  const sorted = Array.from(map.values()).sort((a, b) => a.openTime - b.openTime);
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    const expectedNext = prev.closeTime + 1;
    if (curr.openTime > expectedNext) {
      sorted[i] = {
        ...curr,
        hasGap: true,
        // A confirmed discontinuity before a bar does not repair uncertainty inside it.
        gapBeforeMs: curr.hasGap && !curr.gapBeforeMs ? undefined : curr.openTime - expectedNext,
      };
    } else if (curr.gapBeforeMs != null) {
      sorted[i] = {
        ...curr,
        hasGap: Boolean(curr.isPartial && curr.hasGap),
        gapBeforeMs: undefined,
      };
    }
  }
  return sorted;
}

/** Recheck the provider once after the close boundary, even if the market is quiet. */
export function scheduleCloseRefill(closeTime: number, refill: () => void): () => void {
  const boundary = getCloseBoundaryTimeMs(closeTime);
  let timer: number;
  const arm = () => {
    // A native monthly interval can exceed the browser's signed 32-bit timer.
    const delay = Math.min(2_147_483_647, Math.max(0, boundary - Date.now()));
    timer = window.setTimeout(() => {
      if (Date.now() < boundary) arm();
      else refill();
    }, delay);
  };
  arm();
  return () => window.clearTimeout(timer);
}
