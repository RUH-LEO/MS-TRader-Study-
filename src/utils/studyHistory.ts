import type { LiveCandle, LiveStudySettings, LiveTimeframe, TimeBasis, TimeframeStructureResult } from '../types/liveMarking';
import { evaluateTimeframeStructure } from './structureEngine';
import { areContiguousStudyEvidenceBars, getCloseBoundaryTimeMs, getUtcBucketBounds, isCompleteStudyEvidenceBar, TIMEFRAME_APPROX_MS } from './timeframeAggregator';

// Native weeks need not begin on Monday. Native months can be rolling 30-day
// bars, including one that happens to close on the first of a calendar month.
export function nextStudyClose(tf: LiveTimeframe, last: number, basis?: TimeBasis, h?: {start:number; count:number}) {
  if (tf === '1M') {
    const calendar = basis === 'calendar-resampled' ||
      (h && h.count > 0 && getUtcBucketBounds(h.start, tf).start === h.start &&
        getUtcBucketBounds(last, tf).start === last && last - h.start !== h.count * TIMEFRAME_APPROX_MS[tf]);
    if (calendar) return getUtcBucketBounds(last, tf).endExclusive;
  }
  return last + TIMEFRAME_APPROX_MS[tf];
}

// Use the feed's actual interval when available. A later bar after a gap must
// never extend the lifetime of the last verified close.
export function expectedStudyClose(tf: LiveTimeframe, basis: TimeBasis, closed: readonly LiveCandle[], tail?: LiveCandle) {
  const last = closed.at(-1);
  if (!last) return tail && !tail.isClosed ? getCloseBoundaryTimeMs(tail.closeTime) : undefined;
  const through = getCloseBoundaryTimeMs(last.closeTime);
  if (tail && tail.openTime === through && !tail.hasConflict) return getCloseBoundaryTimeMs(tail.closeTime);
  return nextStudyClose(tf, through, basis, { start: closed[0].openTime, count: closed.length });
}

// A new series starts at the same UTC checkpoint regardless of cache depth.
function initialReference(open: number, tf: LiveTimeframe) {
  // Use one H4 cycle across the quarter, retaining the preceding quarter
  // until one full month of new bars exists. This takes at most two pages.
  if (tf === '4h') {
    const date = new Date(open);
    const quarter = Math.floor((date.getUTCMonth() - 1) / 3);
    return Date.UTC(date.getUTCFullYear(), quarter * 3, 1);
  }
  if (tf === '1M') return Date.UTC(new Date(open).getUTCFullYear() - 4, 0, 1);
  const step = TIMEFRAME_APPROX_MS[tf];
  const [minimum, block] = tf === '1w' ? [320, 32] : [400, 64];
  return open - (minimum - 1 + Math.floor(open / step) % block) * step;
}

type Origin = { start:number; source:LiveTimeframe };
const transientOrigins = new Map<string, Origin>();
const originKey = (key:string) => 'ms-study.history-origin.v1.' + key;

function readOrigin(key?:string): Origin | undefined {
  if (!key) return;
  const transient = transientOrigins.get(key);
  if (transient) return transient;
  if (typeof window === 'undefined') return;
  try {
    const saved = JSON.parse(window.localStorage.getItem(originKey(key)) ?? 'null');
    if (Number.isSafeInteger(saved?.start) && saved.start >= 0 &&
        Object.hasOwn(TIMEFRAME_APPROX_MS, saved.source)) return saved;
  } catch { /* Private browsing can disable local storage. */ }
}

// Called only after committing a live result. Neither rendering nor replay
// writes a cursor, a candle or a derived mark into the persistent history.
export function rememberStudyOrigin(key:string, result:TimeframeStructureResult,
  source:LiveTimeframe, now = Date.now()) {
  const {history, timeframe:tf} = result;
  if (!history || history.limited || history.through > now ||
      now >= nextStudyClose(tf,history.through,result.timeBasis,history) || readOrigin(key)?.source === source) return;
  const origin = {start:history.referenceStart,source};
  try {
    window.localStorage.setItem(originKey(key), JSON.stringify(origin));
    transientOrigins.delete(key);
  } catch { transientOrigins.set(key,origin); }
}

function checkpoint(open:number, tf:LiveTimeframe, key?:string) {
  const saved = readOrigin(key);
  if (!saved) {
    const start = initialReference(open,tf);
    return {start, origin:start, version:1};
  }
  // Keep the entire sequence until the source request budget is nearly spent.
  // Leave room for the forming bar and replay's forward buffer. Backward pages
  // are deterministic too, so revisiting a pin cannot move the live origin.
  const step = TIMEFRAME_APPROX_MS[tf];
  const capacity = Math.floor(4800 * TIMEFRAME_APPROX_MS[saved.source] / step);
  const warmup = tf === '1w' ? 319 : tf === '1M' ? 46 : tf === '4h' ? 167 : 399;
  const reserve = Math.min(130, Math.max(2, Math.floor((capacity - warmup) / 3)));
  // An aggregate with fewer than one warmup of source bars per fetch may
  // require manual backfill. Do not mask that shortage by sliding each bar.
  const span = capacity > warmup + reserve ? capacity - warmup - reserve : 480;
  const age = Math.floor((open - saved.start) / step);
  // Leave the preceding default block inside the initial replay window. A
  // single backward tick across that old boundary must retain the live seed.
  const rewind = warmup - (tf === '1M' ? 12 : tf === '1w' ? 32 : 64);
  const earlier = age < rewind;
  const width = earlier ? Math.min(span, tf === '1M' ? 12 : tf === '1w' ? 32 : 480) : span;
  const offset = earlier ? Math.floor((age - rewind) / width) : Math.max(0, Math.floor((age - warmup) / width));
  return {start:saved.start + offset * width * step, origin:saved.start, version:earlier ? offset : 1 + offset};
}

export function referenceStart(open:number, tf:LiveTimeframe, key?:string) {
  return checkpoint(open,tf,key).start;
}

export function studyWindow(bars: LiveCandle[], tf: LiveTimeframe, key?:string): LiveCandle[] {
  const end = bars.filter(isCompleteStudyEvidenceBar).at(-1);
  if (!end) return bars;
  const start = referenceStart(end.openTime, tf,key);
  // Native 30-day bars can straddle Jan 1. Include the bar covering it, while
  // keeping a missing boundary candle visible to the completeness check.
  const index = bars.findIndex(bar => bar.closeTime >= start);
  return index > 0 ? bars.slice(index) : bars;
}

export function initialStudyBars(tf:LiveTimeframe, now:number, key?:string) {
  const step = TIMEFRAME_APPROX_MS[tf];
  const anchor = readOrigin(key)?.start ?? 0;
  const open = anchor + (Math.floor((now - anchor) / step) - 1) * step;
  // The actual monthly open can precede this estimate. Request the older
  // window near a rollover until the provider confirms the new close.
  const start = referenceStart(tf === '1M' ? open - step : open, tf, key);
  return Math.max(464, Math.ceil((now - start) / step) + 1);
}

function fingerprint(input: unknown) {
  const text = JSON.stringify(input);
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function evaluateDeskStructure(...args: Parameters<typeof evaluateTimeframeStructure>): TimeframeStructureResult {
  const [input, tf, settings] = args;
  const result = evaluateTimeframeStructure(...args);
  const bars = input.filter(isCompleteStudyEvidenceBar);
  const end = bars.at(-1);
  if (!end) return { ...result, autoFibs: [] };
  const key = `${result.instrument}::${tf}::${result.timeBasis}`;
  const {start:expected,origin,version} = checkpoint(end.openTime, tf,key);
  const coversStart = bars[0].openTime === expected ||
    (tf==='1M' && bars[0].openTime < expected && bars[0].closeTime >= expected);
  const limited = !coversStart ||
    bars.some((bar,i) => i > 0 && !areContiguousStudyEvidenceBars(bars[i-1],bar)) ||
    input.some(bar => bar.hasConflict || (bar.isPartial && bar.openTime < end.openTime));
  const history = {
    start: bars[0].openTime, referenceStart: expected, origin, version, through: getCloseBoundaryTimeMs(end.closeTime),
    count: bars.length, limited,
    settings: settings ? [settings.rtRuleMode, 'wick ' + (settings.wickFilterEnabled ? 'on' : 'off'),
      '2× ' + (settings.oversizedZoneOverride ? 'on' : 'off'), 'invalidation ' + (settings.boxInvalidation ? 'on' : 'off'),
      'rules ' + fingerprint(settings)].join(' · ') : 'defaults',
    edition: fingerprint([result.instrument,tf,result.feed,result.timeBasis,settings,
      bars.map(c=>[c.openTime,c.closeTime,c.open,c.high,c.low,c.close,c.volume,c.trades])]),
  };
  return { ...result, history, autoFibs: limited ? [] : result.autoFibs };
}

export function historyRevision(before: readonly LiveCandle[], after: readonly LiveCandle[]) {
  const prior = new Map(before.filter(isCompleteStudyEvidenceBar).map(c=>[c.openTime,c]));
  for (const bar of after) {
    const old = prior.get(bar.openTime);
    if (old && (bar.hasConflict || (isCompleteStudyEvidenceBar(bar) && (
      old.open !== bar.open || old.high !== bar.high || old.low !== bar.low || old.close !== bar.close ||
      old.volume !== bar.volume || old.trades !== bar.trades || old.closeTime !== bar.closeTime)))) return old.openTime;
  }
  return undefined;
}

export function historyLines(result?: TimeframeStructureResult | null) {
  const h = result?.history;
  if (!h) return [];
  const version = h.version ?? 1;
  const utc = (n: number) => new Date(n).toISOString().slice(0,16).replace('T',' ') + ' UTC';
  return [
    [h.limited ? 'Limited history' : 'Calculation', h.count + ' bars', 'from ' + utc(h.start), 'through ' + utc(h.through)].join(' · '),
    [result.feed, result.timeBasis, h.settings,
      version < 0 ? 'earlier window ' + Math.abs(version) : 'window ' + version,
      'revision ' + h.edition].join(' · '),
  ];
}

// Keep superseded evidence separate. Never feed an archived mark into the live model.
export function auditRecord(result: TimeframeStructureResult, settings: LiveStudySettings) {
  const {instrument, feed, timeframe, timeBasis, history} = result;
  return {
    instrument, feed, timeframe, timeBasis, history, settings,
    confirmedPoints: result.points.filter(p => p.status === 'confirmed').map(p => ({
      scope:p.scope, point:history?.limited && p.pointKey.startsWith('3.') ? 'roll' : p.pointKey,
      direction:p.direction, price:p.price, open:p.extremeTime, confirmed:p.confirmTime,
    })),
    events: result.events.map(e => ({scope:e.scope, kind:e.kind, direction:e.direction,
      price:e.price, open:e.candleOpenTime ?? e.time, known:e.confirmationTime ?? e.time})),
    pendingShift: result.pendingMss,
    motherCandles: result.motherCandles.map(m => ({
      id:m.id, direction:m.direction, open:m.openTime, bottom:m.lowPrice, top:m.highPrice,
      status:m.status, decisionOpen:m.decisionCandleTime, decisionClose:m.decisionClosePrice,
      known:m.resolvedAt, subcase:m.unresolvedSubcase,
    })),
    gaps: (result.fvgs ?? []).map(g => ({
      id:g.id, direction:g.direction, status:g.status, bottom:g.bottom, top:g.top,
      sources:[g.leftCandleTime,g.middleCandleTime,g.rightCandleTime],
      known:g.revealTime, tested:g.touchedAt, stopped:g.invalidatedAt,
    })),
    zones: result.boxes.map(b => ({scope:b.scope, kind:b.kind, status:b.status, bottom:b.bottom,
      top:b.top, source:b.sourceCandleTime, known:b.revealTime, tested:b.touchedAt, stopped:b.invalidatedAt})),
    returnGroups: result.courseReturnGroups?.map(g => ({
      direction:g.direction, status:g.status, known:g.revealTime, touched:g.firstTouchAt,
      expired:g.expiredAt, ambiguous:g.ambiguousAt, reason:g.reason,
      areas:g.areas.map(a=>({type:a.kind, source:a.sourcePointLabel, open:a.sourceCandleTime,
        bottom:a.bottom, top:a.top, status:a.status, tested:a.touchedAt, stopped:a.invalidatedAt})),
    })),
    measurements: result.autoFibs?.map(f=>({kind:f.kind, scope:f.scope, historical:f.historical,
      direction:f.direction, known:f.triggerTime, anchors:f.anchors.map(a=>({price:a.price, time:a.time}))})),
  };
}

export function downloadStudyAudit(current: ReturnType<typeof auditRecord>, cutoff:number,
  archived: ReturnType<typeof auditRecord>[]) {
  const file = new Blob([JSON.stringify({timeUnit:'UTC milliseconds',cutoff,current,archived},null,2)],{type:'application/json'});
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = 'MS-Desk-' + current.instrument + '-' + current.timeframe + '-' + cutoff + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}
