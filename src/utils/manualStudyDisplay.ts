import { LIVE_TIMEFRAMES } from '../types/liveMarking';
import type { LiveCandle, LiveTimeframe, SeriesContinuityReport, StructurePointMark, StudyTradeSignal, TimeframeCapability, TimeframeStructureResult } from '../types/liveMarking';
import { areContiguousStudyEvidenceBars, getCloseBoundaryTimeMs, getUtcBucketBounds, isCompleteStudyEvidenceBar, TIMEFRAME_APPROX_MS } from './timeframeAggregator';
import { nextStudyClose, referenceStart } from './studyHistory';
import { linkedHistoryIssue } from './linkedHistory';
import { assessStudyPlan, evaluateSignalLifecycle, hasNoStudyEntry, isSignalCurrentLifecycleState, requiresStopReview, validatedStudyTp2, waitingStudySnapshot } from './signalsAndOverlays';

const price = (value: number) => Number.isFinite(value) && value > 0 ? value : null;

export const MS_STUDY_MIN_TP1_R = 0.5;

/** Presentation only: keep unknown next-open/targets as pending, with no fabricated R. */
export function passesManualStudyFloor(signal: StudyTradeSignal): boolean {
  if (signal.lifecycleState === 'waiting-next-open') return true;
  const entry = price(signal.entryPrice), sl = price(signal.stopLoss), tp1 = price(signal.tp1);
  if (entry == null || sl == null || tp1 == null) return true;
  const direction = signal.direction === 'long' ? 1 : -1;
  const risk = direction * (entry - sl), reward = direction * (tp1 - entry);
  return risk > 0 && reward > 0 && reward / risk >= MS_STUDY_MIN_TP1_R - 1e-10;
}

export function manualStudyCandidates(
  signals: readonly StudyTradeSignal[], candles: readonly LiveCandle[], timeframe: LiveTimeframe, cutoff: number, includeBelowFloor = false,
) {
  const candidates = signals.filter(signal => {
    const knownAt = signal.triggerConfirmedAt ?? signal.time;
    // Feed closeTime is inclusive; a contiguous next open is known at the boundary, not from its later OHLC.
    const waiting = signal.entryTiming === 'next-open' && signal.triggerConfirmedAt != null && knownAt - 1 <= cutoff;
    return signal.timeframe === timeframe && (knownAt <= cutoff || waiting) && (signal.time <= cutoff || waiting);
  }).map(signal => {
    // The trigger close and scheduled open share a boundary. A rejection at
    // that instant requires the next bar to be present in this replay.
    const needsOpen = signal.entryTiming === 'next-open' && signal.resolvedAt === signal.time;
    const lifecycle = !needsOpen && signal.lifecycleState && !isSignalCurrentLifecycleState(signal.lifecycleState) &&
      signal.resolvedAt != null && signal.resolvedAt <= cutoff
      ? {state:signal.lifecycleState,reason:signal.lifecycleReason,resolvedAt:signal.resolvedAt,
          resolvedCandleTime:signal.resolvedCandleTime,expectedNextOpenTime:signal.expectedNextOpenTime,ambiguousOrderReason:signal.ambiguousOrderReason}
      : evaluateSignalLifecycle(signal,candles,cutoff);
    if (lifecycle.state === 'waiting-next-open') signal = waitingStudySnapshot(signal);
    const isCurrent = isSignalCurrentLifecycleState(lifecycle.state);
    const rejectedBeforeEntry = hasNoStudyEntry({ time:signal.time, lifecycleState:lifecycle.state,
      expectedNextOpenTime:lifecycle.expectedNextOpenTime });
    const entry = lifecycle.state === 'waiting-next-open' || rejectedBeforeEntry ||
      signal.time > cutoff ? null : price(signal.entryPrice);
    const stop = price(signal.stopLoss), tp1 = price(signal.tp1), tp2 = validatedStudyTp2(signal) ?? null;
    const sign = signal.direction === 'long' ? 1 : -1;
    const review = requiresStopReview(signal);
    const assessed = assessStudyPlan(signal.direction,entry ?? NaN,stop ?? NaN,tp1 ?? NaN);
    const geometry = review ? {...assessed, ratio:null} : assessed;
    const rr = (target: number | null) => !review && entry != null && stop != null && target != null &&
      (entry-stop)*sign>0 && (target-entry)*sign>0 ? (target-entry)/(entry-stop) : null;
    const rows = [
      {label:'Entry',price:entry,ratio:null,note:rejectedBeforeEntry ? 'No entry' : lifecycle.state === 'waiting-next-open' ? 'Next open pending' : 'Pending'},
      {label:'SL',price:stop,ratio:null,note:'Pending anchor'},
      {label:'TP1',price:tp1,ratio:rr(tp1),note:/P3 (confirmation required|unconfirmed at trigger)/.test(signal.tp1Label ?? '')
        ? 'P3 unconfirmed at trigger' : signal.tp1Label?.replace(/^TP1\s*/i,'') || 'Pending anchor'},
      {label:'TP2',price:tp2,ratio:rr(tp2),note:Number.isFinite(signal.tp2) && tp2 == null ? 'Check target evidence' : 'Pending / not defined'},
    ] as const;
    const observed = {...signal,entryPrice:entry ?? NaN,lifecycleState:lifecycle.state,lifecycleReason:lifecycle.reason,
      stopEvidence:entry == null && signal.stopEvidence ? {...signal.stopEvidence, distance:null} : signal.stopEvidence,
      riskReward:review ? null : signal.riskReward,
      resolvedAt:lifecycle.resolvedAt,resolvedCandleTime:lifecycle.resolvedCandleTime,expectedNextOpenTime:lifecycle.expectedNextOpenTime,ambiguousOrderReason:lifecycle.ambiguousOrderReason};
    return {signal:observed,isCurrent,rows,geometry};
  });
  return candidates.filter(candidate => includeBelowFloor || passesManualStudyFloor(candidate.signal)).sort((a,b) => Number(b.isCurrent)-Number(a.isCurrent) ||
    (b.signal.triggerConfirmedAt ?? b.signal.time) - (a.signal.triggerConfirmedAt ?? a.signal.time));
}

/** A resolved review has finite endpoints and is never projected past its outcome. */
export function historicalStudySegment(signal: StudyTradeSignal, cutoff: number) {
  const end = signal.resolvedAt;
  if (!signal.lifecycleState || isSignalCurrentLifecycleState(signal.lifecycleState) ||
      end == null || !Number.isFinite(end) || end > cutoff || end < signal.time ||
      (signal.triggerConfirmedAt ?? signal.time) > cutoff || !Number.isFinite(signal.entryPrice) ||
      hasNoStudyEntry(signal)) return undefined;
  return {start:signal.time, end};
}

/** Source records are reused as-is across charts; no new model confirmation is inferred from alignment alone. */
export function manualStudyStructureLinks(
  timeframe: LiveTimeframe, structures: Partial<Record<LiveTimeframe, TimeframeStructureResult>>,
  capabilities: Partial<Record<LiveTimeframe, TimeframeCapability>>, cutoff: number,
  direction?: 'bullish' | 'bearish' | 'neutral',
) {
  const index = LIVE_TIMEFRAMES.indexOf(timeframe);
  const primaryIssue = structures[timeframe] && linkedHistoryIssue(timeframe, structures[timeframe], capabilities[timeframe], cutoff);
  return LIVE_TIMEFRAMES.filter(tf => tf !== timeframe).map(tf => {
    const structure = structures[tf];
    const role = LIVE_TIMEFRAMES.indexOf(tf) > index ? 'Top-down' : 'Bottom-up';
    const issue = linkedHistoryIssue(tf, structure, capabilities[tf], cutoff);
    const closedKnown = structure?.lastClosedTime != null && structure.lastClosedTime <= cutoff;
    const active: StructurePointMark[] = [];
    if (!issue && closedKnown) {
      const levels = [structure.activeParentP1, structure.activeParentP2, structure.activeParentP3];
      // A 3.n roll takes the P1 role but keeps the original wick, key and decision time.
      // The active sequence outranks a matching price on an older leg.
      for (const point of structure.points) {
        if (point.sourceTf !== tf || point.scope !== 'parent' || point.direction !== structure.parentDirection ||
            point.status !== 'confirmed' || point.confirmTime == null || point.confirmTime > structure.lastClosedTime! ||
            point.extremeTime > structure.lastClosedTime! || (structure.activeParentSequenceId != null &&
              point.sequenceId !== structure.activeParentSequenceId)) continue;
        const rolled = point.pointKey.startsWith('3.');
        const slot = rolled ? 0 : ['1', '2', '3'].indexOf(point.pointKey);
        if (slot < 0 || levels[slot] == null) continue;
        // The native roll marker uses the original wick even with a filtered active price.
        if (point.price !== levels[slot] && !(rolled && structure.activeParentSequenceId != null)) continue;
        if (!active[slot] || active[slot].confirmTime! <= point.confirmTime) active[slot] = point;
      }
    }
    const points = active.filter(Boolean);
    const p2 = points.find(p=>p.pointKey === '2');
    const status = issue ?? (!p2 || structure?.parentDirection === 'neutral' ? 'Structure pending' :
      primaryIssue ? 'Structure available · primary history incomplete' :
      direction == null || direction === 'neutral' ? 'Structure available' :
      structure?.parentDirection === direction ? 'Aligned structure' : 'Conflicting structure');
    return {tf,role,status,points, pendingP3: !!p2 && !active[2],
      lastClosed:closedKnown && capabilities[tf]?.mode !== 'unavailable' ? structure.lastClosedTime : null};
  });
}

/** Replay cursor is the shared evidence instant; the last completed candle depends on the view. */
export function replayEvidenceBars(candles: readonly LiveCandle[], pinnedCutoff: number, tf?: LiveTimeframe): LiveCandle[] {
  const closed = candles.filter(isCompleteStudyEvidenceBar);
  // An old cached page before a missing close is not evidence at this pin.
  // Keep the chart and its drawing controls empty until the timeline is covered.
  if (tf && !replayTimeline(closed, pinnedCutoff, tf).covered) return [];
  return closed.filter(bar => bar.closeTime <= pinnedCutoff);
}

/** The next-open preview is an entry input only, available at a real contiguous close boundary. */
export function replayEntrySeries(
  raw: readonly LiveCandle[], closed: readonly LiveCandle[], pinnedCutoff: number, preview: boolean,
): readonly LiveCandle[] {
  const disputes = raw.filter(bar => bar.hasConflict && bar.closeTime <= pinnedCutoff &&
    (!closed.length || bar.openTime >= closed[0].openTime));
  // Disputes are lifecycle evidence only, not structure candles or a preview open.
  const lifecycleBars = disputes.length ? [...closed, ...disputes].sort((a,b) => a.openTime - b.openTime) : closed;
  const viewLast = closed.at(-1);
  if (!preview || !viewLast || viewLast.closeTime !== pinnedCutoff) return lifecycleBars;
  const boundary = getCloseBoundaryTimeMs(viewLast.closeTime);
  const next = raw.find(bar => bar.openTime === boundary);
  const verifiedPreviewOpen = (bar: LiveCandle) => !bar.hasGap && !bar.hasConflict && !bar.isPartial &&
    bar.scheduledOpenObserved !== false && Number.isFinite(bar.open);
  if (!next || !verifiedPreviewOpen(next) ||
      raw.some(bar => bar.openTime === boundary && (bar.open !== next.open || !verifiedPreviewOpen(bar)))) return lifecycleBars;
  const { open, openTime, closeTime } = next;
  return [...lifecycleBars, {open, openTime, closeTime, high:open, low:open, close:open,
    volume:0, trades:0, isClosed:false, isPartial:true}];
}

// Native weeks may start on a different weekday from a calendar aggregate.
function nextReplayBoundary(bar: LiveCandle, tf: LiveTimeframe) {
  return nextStudyClose(tf, bar.closeTime + 1, bar.timeBasis, {start:bar.openTime, count:1});
}

/** Only the uninterrupted run containing the pin is seekable. A higher interval
 * can still be open at the pin, in which case -1 returns to its preceding close. */
export function replayTimeline(candles: readonly LiveCandle[], pinnedCutoff: number, tf?: LiveTimeframe) {
  const firstLater = candles.findIndex(bar => bar.closeTime > pinnedCutoff);
  const index = (firstLater < 0 ? candles.length : firstLater) - 1;
  const prior = candles[index], following = candles[index + 1];
  const exact = prior?.closeTime === pinnedCutoff;
  const inside = following && following.openTime <= pinnedCutoff && isCompleteStudyEvidenceBar(following);
  const covered = !!prior && isCompleteStudyEvidenceBar(prior) && (exact ||
    (inside && areContiguousStudyEvidenceBars(prior, following)) ||
    (tf != null && pinnedCutoff + 1 < nextReplayBoundary(prior, tf)));
  let start = index, end = index;
  if (covered) {
    while (start > 0 && areContiguousStudyEvidenceBars(candles[start - 1], candles[start])) start--;
    while (end + 1 < candles.length && areContiguousStudyEvidenceBars(candles[end], candles[end + 1])) end++;
  }
  const canSeek = (target: number) => covered && Number.isInteger(target) && target >= start && target <= end;
  const step = (delta: number) => {
    const target = index + (delta < 0 && !exact ? delta + 1 : delta);
    return canSeek(target) ? target : -1;
  };
  return { index, start, end, covered, canSeek, step };
}

export function replayViewBarIndex(candles: readonly LiveCandle[], pinnedCutoff: number, delta = 0): number {
  const timeline = replayTimeline(candles, pinnedCutoff);
  if (!delta) return timeline.index;
  // The first bar may straddle a lower-timeframe pin; never substitute a later page.
  if (timeline.index < 0 && delta === 1 && candles[0]?.openTime <= pinnedCutoff &&
      isCompleteStudyEvidenceBar(candles[0])) return 0;
  return timeline.step(delta);
}

/** Request a bounded page around the pin, never a page anchored only to today.
 * The stable 64-bar key avoids one request per playback tick on short histories. */
export function replayHistoryWindow(candles: readonly LiveCandle[], timeline: ReturnType<typeof replayTimeline>,
  pinnedCutoff: number, tf: LiveTimeframe, now = Date.now(), sourceTf: LiveTimeframe = tf, seriesKey?: string) {
  const { covered, index, start, end } = timeline;
  const interval = TIMEFRAME_APPROX_MS[tf];
  const atEdge = covered && end === index;
  const forming = atEdge && nextReplayBoundary(candles[index], tf) > now;
  const needsForward = covered && end - index < 5 && nextReplayBoundary(candles[end], tf) <= now;
  // An absent page has no native timestamp yet. The prior UTC bucket gives us
  // an initial request, then the provider's actual open selects the checkpoint.
  const lastOpen = covered ? candles[index].openTime :
    getUtcBucketBounds(getUtcBucketBounds(pinnedCutoff + 1, tf).start - 1, tf).start;
  const seed = referenceStart(lastOpen, tf, seriesKey);
  const needsHistory = !covered || candles[start].openTime > seed || needsForward;
  // A range request can read at most 4,800 source candles. For large
  // aggregates a 64-bar buffer could consume that entire budget after the pin.
  const capacity = Math.floor(4800 * TIMEFRAME_APPROX_MS[sourceTf] / interval);
  const block = Math.min(64, Math.floor(capacity / 4)) * interval;
  let through = (Math.floor((pinnedCutoff + 1) / block) + 2) * block - 1;
  if (block < 5 * interval) {
    // Five calendar months after the last close still fit alongside its
    // source month even when each constituent candle is only one hour.
    through = lastOpen - 1;
    for (let n = 0; n < 6; n++) through = getUtcBucketBounds(through + 1, tf).endExclusive - 1;
  }
  return {
    status: !covered ? 'missing' : forming ? 'forming' : atEdge ? 'gap' : 'ready',
    requestThrough: needsHistory ? through : null,
    targetBars: Math.ceil((through + 1 - seed) / interval),
  } as const;
}

export function manualStudyEvidenceStatus(input: {
  loading: boolean; dataAvailable: boolean; dataError?: string | null; replay: boolean;
  closed: readonly LiveCandle[]; continuity?: SeriesContinuityReport | null;
  structure?: TimeframeStructureResult | null; candidates: ReturnType<typeof manualStudyCandidates>;
}) {
  const {loading, dataAvailable, dataError, replay, closed, continuity, structure, candidates} = input;
  const last = closed.at(-1);
  const lifecycleGap = candidates.find(({ signal }) => signal.lifecycleState === 'blocked' &&
    signal.expectedNextOpenTime != null && /gap|missing|partial/i.test(signal.lifecycleReason ?? ''));
  const current = candidates.filter(candidate => candidate.isCurrent);
  const visible = current.filter(candidate => passesManualStudyFloor(candidate.signal));
  if (dataError) return { code:'no-data', label:dataError };
  if (loading && !last) return { code:'not-loaded', label:'Candle data not loaded yet' };
  if (!last) return dataAvailable && replay
    ? { code:'cutoff', label:'No closed candle available at this replay cutoff' }
    : { code:'no-data', label:'No closed candle data available' };
  if (visible.some(({signal}) => signal.lifecycleState === 'waiting-next-open'))
    return { code:'next-open', label:'Waiting for the contiguous next open' };
  if (visible.some(({signal}) => requiresStopReview(signal)))
    return { code:'stop-review', label:'Stop needs review · R and target projection withheld' };
  if (visible.some(({rows}) => rows[0].price != null && rows[1].price != null && rows[2].price != null))
    return { code:'watch', label:'Study Watch · no order' };
  if (visible.length) return { code:'waiting-confirmation', label:'Waiting for confirmation or study anchors' };
  if (current.some(({signal}) => !passesManualStudyFloor(signal)))
    return { code:'below-floor', label:'Current setup hidden by the 0.5R TP1 display floor' };
  if (lifecycleGap || continuity?.discontinuities.some(gap => gap.nextOpenTime === last.openTime) ||
      closed.at(-1)?.hasGap)
    return { code:'gap', label:lifecycleGap?.signal.lifecycleReason ?? 'Candle gap near the cutoff; check continuity' };
  const pending = structure?.points.filter(point => point.scope === 'parent' && point.status === 'developing').at(-1);
  if (pending)
    return { code:'waiting-confirmation', label: `${pending.sourceTf} parent ${pending.pointKey}: waiting for closed retracement confirmation` };
  return { code:'no-trigger', label:'No current model trigger at this cutoff' };
}
