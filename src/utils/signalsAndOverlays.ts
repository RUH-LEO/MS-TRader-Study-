import type {
  CandleEvidence,
  CrossTfOverlayItem,
  LiveCandle,
  LiveStudySettings,
  LiveTimeframe,
  StructureBoxZone,
  StructureDirection,
  StructurePointMark,
  StudyApprovalStatus,
  StudySignalLifecycleState,
  StudyStopEvidence,
  StudyTradeSignal,
  TimeBasis,
  TimeframeCapability,
  TimeframeStructureResult,
} from '../types/liveMarking';
import { areContiguousStudyEvidenceBars, getCloseBoundaryTimeMs, isCompleteStudyEvidenceBar } from './timeframeAggregator';
import { model6Evidence } from './model6Evidence';

function toEv(role: string, c: LiveCandle): CandleEvidence {
  return {
    role,
    openTime: c.openTime,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
    isClosed: c.isClosed,
  };
}

/**
 * Slices candles safely for Replay mode up to `replayCutoffMs`:
 * - Only bars whose `closeTime <= replayCutoffMs` are treated as closed in Replay,
 *   eliminating any future-candle or unclosed-HTF lookahead leakage.
 * - For the primary chart TF, the bar containing `replayCutoffMs` may optionally be visible
 *   with `isClosed: false` if `replayCutoffMs >= openTime`, otherwise strictly closed bars only.
 */
export function sliceCandlesForReplay(
  candles: readonly LiveCandle[],
  replayCutoffMs: number,
  allowFormingAtCutoff: boolean = false,
): LiveCandle[] {
  const out: LiveCandle[] = [];
  for (const c of candles) {
    if (c.closeTime <= replayCutoffMs) {
      const closed = Boolean(c.isClosed && !c.isPartial);
      out.push({ ...c, isClosed: closed });
    } else if (allowFormingAtCutoff && c.openTime <= replayCutoffMs) {
      out.push({
        ...c,
        high: c.open,
        low: c.open,
        close: c.open,
        volume: 0,
        trades: 0,
        isClosed: false,
        isPartial: true,
      });
    }
  }
  return out;
}

/** A developing wick can have later retracement evidence, in any array order. */
export function pointKnownAt(point: StructurePointMark, lastClosedTime?: number | null): number {
  if (point.confirmTime != null) return point.confirmTime;
  const latest = point.evidence?.reduce((at, bar) => bar.isClosed && bar.closeTime != null
    ? Math.max(at, getCloseBoundaryTimeMs(bar.closeTime)) : at, -Infinity);
  return latest > point.extremeTime ? latest : lastClosedTime ?? Infinity;
}

/**
 * Collects source-tagged overlays from enabled cross-TF structures onto the receiving chart
 * without modifying the receiving chart's own Parent/Local structure.
 */
export function buildCrossTfOverlays(
  primaryTf: LiveTimeframe,
  structuresByTf: Partial<Record<LiveTimeframe, TimeframeStructureResult>>,
  enabledSources: readonly LiveTimeframe[],
  includeHistoricalBoxes: boolean = false,
): CrossTfOverlayItem[] {
  const overlays: CrossTfOverlayItem[] = [];

  for (const srcTf of enabledSources) {
    if (srcTf === primaryTf) continue;
    const res = structuresByTf[srcTf];
    if (!res) continue;

    // 1. Active / tested (and optionally historical) boxes tagged with [srcTf]
    const relevantBoxes = res.boxes
      .filter((b) => includeHistoricalBoxes || b.status !== 'historical')
      .slice(-6);

    for (const box of relevantBoxes) {
      overlays.push({
        id: `XTF-BOX-${box.id}`,
        sourceTf: srcTf,
        category: 'box',
        chartLayer: box.kind === 'QML' ? 'qml' : 'breaker',
        label: `[${srcTf}] ${box.kind} ${box.sourcePointLabel}`,
        time: box.sourceCandleTime,
        knownAt: box.revealTime,
        endTime: box.endTime,
        top: box.top,
        bottom: box.bottom,
        direction: box.direction,
        status: box.status,
        rule: box.rule,
        evidence: box.evidence,
      });
    }

    // 2. Recent confirmed BOS / MSS / CHoCH / HANDOFF events tagged with [srcTf]
    const recentEvents = res.events
      .filter(
        (e) =>
          e.kind === 'MSS' ||
          e.kind === 'CHoCH' ||
          e.kind === 'BOS' ||
          e.kind === 'HANDOFF' ||
          e.kind === 'SWEEP' ||
          e.kind === 'FAILED_MSS',
      )
      .slice(-5);

    for (const evt of recentEvents) {
      overlays.push({
        id: `XTF-EVT-${evt.id}`,
        sourceTf: srcTf,
        category: 'event',
        chartLayer:
          evt.kind === 'MSS'
            ? 'mss'
            : evt.kind === 'CHoCH'
              ? 'choch'
              : evt.kind === 'SWEEP' || evt.kind === 'FAILED_MSS'
                ? 'sweep'
                : 'bos',
        label: `[${srcTf}] ${evt.label}`,
        time: evt.candleOpenTime ?? evt.time,
        knownAt: evt.confirmationTime ?? evt.time,
        price: evt.price,
        direction: evt.direction,
        status: 'confirmed',
        rule: evt.rule,
        evidence: evt.evidence,
      });
    }

    // 3. Key recent parent points (latest 1, 2, 3 / 3.1)
    const recentParentPts = res.points
      .filter((p) => p.scope === 'parent' && p.status === 'confirmed')
      .slice(-4);
    const recentLocalPts = res.points.filter(p => p.scope === 'local' && !(p.pointKey === 'D' && p.label === 'D.2')).slice(-6);
    for (const pt of [...recentParentPts, ...recentLocalPts]) {
      overlays.push({
        id: `XTF-PT-${pt.id}`,
        sourceTf: srcTf,
        category: 'point',
        chartLayer: pt.scope,
        label: `[${srcTf}] ${pt.scope === 'parent' ? 'P' : ''}${pt.label}`,
        time: pt.extremeTime,
        knownAt: pointKnownAt(pt, res.lastClosedTime),
        price: pt.price,
        direction: pt.direction,
        status: pt.status,
        rule: pt.rule,
        evidence: pt.evidence,
      });
    }
  }

  return overlays;
}

export interface Model6HtfContext {
  available?: boolean;
  htfTf: LiveTimeframe;
  direction: StructureDirection | 'neutral';
  summary: string;
  keyQmlPrice: number | null;
  keyBreakerPrice: number | null;
  h4CancelRuleLabel: string;
  blocks?: ReturnType<typeof model6Evidence>;
}

export function evaluateModel6Context(
  structuresByTf: Partial<Record<LiveTimeframe, TimeframeStructureResult>>,
  candlesByTf?: Partial<Record<LiveTimeframe, readonly LiveCandle[]>>,
  cutoff?: number,
  chochEnabled = false,
): Model6HtfContext {
  const comparable = (s?: TimeframeStructureResult) => {
    if (cutoff == null) return s;
    if (!s || s.history?.limited || !s.closedCandleCount || s.lastClosedTime == null ||
        s.lastClosedTime > cutoff || cutoff - s.lastClosedTime >= (s.timeframe==='4h'?4:1)*3600000) return;
    return s;
  };
  const h4 = comparable(structuresByTf['4h']);
  const h1 = comparable(structuresByTf['1h']);
  const driver =
    h4 && h4.parentDirection !== 'neutral'
      ? { tf: '4h' as LiveTimeframe, res: h4 }
      : h1 && h1.parentDirection !== 'neutral'
        ? { tf: '1h' as LiveTimeframe, res: h1 }
        : { tf: h4 || !h1 ? '4h' : '1h', res: h4 ?? h1 } as const;

  const dir = driver.res?.parentDirection ?? 'neutral';
  const asOf = cutoff ?? driver.res?.lastClosedTime ?? Infinity;
  const regime = parentRegimeStart(driver.res, asOf) ?? -Infinity;
  const areas = driver.res?.boxes.filter(b => b.sourceTf === driver.tf && b.scope === 'parent' &&
    b.direction === dir && b.revealTime >= regime && b.revealTime <= asOf &&
    b.status !== 'historical' && (b.invalidatedAt == null || b.invalidatedAt > asOf))
    .sort((a,b) => b.revealTime - a.revealTime);
  const activeQml = areas?.find(b => b.kind === 'QML');
  const activeBrk = areas?.find(b => b.kind === 'BRK');
  const h4CancelRuleLabel = 'Under L10 one H4 close beyond the area cancels its pending setup only before a qualifying M5 CHoCH. H4 MSS requires two consecutive closes beyond protected H4 P2.';

  return {
    htfTf: driver.tf,
    available: !!driver.res,
    direction: dir,
    keyQmlPrice: activeQml ? (activeQml.top + activeQml.bottom) / 2 : null,
    keyBreakerPrice: activeBrk ? (activeBrk.top + activeBrk.bottom) / 2 : null,
    h4CancelRuleLabel,
    blocks: candlesByTf && cutoff != null ? model6Evidence(structuresByTf,candlesByTf,cutoff,chochEnabled) : undefined,
    summary:
      !driver.res ? 'Model 6 (Context Only) · H4 and H1 parent evidence unavailable at this cutoff.'
      : dir === 'neutral'
        ? `Model 6 (Context Only) · No confirmed ${driver.tf} parent direction at this cutoff.`
        : `Model 6 (Context Only · No Entry Signal): ${driver.tf} parent bias is ${dir.toUpperCase()}${
            activeQml
              ? ` · ${activeQml.status} QML ${activeQml.bottom.toFixed(2)}–${activeQml.top.toFixed(2)}`
              : ''
          }${
            activeBrk
              ? ` · Breaker ${activeBrk.bottom.toFixed(2)}–${activeBrk.top.toFixed(2)}`
              : ''
          }.`,
  };
}

function isInNewsWindow(
  candleOpenMs: number,
  newsTimestampsMs: readonly number[],
  cooldownMinutes: number,
): boolean {
  if (newsTimestampsMs.length === 0) return false;
  const halfWindow = cooldownMinutes * 60_000;
  return newsTimestampsMs.some((t) => Math.abs(candleOpenMs - t) <= halfWindow);
}

export function resolveSignalApprovalStatus(signal: Pick<StudyTradeSignal, 'approvalStatus' | 'rule'>): StudyApprovalStatus {
  if (signal.approvalStatus) return signal.approvalStatus;
  if (signal.rule.kind === 'teacher-rule') return 'approved';
  if (signal.rule.kind === 'study-setting') return 'study-setting';
  if (signal.rule.kind === 'unresolved') return 'unresolved';
  return 'provisional';
}

/** Validate direction before computing R:R. Missing evidence is a watch, never a trade. */
export function assessStudyPlan(
  direction: StudyTradeSignal['direction'],
  entry: number,
  stop: number,
  target: number,
) {
  if ([entry, stop, target].some(price => Number.isFinite(price) && price <= 0)) {
    return { status: 'invalid' as const, ratio: null, reason: 'Entry, SL and TP1 prices must be positive' };
  }
  if (![entry, stop, target].every(Number.isFinite)) {
    if (Number.isFinite(entry) && Number.isFinite(stop)) {
      const partialRisk = direction === 'long' ? entry - stop : stop - entry;
      if (partialRisk <= 0) {
        return { status: 'invalid' as const, ratio: null, reason: 'Stop is on the wrong side of entry' };
      }
    }
    if (Number.isFinite(entry) && Number.isFinite(target)) {
      const partialReward = direction === 'long' ? target - entry : entry - target;
      if (partialReward <= 0) {
        return { status: 'invalid' as const, ratio: null, reason: 'TP1 is on the wrong side of entry' };
      }
    }
    const reason = !Number.isFinite(entry)
      ? 'Waiting Next Open · fill price unknown until next bar opens'
      : !Number.isFinite(stop)
        ? 'SL pending · structural invalidation required'
        : 'TP1 pending · target evidence required';
    return { status: 'watch' as const, ratio: null, reason };
  }
  const risk = direction === 'long' ? entry - stop : stop - entry;
  const reward = direction === 'long' ? target - entry : entry - target;
  if (risk <= 0 || reward <= 0) {
    return {
      status: 'invalid' as const,
      ratio: null,
      reason: risk <= 0 ? 'Stop is on the wrong side of entry' : 'TP1 is on the wrong side of entry',
    };
  }
  return {
    status: 'watch' as const,
    ratio: Number((reward / risk).toFixed(2)),
    reason: 'Provisional · model rule chain requires verification',
  };
}

type PlanLine = { key: 'entry' | 'sl' | 'tp1' | 'tp2'; price: number };

function isOrderedStudyTp2(direction: StudyTradeSignal['direction'], tp1: number, tp2: number): boolean {
  return Number.isFinite(tp1) && tp1 > 0 && Number.isFinite(tp2) && tp2 > 0 &&
    (direction === 'long' ? tp2 > tp1 : tp2 < tp1);
}

/** An unproved optional later target does not invalidate the separate Entry/SL/TP1 geometry. */
export function validatedStudyTp2(signal: StudyTradeSignal): number | undefined {
  return isOrderedStudyTp2(signal.direction, signal.tp1, signal.tp2) &&
    signal.planStatus !== 'invalid' &&
    assessStudyPlan(signal.direction, signal.entryPrice, signal.stopLoss, signal.tp1).status !== 'invalid'
    ? signal.tp2
    : undefined;
}

/** A rejected setup may keep its planned anchors, but it has no observed study entry. */
export function hasNoStudyEntry(signal: Pick<StudyTradeSignal, 'lifecycleState' | 'expectedNextOpenTime' | 'time'>) {
  return signal.lifecycleState === 'blocked' ||
    (signal.lifecycleState === 'spent' && signal.expectedNextOpenTime === signal.time);
}

/** Keep the recorded anchors visible for inspection, but withhold R and projections. */
export function requiresStopReview(signal: Pick<StudyTradeSignal, 'stopEvidence'> | null | undefined): boolean {
  return Boolean(signal?.stopEvidence?.reviewReason);
}

/** A provisional card can supply grey levels only when its required anchors are present. */
export function eligibleStudyPlanLines(signal: StudyTradeSignal): PlanLine[] {
  if (
    signal.lifecycleState === 'waiting-next-open' || hasNoStudyEntry(signal) || signal.planStatus === 'invalid' ||
    !Number.isFinite(signal.entryPrice) ||
    assessStudyPlan(signal.direction, signal.entryPrice, signal.stopLoss, signal.tp1).status === 'invalid'
  ) {
    return [];
  }
  const levels: PlanLine[] = [{ key: 'entry', price: signal.entryPrice }];
  if (Number.isFinite(signal.stopLoss)) levels.push({ key: 'sl', price: signal.stopLoss });
  if (Number.isFinite(signal.tp1)) levels.push({ key: 'tp1', price: signal.tp1 });
  const tp2 = validatedStudyTp2(signal);
  if (tp2 !== undefined) levels.push({ key: 'tp2', price: tp2 });
  return levels;
}

export interface SignalLifecycleEvaluation {
  state: StudySignalLifecycleState;
  reason: string;
  resolvedAt?: number;
  resolvedCandleTime?: number;
  ambiguousOrderReason?: string;
  expectedNextOpenTime?: number;
}

function hasUsableOpen(c: LiveCandle) {
  return !c.hasGap && !c.hasConflict && !(c.isClosed && c.isPartial) &&
    c.scheduledOpenObserved !== false && Number.isFinite(c.open) && c.open > 0;
}

/**
 * Single causal lifecycle evaluator shared by signal generation, selectFreshStudyPlan,
 * header card, plotted Entry/SL/TP levels, 10-candle scenario, inspector, and history.
 */
export function evaluateSignalLifecycle(
  signal: StudyTradeSignal,
  candles: readonly LiveCandle[],
  cutoff: number,
): SignalLifecycleEvaluation {
  const isNextOpen = signal.entryTiming === 'next-open';
  // The confirmation boundary fixes the scheduled open, even if a stale
  // record points at the first available bar after a gap.
  if (isNextOpen && signal.triggerConfirmedAt != null && signal.time !== signal.triggerConfirmedAt) {
    return {
      state: 'blocked',
      reason: 'Blocked · entry timestamp differs from the scheduled next open (no fill)',
      expectedNextOpenTime: signal.triggerConfirmedAt,
    };
  }
  // M2 entries are scheduled for the open *after* the closed retest.
  // An already-confirmed target hit on that retest cannot be scored as an
  // entry or a later outcome. Targets first established on this candle
  // are intentionally excluded: their earlier touch is not proved.
  if (signal.model === 'M2' && isNextOpen && signal.tp1 > 0 && Number.isFinite(signal.tp1) &&
      signal.triggerConfirmedAt != null && signal.triggerCandleTime != null &&
      Number.isFinite(signal.tp1ConfirmedAt) && signal.tp1ConfirmedAt! <= signal.triggerCandleTime) {
    const rows = candles.filter(bar => bar.openTime === signal.triggerCandleTime && bar.closeTime <= cutoff);
    const trigger = rows[0];
    if (trigger && getCloseBoundaryTimeMs(trigger.closeTime) === signal.triggerConfirmedAt &&
        rows.every(bar => isCompleteStudyEvidenceBar(bar) && !bar.hasGap && bar.closeTime === trigger.closeTime &&
          bar.open === trigger.open && bar.high === trigger.high && bar.low === trigger.low && bar.close === trigger.close) &&
        (signal.direction === 'long' ? trigger.high >= signal.tp1 : trigger.low <= signal.tp1)) {
      return {
        state:'spent',reason:'Spent · TP1 reached on the retest before the scheduled entry (no fill)',
        resolvedAt:signal.triggerConfirmedAt,resolvedCandleTime:trigger.openTime,expectedNextOpenTime:signal.time,
      };
    }
  }
  // Repeated identical rows are harmless. Conflicting observed rows cannot determine entry or outcome.
  const closedByOpen = new Map<number, { bar: LiveCandle; conflictKnownAt?: number }>();
  for (const bar of candles) {
    if (bar.closeTime > cutoff || bar.openTime < signal.time) continue;
    if (bar.hasConflict) {
      const knownAt = bar.closeTime + 1;
      const previous = closedByOpen.get(bar.openTime);
      closedByOpen.set(bar.openTime, { bar, conflictKnownAt: Math.max(previous?.conflictKnownAt ?? knownAt, knownAt) });
      continue;
    }
    if (!bar.isClosed || bar.isPartial) continue;
    const existing = closedByOpen.get(bar.openTime);
    if (!existing) { closedByOpen.set(bar.openTime, { bar }); continue; }
    const a = existing.bar;
    if (a.closeTime !== bar.closeTime || a.open !== bar.open || a.high !== bar.high ||
        a.low !== bar.low || a.close !== bar.close || Boolean(a.hasGap) !== Boolean(bar.hasGap)) {
      const knownAt = Math.max(a.closeTime, bar.closeTime) + 1;
      existing.conflictKnownAt = Math.max(existing.conflictKnownAt ?? knownAt, knownAt);
    }
  }
  const entryConflict = closedByOpen.get(signal.time)?.conflictKnownAt;
  if (entryConflict != null) {
    return {
      state: 'blocked',
      reason: 'Blocked · conflicting closed candles at entry (no fill)',
      resolvedAt: entryConflict,
      resolvedCandleTime: signal.time,
      ...(isNextOpen ? { expectedNextOpenTime: signal.time } : {}),
    };
  }
  // Only the open is observable before the entry candle closes. Duplicate rows
  // with different opens or a stale plan price cannot establish an entry.
  const boundaryRows = isNextOpen && signal.time <= cutoff
    ? candles.filter(c => c.openTime === signal.time) : [];
  // A contradictory copy of the bucket cannot reinstate an unobserved
  // opening price. Until its close is known, withhold the entry instead.
  const unobservedBoundary = boundaryRows.filter(c => c.scheduledOpenObserved === false);
  const closedUnobserved = unobservedBoundary.filter(c => isCompleteStudyEvidenceBar(c) && c.closeTime <= cutoff);
  if (closedUnobserved.length) {
    return {
      state:'blocked',
      reason:'Blocked · no observed price at the scheduled aggregate boundary (no entry)',
      resolvedAt:getCloseBoundaryTimeMs(closedUnobserved.reduce((last,c) => Math.max(last,c.closeTime), -Infinity)),
      resolvedCandleTime:signal.time, expectedNextOpenTime:signal.time,
    };
  }
  const observedOpens = new Set(unobservedBoundary.length ? [] : boundaryRows.filter(hasUsableOpen).map(c => c.open));
  const entryBarOpened = observedOpens.size === 1;
  if (observedOpens.size > 1 || (entryBarOpened && Number.isFinite(signal.entryPrice) && !observedOpens.has(signal.entryPrice))) {
    return {
      state:'blocked',
      reason: observedOpens.size > 1
        ? 'Blocked · conflicting observed prices at the scheduled open (no entry)'
        : 'Blocked · plan price does not match the observed scheduled open (no entry)',
      resolvedAt:signal.time, resolvedCandleTime:signal.time, expectedNextOpenTime:signal.time,
    };
  }
  const firstLaterClosedBar = candles.reduce<LiveCandle | undefined>((first,c) =>
    c.isClosed && !c.isPartial && c.openTime > signal.time && c.closeTime <= cutoff &&
    (!first || c.openTime < first.openTime) ? c : first, undefined);
  const closedTouch = signal.entryTiming !== 'touch' || candles.some(c =>
    c.openTime === signal.time && c.isClosed && !c.isPartial && !c.hasGap && c.closeTime <= cutoff &&
    Number.isFinite(signal.entryPrice) && c.low <= signal.entryPrice && c.high >= signal.entryPrice);
  const long = signal.direction === 'long';

  // Trigger closed, awaiting the next bar's actual open (never invent a fill price)
  if (isNextOpen && (!Number.isFinite(signal.entryPrice) || !entryBarOpened)) {
    if (firstLaterClosedBar) {
      return {
        state: 'blocked',
        reason: 'Blocked · missing interval at next open (no fill)',
        // The scheduled open is not the time we learned that it was missing.
        resolvedAt: firstLaterClosedBar.closeTime + 1,
        resolvedCandleTime: firstLaterClosedBar.openTime,
        expectedNextOpenTime: signal.time,
      };
    }
    return {
      state: 'waiting-next-open',
      reason: 'Waiting Next Open · next candle open pending (no fill price yet)',
    };
  }

  if (!closedTouch) {
    return {
      state:'blocked',
      reason:'Blocked · source touch is not proved by an available closed candle (no fill)',
      ...(firstLaterClosedBar ? {resolvedAt:firstLaterClosedBar.closeTime+1,
        resolvedCandleTime:firstLaterClosedBar.openTime,expectedNextOpenTime:signal.time} : {}),
    };
  }

  // Geometry / eligibility check at entry
  const geom = assessStudyPlan(signal.direction, signal.entryPrice, signal.stopLoss, signal.tp1);
  if (signal.planStatus === 'invalid' || geom.status === 'invalid') {
    if (
      Number.isFinite(signal.entryPrice) &&
      Number.isFinite(signal.stopLoss) &&
      (long ? signal.entryPrice <= signal.stopLoss : signal.entryPrice >= signal.stopLoss)
    ) {
      return {
        state: 'blocked',
        reason: 'Blocked · entry opened at or beyond structural SL',
        resolvedAt: signal.time,
        resolvedCandleTime: signal.time, ...(isNextOpen ? {expectedNextOpenTime:signal.time} : {}),
      };
    }
    if (
      Number.isFinite(signal.entryPrice) &&
      Number.isFinite(signal.tp1) &&
      (long ? signal.entryPrice >= signal.tp1 : signal.entryPrice <= signal.tp1)
    ) {
      return {
        state: 'spent',
        reason: 'Spent · next open already cleared TP1',
        resolvedAt: signal.time,
        resolvedCandleTime: signal.time, ...(isNextOpen ? {expectedNextOpenTime:signal.time} : {}),
      };
    }
    return {
      state: 'blocked',
      reason: signal.planReason ?? geom.reason,
      resolvedAt: signal.time,
      resolvedCandleTime: signal.time, ...(isNextOpen ? {expectedNextOpenTime:signal.time} : {}),
    };
  }

  // Evaluate entry bar itself (openTime === signal.time) and subsequent closed complete bars up to cutoff
  const relevantBars = [...closedByOpen.values()].sort((a, b) => a.bar.openTime - b.bar.openTime);

  let prior: LiveCandle | undefined;
  for (const {bar, conflictKnownAt} of relevantBars) {
    if (conflictKnownAt != null) {
      return {
        state:'data-gap-unverified',
        reason:'Outcome unverified · conflicting closed candles after entry; no TP or SL verdict',
        resolvedAt:conflictKnownAt,resolvedCandleTime:bar.openTime,
      };
    }
    const expected = prior ? prior.closeTime + 1 : signal.time;
    if (bar.openTime !== expected || (prior && bar.hasGap)) {
      return {
        state:'data-gap-unverified',
        reason:'Outcome unverified · missing candle after the observed entry; no TP or SL verdict',
        resolvedAt:bar.closeTime+1,resolvedCandleTime:bar.openTime,expectedNextOpenTime:expected,
      };
    }
    prior = bar;
    const hitSl =
      Number.isFinite(signal.stopLoss) &&
      (long ? bar.low <= signal.stopLoss : bar.high >= signal.stopLoss);
    const hitTp1 =
      Number.isFinite(signal.tp1) &&
      (long ? bar.high >= signal.tp1 : bar.low <= signal.tp1);

    // A close at 1R retires a pending-target watch on that bar. A later
    // retracement, stop or gap must not change its first terminal event.
    if (!hitSl && !Number.isFinite(signal.tp1) && Number.isFinite(signal.stopLoss)) {
      const travel = long ? bar.close - signal.entryPrice : signal.entryPrice - bar.close;
      if (travel >= Math.abs(signal.entryPrice - signal.stopLoss)) {
        return {
          state: 'spent',
          reason: 'Spent · price moved >= 1R while TP1 remained pending',
          resolvedAt: bar.closeTime + 1,
          resolvedCandleTime: bar.openTime,
        };
      }
    }

    if (bar.openTime === signal.time && signal.entryTiming === 'touch') {
      if (hitSl && (long ? bar.open <= signal.stopLoss : bar.open >= signal.stopLoss)) {
        return {
          state: 'ambiguous',
          reason: 'Ambiguous · touch candle opened at or beyond SL; the opening breach does not prove a stop after entry',
          ambiguousOrderReason: 'The available OHLC cannot establish a valid entry followed by a stop',
          resolvedAt: bar.closeTime + 1,
          resolvedCandleTime: bar.openTime,
        };
      }
      if (hitSl && hitTp1) {
        return {
          state: 'ambiguous',
          reason: 'Ambiguous · touch bar reached both SL and TP1 without intrabar tick order',
          ambiguousOrderReason: 'Both SL and TP1 reachable on touch-entry candle OHLC without intrabar tick order',
          resolvedAt: bar.closeTime + 1,
          resolvedCandleTime: bar.openTime,
        };
      }
      if (hitSl) {
        // A bar opening between entry and SL may visit the stop before
        // reaching entry. Only a close through SL then proves a later breach.
        const stopCouldPrecedeEntry = long
          ? bar.open < signal.entryPrice && bar.close > signal.stopLoss
          : bar.open > signal.entryPrice && bar.close < signal.stopLoss;
        if (stopCouldPrecedeEntry) {
          return {
            state: 'ambiguous',
            reason: 'Ambiguous · SL may have been reached before the entry touch',
            ambiguousOrderReason: 'The bar opened between entry and SL and did not close at or beyond SL',
            resolvedAt: bar.closeTime + 1,
            resolvedCandleTime: bar.openTime,
          };
        }
        return {
          state: 'stopped',
          reason: 'Stopped · observed touch and structural SL breach on entry bar',
          resolvedAt: bar.closeTime + 1,
          resolvedCandleTime: bar.openTime,
        };
      }
      if (hitTp1) {
        const openedAtOrThroughEntry = long
          ? bar.open <= signal.entryPrice
          : bar.open >= signal.entryPrice;
        if (!openedAtOrThroughEntry) {
          return {
            state: 'ambiguous',
            reason: 'Ambiguous · touch-entry bar hit TP1 from outside zone (intrabar order unresolved)',
            ambiguousOrderReason: 'Touch-entry bar opened outside entry zone and touched both entry and TP1; OHLC alone cannot prove order',
            resolvedAt: bar.closeTime + 1,
            resolvedCandleTime: bar.openTime,
          };
        }
        return {
          state: 'completed',
          reason: 'Completed · TP1 reached on entry bar',
          resolvedAt: bar.closeTime + 1,
          resolvedCandleTime: bar.openTime,
        };
      }
      continue;
    }

    // Next-open entry bar OR any bar strictly after entry bar
    if (hitSl && hitTp1) {
      return {
        state: 'ambiguous',
        reason: 'Ambiguous · both SL and TP1 reachable within same candle OHLC',
        ambiguousOrderReason: 'Both SL and TP1 reachable in same candle OHLC without intrabar tick order',
        resolvedAt: bar.closeTime + 1,
        resolvedCandleTime: bar.openTime,
      };
    }
    if (hitSl) {
      return {
        state: 'stopped',
        reason:
          bar.openTime === signal.time
            ? 'Stopped · entry-bar structural SL breached'
            : 'Stopped · structural SL breached on closed candle',
        resolvedAt: bar.closeTime + 1,
        resolvedCandleTime: bar.openTime,
      };
    }
    if (hitTp1) {
      return {
        state: 'completed',
        reason:
          bar.openTime === signal.time
            ? 'Completed · entry-bar TP1 reached'
            : 'Completed · TP1 reached on closed candle',
        resolvedAt: bar.closeTime + 1,
        resolvedCandleTime: bar.openTime,
      };
    }
  }

  return {
    state: 'active',
    reason: signal.planReason ?? geom.reason,
  };
}

export function isSignalCurrentLifecycleState(state: StudySignalLifecycleState | undefined): boolean {
  return state === 'active' || state === 'waiting-next-open';
}

function pendingPlanReason(entry: number, stop: number, target: number, targetLabel: string, review?: string) {
  const pending = [];
  if (review) pending.push('Stop needs review', review);
  if (!Number.isFinite(entry)) pending.push('Waiting Next Open · no fill price yet');
  if (!Number.isFinite(stop)) pending.push('SL pending · qualifying PD array required');
  if (!Number.isFinite(target)) pending.push(targetLabel);
  return pending.join(' · ');
}

/** Rewind an existing record to its trigger without copying facts learned from the next open. */
export function waitingStudySnapshot(signal: StudyTradeSignal): StudyTradeSignal {
  let entryZone = signal.entryZone;
  if (signal.model === 'M7' || signal.model === 'M8') {
    const recovery = signal.evidence?.find(e => e.openTime === signal.triggerCandleTime && e.isClosed);
    const ref = recovery?.close ?? signal.stopLoss;
    entryZone = [Math.min(signal.stopLoss, ref), Math.max(signal.stopLoss, ref)];
  }
  return {
    ...signal, entryPrice: NaN, entryZone, riskReward: null, lifecycleState: 'waiting-next-open',
    lifecycleReason: undefined, resolvedAt: undefined, resolvedCandleTime: undefined,
    ambiguousOrderReason: undefined, expectedNextOpenTime: undefined,
    stopEvidence: signal.stopEvidence && { ...signal.stopEvidence, distance: null },
    planStatus: 'watch',
    planReason: pendingPlanReason(NaN, signal.stopLoss, signal.tp1, signal.tp1Label, signal.stopEvidence?.reviewReason),
    notes: signal.notes?.replace(' · next candle open', ' · waiting next open (no fill yet)'),
  };
}

/** Current watch candidate at the chart cutoff. Reached, stopped, spent, blocked, or ambiguous plans stay in history only. */
export function selectFreshStudyPlan(
  signals: readonly StudyTradeSignal[],
  candles: readonly LiveCandle[],
  cutoff: number,
  regimeStart?: number,
  activeDirection?: StructureDirection | 'neutral',
): StudyTradeSignal | undefined {
  // Rank simultaneous candidates using the same evidence that will be displayed.
  if (!signals.length) return;
  const observed = new Set(candles.filter(c => c.openTime <= cutoff && hasUsableOpen(c)).map(c => c.openTime));
  const sorted = signals.map(signal => signal.entryTiming === 'next-open' && !observed.has(signal.time)
    ? waitingStudySnapshot(signal) : signal).sort((a, b) =>
    b.time - a.time ||
    Number(b.lifecycleState === 'waiting-next-open') - Number(a.lifecycleState === 'waiting-next-open') ||
    Number(Number.isFinite(b.tp1)) - Number(Number.isFinite(a.tp1)) ||
    Number(validatedStudyTp2(b) !== undefined) - Number(validatedStudyTp2(a) !== undefined) ||
    Number(Number.isFinite(b.stopLoss)) - Number(Number.isFinite(a.stopLoss)),
  );
  for (const signal of sorted) {
    const triggerClosedAt = signal.triggerConfirmedAt != null
      ? signal.triggerConfirmedAt - 1
      : signal.time;
    const isWaitingAtBoundary = signal.entryTiming === 'next-open' && signal.triggerConfirmedAt != null && cutoff >= triggerClosedAt;
    if (!isWaitingAtBoundary && signal.time > cutoff) continue;
    if (triggerClosedAt > cutoff || signal.time < (regimeStart ?? -Infinity)) continue;

    if (activeDirection && activeDirection !== 'neutral') {
      const expectedTradeDir = activeDirection === 'bullish' ? 'long' : 'short';
      const isPostRegimeLocal = signal.time > (regimeStart ?? -Infinity) && signal.notes.includes('local');
      if (signal.direction !== expectedTradeDir && !isPostRegimeLocal) continue;
    }

    const lifecycle = evaluateSignalLifecycle(signal, candles, cutoff);
    if (!isSignalCurrentLifecycleState(lifecycle.state)) continue;
    if (lifecycle.state === 'active' && eligibleStudyPlanLines(signal).length === 0) continue;

    return {
      ...signal,
      lifecycleState: lifecycle.state,
      lifecycleReason: lifecycle.reason,
      resolvedAt: lifecycle.resolvedAt,
      resolvedCandleTime: lifecycle.resolvedCandleTime,
      ambiguousOrderReason: lifecycle.ambiguousOrderReason,
      expectedNextOpenTime: lifecycle.expectedNextOpenTime,
      approvalStatus: resolveSignalApprovalStatus(signal),
    };
  }
}

export function parentRegimeStart(structure: TimeframeStructureResult | null | undefined, cutoff: number) {
  return structure?.events.reduce<number | undefined>((latest, event) => {
    // An MSS plots at the candle open. Its second close is the first knowable change.
    // Older records and native BOS rolls already use the decision time as their anchor.
    const decision = event.confirmationTime ?? event.time;
    return event.scope === 'parent' && (event.kind === 'MSS' ||
      (event.kind === 'BOS' && event.rule.ruleId === 'L03-BOS-ROLL')) && decision <= cutoff
      ? Math.max(latest ?? -Infinity, decision) : latest;
  }, undefined);
}

export function studyPlanContext(
  plan: StudyTradeSignal,
  structures: Partial<Record<LiveTimeframe, TimeframeStructureResult>>,
  options?: {
    cutoff?: number;
    capabilities?: Partial<Record<LiveTimeframe, TimeframeCapability>>;
  },
) {
  const cutoff = options?.cutoff ?? (plan.triggerConfirmedAt ?? plan.time);
  const capabilities = options?.capabilities;
  const direction = plan.direction === 'long' ? 'bullish' : 'bearish';
  const bias = (tf: LiveTimeframe) => {
    if (capabilities?.[tf]?.mode === 'unavailable') return 'unavailable';
    const structure = structures[tf];
    if (!structure) return 'not loaded';
    return (
      structure.points
        .filter(
          (point) =>
            point.scope === 'parent' &&
            point.pointKey === '2' &&
            point.confirmTime != null &&
            point.confirmTime <= cutoff,
        )
        .reduce<TimeframeStructureResult['points'][number] | undefined>(
          (latest, point) => (!latest || point.confirmTime! > latest.confirmTime! ? point : latest),
          undefined,
        )?.direction ?? 'pending'
    );
  };
  const matching = (tf: '5m' | '15m'): string | TimeframeStructureResult['events'][number] => {
    if (capabilities?.[tf]?.mode === 'unavailable') return 'unavailable';
    const structure = structures[tf];
    if (!structure || structure.closedCandleCount === 0) return 'not loaded';
    const cutoffStart = plan.triggerCandleTime ?? plan.time;
    if (structure.lastClosedTime != null && structure.lastClosedTime < cutoffStart) {
      return 'data pending';
    }
    const aligned = structure.events
      .filter(
        (event) =>
          event.time >= cutoffStart &&
          (event.confirmationTime ?? event.time) <= cutoff &&
          event.direction === direction &&
          (event.kind === 'HANDOFF' || event.kind === 'MSS'),
      )
      .at(-1);
    if (!aligned) return 'confirmation pending';
    const alignedTime = aligned.confirmationTime ?? aligned.time;
    const invalidatedByOpposingMss = structure.events.some(
      (event) =>
        event.kind === 'MSS' &&
        event.direction !== direction &&
        (event.confirmationTime ?? event.time) > alignedTime &&
        (event.confirmationTime ?? event.time) <= cutoff,
    );
    if (invalidatedByOpposingMss) return 'opposing MSS invalidated confirmation';
    return aligned;
  };
  return {
    biases: (['1w', '1d', '4h', '1h'] as const).map((tf) => ({ tf, direction: bias(tf) })),
    confirmations: (['5m', '15m'] as const).map(tf => {
      const match = matching(tf);
      return typeof match === 'string' ? {tf, status:match, event:undefined}
        : {tf, status:match.kind === 'HANDOFF' ? 'A–E handoff' : 'MSS', event:match};
    }),
  };
}

export function selectContextAreas(
  structure: TimeframeStructureResult | null | undefined, candles: readonly LiveCandle[], cutoff: number,
): StructureBoxZone[] {
  const closed = candles.filter(candle => candle.isClosed && candle.closeTime <= cutoff);
  const last = closed.at(-1);
  if (!last || !structure) return [];
  const parentEvents = structure.events.filter(event =>
    event.scope === 'parent' && (event.kind === 'MSS' || event.kind === 'BOS'));
  const known = parentEvents.filter(event => (event.confirmationTime ?? event.time) <= cutoff);
  // A full-history snapshot may contain a turn which has not closed at this replay cutoff.
  const activeDir = known.length === parentEvents.length && structure.parentDirection !== 'neutral'
    ? structure.parentDirection
    : known.at(-1)?.direction ?? 'neutral';
  const latestMss = known.filter(event => event.kind === 'MSS' &&
    (activeDir === 'neutral' || event.direction === activeDir)).at(-1);
  const latestMssTime = latestMss?.confirmationTime ?? latestMss?.time;
  const distance = (box: StructureBoxZone) => Math.max(box.bottom - last.close, last.close - box.top, 0);
  // Zone ownership shares exact engine history: a zone remains visible & extending until its own
  // approved retirement rule sets invalidatedAt <= cutoff / status === 'historical' (never retired on far-edge wick).
  const areas = structure.boxes.filter(box => box.revealTime <= cutoff &&
    (box.status !== 'historical' || (box.invalidatedAt != null && box.invalidatedAt > cutoff)) &&
    (box.invalidatedAt == null || box.invalidatedAt > cutoff) &&
    (activeDir === 'neutral' || box.direction === activeDir) &&
    (latestMssTime == null || box.revealTime >= latestMssTime))
    .sort((a,b) => Number(b.scope === 'parent') - Number(a.scope === 'parent') || distance(a) - distance(b) || b.revealTime - a.revealTime);
  return (['QML','BRK'] as const).flatMap(kind => areas.find(area => area.kind === kind) ?? []);
}

function isZoneAvailable(box: StructureBoxZone, i: number) {
  return box.revealIdx < i && (box.endIdx == null || i < box.endIdx);
}

function isZoneAvailableAtOpen(box: StructureBoxZone, i: number, bar: LiveCandle) {
  return box.revealIdx < i && (box.endIdx == null || box.endIdx > i ||
    (box.endIdx === i && box.invalidatedAt === bar.closeTime + 1));
}

// buildAutoFibs marks extensions historical at the end of the series. Recreate
// their eligibility at the signal close so later events cannot rewrite TP2.
function targetExtensionAt(structure: TimeframeStructureResult, trigger: number, asOf: number) {
  const fibs = (structure.autoFibs ?? []).filter(fib => !fib.displayOnly);
  const extension = fibs.reduce<(typeof fibs)[number] | undefined>((latest, fib) =>
    fib.kind === 'FIB-06' && fib.triggerTime <= asOf &&
    (!latest || fib.triggerTime >= latest.triggerTime) ? fib : latest, undefined);
  if (!extension || extension.status !== 'confirmed' || extension.confirmedTime == null ||
      extension.confirmedTime > asOf) return;
  const newer = fibs.filter(fib => fib.triggerTime > extension.triggerTime);
  if (newer.some(fib => fib.triggerTime <= asOf)) return;

  const boxes = structure.boxes.filter(box => box.scope === 'local' && box.revealTime === extension.triggerTime);
  const retiredLater = (box: StructureBoxZone) => box.invalidatedAt != null
    ? box.invalidatedAt > asOf : box.endIdx != null && box.endIdx > trigger;
  if (boxes.length && boxes.every(box => box.status === 'historical' && !retiredLater(box))) return;
  // An archived extension without a dated reason for its retirement is unproved.
  if (extension.historical && !newer.length && !boxes.some(retiredLater)) return;
  return extension;
}

type PriceArea = { bottom: number; top: number };
const inside = (a: PriceArea, b: PriceArea) => a.bottom <= b.top && b.bottom <= a.top;
const touches = (c: LiveCandle, area: PriceArea) => c.high >= area.bottom && c.low <= area.top;

function describeZoneStop(
  owner: StructureBoxZone, entrySourceId: string, area: PriceArea, triggerBar: LiveCandle,
  distance: number | null,
): StudyStopEvidence {
  const at = triggerBar.closeTime + 1;
  // The final status may include a subsequent test or retirement. Only the
  // first known contact by this close belongs in the original evidence.
  const touchedAt = owner.touchedAt != null && owner.touchedAt <= at
    ? owner.touchedAt : touches(triggerBar, owner) ? at : undefined;
  const statusAtTrigger = touchedAt == null ? 'untested' : touchedAt === at ? 'first-touch' : 'tested';
  const reasons = [];
  if (area.top === area.bottom) reasons.push('Entry zone has zero width');
  if (owner.id !== entrySourceId && statusAtTrigger === 'tested') {
    reasons.push('Stop uses a different, previously tested zone');
  }
  return {
    entrySourceId, sourceId: owner.id, sourceKind: owner.kind, sourceTf: owner.sourceTf, scope: owner.scope,
    sourceTime: owner.sourceCandleTime, revealTime: owner.revealTime, touchedAt, statusAtTrigger, distance,
    reviewReason: reasons.length ? reasons.join(' · ') : undefined,
  };
}

export function evaluateSbtStudySignals(params: {
  primaryTf: LiveTimeframe;
  candles: readonly LiveCandle[];
  structuresByTf: Partial<Record<LiveTimeframe, TimeframeStructureResult>>;
  settings: LiveStudySettings;
  instrument?: string;
  newsWindowsUtc?: readonly number[];
}): StudyTradeSignal[] {
  const { primaryTf, candles: rawCandles, structuresByTf, settings, instrument = '', newsWindowsUtc = [] } = params;
  const primary = structuresByTf[primaryTf];
  const closedOnly = rawCandles.filter((c) => c.isClosed && !c.isPartial);
  const trailingForming =
    rawCandles.length > 0 && !rawCandles[rawCandles.length - 1].isClosed && !rawCandles[rawCandles.length - 1].hasConflict
      ? rawCandles[rawCandles.length - 1]
      : null;
  const candles = trailingForming ? [...closedOnly, trailingForming] : closedOnly;
  if (!primary || candles.length < 3) return [];
  const timeBasis: TimeBasis = primary.timeBasis ?? candles[0]?.timeBasis ?? 'provider-native';
  const lastSeriesBar = candles[candles.length - 1];
  const tail = rawCandles.at(-1);
  const seriesCutoff = tail?.hasConflict ? tail.closeTime : lastSeriesBar.isClosed ? lastSeriesBar.closeTime : lastSeriesBar.openTime;
  const signals: StudyTradeSignal[] = [];

  const isContiguousNextBar = (
    triggerBar: LiveCandle,
    candidate: LiveCandle | undefined,
  ): candidate is LiveCandle => {
    if (!candidate || candidate.hasGap || candidate.hasConflict || triggerBar.hasConflict) return false;
    if (candidate.isClosed && candidate.isPartial) return false;
    return candidate.openTime === triggerBar.closeTime + 1;
  };

  const add = (
    model: StudyTradeSignal['model'], title: string, direction: 'long' | 'short',
    sourceId: string, trigger: number, entryIdx: number, entry: number, area: PriceArea,
    stopAnchor: number, target: number, targetLabel: string, evidence: CandleEvidence[], citation: string,
    notes: string, stopOwner?: LiveCandle | StructureBoxZone, forcedTiming?: 'touch' | 'next-open', tp1ConfirmedAt?: number,
  ) => {
    const triggerBar = candles[trigger];
    if (!triggerBar?.isClosed || triggerBar.isPartial) return;
    const nextOpen = forcedTiming ? forcedTiming === 'next-open' : entryIdx > trigger;
    const rawNextBar = nextOpen ? candles[entryIdx] : triggerBar;
    const bar = nextOpen
      ? isContiguousNextBar(triggerBar, rawNextBar) && hasUsableOpen(rawNextBar)
        ? rawNextBar
        : undefined
      : rawNextBar;
    const barOpenTime = bar?.openTime ?? (triggerBar.closeTime + 1);
    const confirmationTime = triggerBar.closeTime + 1;
    const resolvedEntry = bar ? entry : NaN;
    const sweepSource = stopOwner && !('kind' in stopOwner) ? stopOwner : undefined;
    const stopBox = stopOwner && 'kind' in stopOwner ? stopOwner : undefined;
    // A touch cannot use information first established at the end of its candle.
    // The H4 alternative is a complete, aligned parent leg, never a way to
    // manufacture a missing local target from an unrelated later swing.
    const reference = nextOpen ? triggerBar.close : entry;
    const knownAt = nextOpen ? confirmationTime : triggerBar.openTime;
    const h4 = structuresByTf['4h'];
    const contextDirection = direction === 'long' ? 'bullish' : 'bearish';
    if (primaryTf === '1h' && !sweepSource && settings.firstTpRule === 'h4-p3' &&
        Number.isFinite(target) && h4 && !h4.history?.limited && h4.instrument === primary.instrument &&
        h4.feed === primary.feed && (!h4.timeBasis || h4.timeBasis === timeBasis) &&
        h4.lastClosedTime != null && knownAt < h4.lastClosedTime + 4*3600000) {
      const regime = parentRegimeStart(h4, knownAt) ?? -Infinity;
      const area = h4.boxes.filter(b => b.scope === 'parent' && b.direction === contextDirection &&
        b.sourceTf === '4h' && b.revealTime >= regime && b.revealTime <= triggerBar.openTime &&
        (b.invalidatedAt == null ? b.status !== 'historical' : b.invalidatedAt > knownAt) &&
        reference >= b.bottom && reference <= b.top).sort((a,b) => b.revealTime - a.revealTime)[0];
      const owner = area && h4.points.find(p => p.scope === 'parent' && p.direction === contextDirection &&
        p.sourceTf === '4h' && p.status === 'confirmed' && p.confirmTime != null && p.confirmTime <= area.revealTime &&
        p.extremeTime === area.sourceCandleTime && (area.kind === 'BRK'
          ? p.pointKey === '2' : p.pointKey === '1' || p.pointKey.startsWith('3.')));
      const third = owner && h4.points.find(p => p.scope === 'parent' && p.pointKey === '3' &&
        p.sourceTf === '4h' && p.direction === contextDirection && p.sequenceId === owner.sequenceId &&
        p.status === 'confirmed' && p.confirmTime != null && p.confirmTime >= area.revealTime && p.confirmTime <= knownAt);
      const candle = third?.evidence.find(c => c.openTime === third.extremeTime && c.isClosed);
      if (third && candle && (direction === 'long' ? candle.close > reference : candle.close < reference)) {
        target = candle.close;
        if (model === 'M2') tp1ConfirmedAt = third.confirmTime ?? undefined;
        targetLabel = 'H4 Point 3 close · aligned L10 area';
        evidence = [...evidence, {...candle, role:targetLabel + ' · ' + third.id}];
      }
    }
    const stop = stopAnchor;
    const geometry = assessStudyPlan(direction, resolvedEntry, stop, target);
    const distance = Number.isFinite(resolvedEntry) && Number.isFinite(stop)
      ? Math.abs(resolvedEntry - stop) : null;
    const stopEvidence: StudyStopEvidence | undefined = stopBox
      ? describeZoneStop(stopBox, sourceId, area, triggerBar, distance)
      : sweepSource ? {
          entrySourceId: sourceId, sourceId, sourceKind: 'sweep', sourceTf: primaryTf, scope: 'parent',
          sourceTime: sweepSource.openTime, revealTime: confirmationTime, statusAtTrigger: 'sweep', distance,
        } : undefined;
    let reason = geometry.reason;
    if (geometry.status !== 'invalid') {
      const pending = pendingPlanReason(resolvedEntry, stop, target, targetLabel, stopEvidence?.reviewReason);
      if (pending) reason = pending;
      else if (geometry.ratio !== null && distance != null && Math.abs(target - resolvedEntry) < 2 * distance) reason = 'Below lecture minimum 1:2 · provisional study only';
    }
    // Keep trigger-time anchors even if a later open invalidates the plan.
    // validatedStudyTp2 withholds invalid geometry from the display.
    const fib = Number.isFinite(target) && (nextOpen || geometry.status !== 'invalid')
      ? targetExtensionAt(primary, nextOpen ? trigger : trigger - 1, knownAt) : undefined;
    const laterTarget = fib && fib.direction === contextDirection
      ? fib.levels.flatMap(level => {
          if (!isOrderedStudyTp2(direction, target, level.price)) return [];
          const zone = primary.boxes.find(box => (box.kind === 'QML' || box.kind === 'BRK') &&
            (nextOpen ? isZoneAvailable(box, trigger) : isZoneAvailableAtOpen(box, trigger, triggerBar)) &&
            level.price >= box.bottom && level.price <= box.top);
          return zone ? [{fib, level, zone}] : [];
        }).sort((a, b) => Math.abs(a.level.price - target) - Math.abs(b.level.price - target))[0]
      : undefined;
    // Keep the selected owner. A different zone can share its boundary price.
    const stopSource = sweepSource ?? stopBox?.evidence[0] ?? (stopBox && candles[stopBox.sourceCandleIdx]);

    const draftSignal: StudyTradeSignal = {
      id: [primaryTf, timeBasis, model, sourceId, barOpenTime].join('-'), model, modelTitle: title, direction,
      timeframe: primaryTf, timeBasis, htfContextTf: '4h', time: barOpenTime, candleIdx: entryIdx,
      triggerCandleTime: triggerBar.openTime, triggerConfirmedAt: confirmationTime,
      entryTiming: nextOpen ? 'next-open' : 'touch',
      entryPrice: resolvedEntry, entryZone: [area.bottom, area.top], stopLoss: stop, stopEvidence,
      tp1: target, tp1Label: targetLabel, tp1ConfirmedAt,
      tp2: laterTarget?.level.price ?? NaN,
      tp2Label: laterTarget
        ? `Later target · [${primaryTf}] FIB-06 ${laterTarget.level.ratio} · ${laterTarget.fib.id} overlaps ${laterTarget.zone.id}`
        : 'TP2 pending · confirmed extension and structure overlap required',
      riskReward: null,
      planStatus: geometry.status, planReason: reason,
      approvalStatus: 'provisional',
      newsCaution: settings.newsFilterEnabled && isInNewsWindow(barOpenTime, newsWindowsUtc, settings.newsCooldownMinutes),
      rule: {ruleId: 'SBT-' + model, lecture: citation, kind: 'draft', summary: notes},
      evidence: [...evidence, ...(stopSource ? [{...stopSource,role:'SL source · structural invalidation'}] : []), toEv(nextOpen ? 'Closed test / recovery' : 'Touch and close confirmation', triggerBar)],
      notes: notes + ' · ' + (sweepSource ? 'Sweep wick invalidation' : 'Entry-timeframe structural invalidation') +
        ' · ' + targetLabel +
        (nextOpen ? (bar ? ' · next candle open' : ' · waiting next open (no fill yet)') : ' · touch time within candle unknown') +
        ' · provisional pending model and higher-timeframe verification',
    };

    const lifecycle = evaluateSignalLifecycle(draftSignal, rawCandles, seriesCutoff);
    if (nextOpen && lifecycle.state === 'spent' && lifecycle.resolvedCandleTime === triggerBar.openTime) {
      draftSignal.entryPrice = NaN;
      draftSignal.planStatus = 'watch';
      draftSignal.planReason = lifecycle.reason;
      if (draftSignal.stopEvidence) draftSignal.stopEvidence = { ...draftSignal.stopEvidence, distance:null };
      draftSignal.notes = notes + ' · ' + targetLabel + ' · target reached before the scheduled open, no entry';
    }
    draftSignal.lifecycleState = lifecycle.state;
    draftSignal.lifecycleReason = lifecycle.reason;
    draftSignal.resolvedAt = lifecycle.resolvedAt;
    draftSignal.resolvedCandleTime = lifecycle.resolvedCandleTime;
    draftSignal.ambiguousOrderReason = lifecycle.ambiguousOrderReason;
    draftSignal.expectedNextOpenTime = lifecycle.expectedNextOpenTime;
    draftSignal.approvalStatus = resolveSignalApprovalStatus(draftSignal);
    signals.push(draftSignal);
  };

  for (const box of primary.boxes) {
    const bullish = box.direction === 'bullish';
    const direction = bullish ? 'long' : 'short';
    const source = candles[box.sourceCandleIdx];
    if (!source) continue;
    const sourcePoint = primary.points
      .filter(p => p.scope === box.scope && p.direction === box.direction &&
        p.extremeIdx === box.sourceCandleIdx && p.extremeTime === box.sourceCandleTime &&
        p.status === 'confirmed' && p.confirmIdx != null && p.confirmIdx <= box.revealIdx &&
        p.confirmTime != null && p.confirmTime <= box.revealTime &&
        (box.kind === 'BRK'
          ? p.pointKey === '2'
          : box.sourcePointLabel.startsWith('3')
            ? p.pointKey.startsWith('3.')
            : p.pointKey === '1' || p.pointKey.startsWith('3.')))
      .sort((a, b) => (b.confirmIdx ?? 0) - (a.confirmIdx ?? 0))[0];
    if (!sourcePoint) continue;
    const third = primary.points.find(p => p.scope === box.scope && p.direction === box.direction &&
      p.sequenceId === sourcePoint.sequenceId && (p.pointKey === '3' || p.pointKey === 'E') && p.status === 'confirmed' &&
      p.confirmIdx !== null && p.confirmIdx >= box.revealIdx);
    const opposingMssIdx = primary.events.find(e =>
      e.scope === 'parent' && e.kind === 'MSS' && e.direction !== box.direction && e.candleIdx > box.revealIdx,
    )?.candleIdx ?? Infinity;
    const availableFrom = box.revealIdx + 1;
    const leg = candles.slice(box.sourceCandleIdx, box.revealIdx + 1);
    if (!leg.at(-1)?.isClosed || source.openTime !== box.sourceCandleTime ||
        candles[box.revealIdx]?.closeTime + 1 !== box.revealTime) continue;
    const continuousLeg = leg.every((bar, idx) => !idx || areContiguousStudyEvidenceBars(leg[idx - 1], bar));
    type Gap = { area: PriceArea; origin: LiveCandle; displacement: LiveCandle; confirmation: LiveCandle };
    const gaps: Gap[] = [];
    let ftr: LiveCandle | undefined;
    let obFvg: (Gap & { orderBlockBounds: PriceArea; orderBlockCandles: LiveCandle[] }) | undefined;
    // L07: an opposite candle aligns with an existing Area 1 before the
    // break. Neither the P1 candle itself nor the break can provide it.
    for (let k = box.sourceCandleIdx + 1; continuousLeg && k <= box.revealIdx; k++) {
      const c = candles[k];
      const opposite = bullish ? c.close < c.open : c.close > c.open;
      // A wick-only contact can be chart context, not the pre-break FTR.
      // Keep searching for a body contact inside this same causal leg.
      if (opposite && k < box.revealIdx &&
          Math.min(c.open,c.close) <= box.top && Math.max(c.open,c.close) >= box.bottom) ftr = c;
      if (k - 2 < box.sourceCandleIdx) continue;
      const left = candles[k - 2], middle = candles[k - 1];
      if (bullish ? middle.close <= middle.open : middle.close >= middle.open) continue;
      const candidate = bullish ? {bottom:left.high, top:c.low} : {bottom:c.high, top:left.low};
      if (candidate.bottom >= candidate.top || !inside(candidate, box)) continue;
      // Ignore a gap that was already revisited before this zone became
      // observable. A later gap cannot replace the original block's evidence.
      const prior = candles.slice(k + 1, box.revealIdx + 1);
      if (prior.some(bar => touches(bar, candidate))) continue;
      const gap: Gap = {area:candidate, origin:left, displacement:middle, confirmation:c};
      gaps.push(gap);
      const isLeftOpp = bullish ? left.close < left.open : left.close > left.open;
      if (!obFvg && isLeftOpp) {
        let runStart = k - 2;
        while (runStart > 0) {
          const prevBar = candles[runStart - 1];
          if (!areContiguousStudyEvidenceBars(prevBar, candles[runStart]) ||
              !(bullish ? prevBar.close < prevBar.open : prevBar.close > prevBar.open)) break;
          runStart -= 1;
        }
        const obSlice = candles.slice(runStart, k - 1);
        // L12 10:37–11:30 keeps the whole run as evidence but focuses on
        // its final opposite candle. A wick on an earlier bar is insufficient.
        const obArea = {bottom:left.low, top:left.high};
        const displacedThroughOb = bullish ? c.close > left.open : c.close < left.open;
        if (displacedThroughOb && inside(obArea, box) && !prior.some(bar => touches(bar, obArea))) {
          obFvg = { ...gap, orderBlockBounds: obArea, orderBlockCandles: obSlice };
        }
      }
    }
    const done = new Set<string>();
    for (let i = availableFrom; i < candles.length && i < opposingMssIdx; i++) {
      const c = candles[i];
      if (!isContiguousNextBar(candles[i-1], c) || !c.isClosed) break;
      // A closing invalidation is learned *after* a possible first touch.
      // Keep that candle for touch models only, with the original stop owner.
      const atOpen = (b: StructureBoxZone) => isZoneAvailableAtOpen(b, i, c);
      if (!atOpen(box)) break;
      if (!touches(c, box)) {
        // A prior wick may have entered a projecting part of a gap without
        // ever reaching Area 1. It is no longer an untested gap.
        for (let j = gaps.length - 1; j >= 0; j--) {
          if (touches(c, gaps[j].area)) gaps.splice(j, 1);
        }
        continue;
      }
      const stopAt = (onTouch: boolean) => {
        const owner = primary.boxes.filter(b => b.direction === box.direction &&
          (onTouch ? atOpen(b) : isZoneAvailable(b, i)) &&
          (bullish ? b.bottom < box.top : b.top > box.bottom))
          .sort((a,b) => bullish ? b.bottom - a.bottom : a.top - b.top)[0];
        return {stopBox:owner, stop:owner ? (bullish ? owner.bottom : owner.top) : NaN};
      };
      const resolveBoxTarget = (entryPrice: number, model: StudyTradeSignal['model']) => {
        if (model === 'M3') {
          return { target: NaN, tpLabel: 'TP1 pending · Area 3 exact anchor unresolved', targetBarForEv: undefined };
        }
        const knownIdx = model === 'M2' ? i : i - 1;
        const targetBar = third?.confirmIdx != null && third.confirmIdx <= knownIdx &&
          third.confirmTime != null && third.confirmTime <= candles[knownIdx].closeTime + 1
          ? candles[third.extremeIdx] : undefined;
        if (!targetBar || !third || targetBar.openTime !== third.extremeTime || !targetBar.isClosed) {
          return { target: NaN, tpLabel: 'TP1 pending · P3 unconfirmed at trigger', targetBarForEv: undefined };
        }
        if (bullish ? targetBar.close > entryPrice : targetBar.close < entryPrice) {
          const suffix = model === 'M1' ? '' : ' (provisional ref)';
          return { target: targetBar.close, tpLabel: `TP1 · P3 source candle close${suffix}`, targetBarForEv: targetBar };
        }
        return { target: NaN, tpLabel: 'TP1 unavailable · P3 source candle close is not beyond entry', targetBarForEv: targetBar };
      };
      const touch = (
        model: StudyTradeSignal['model'],
        label: string,
        region: PriceArea,
        citation: string,
        extraEvidence: CandleEvidence[] = [],
      ) => {
        if (done.has(model) || !touches(c, region)) return;
        done.add(model);
        const entry = Math.min(region.top, Math.max(region.bottom, c.open));
        const { target, tpLabel, targetBarForEv } = resolveBoxTarget(entry, model);
        // A P3/E first confirmed by the touch candle was not known at the
        // touch. The area has still been visited and cannot be reused as fresh.
        if (model === 'M1' && !targetBarForEv) return;
        const evidence = [
          toEv('Source zone', source),
          ...extraEvidence,
          ...(targetBarForEv ? [toEv('P3 target source', targetBarForEv)] : []),
        ];
        const {stopBox, stop} = stopAt(true);
        add(model, label, direction, box.id, i, i, entry, region, stop, target, tpLabel, evidence, citation,
          'First closed touch of ' + box.scope + ' ' + box.kind + ' · ' + (model === 'M1' ? 'P2' : 'OB + FVG candidate'), stopBox);
      };
      if (box.kind === 'BRK') touch('M1', 'Model 1 · Area 2 first touch', box, 'L06 16:35–23:40');
      if (obFvg) {
        const { orderBlockBounds, orderBlockCandles, origin, displacement, confirmation } = obFvg;
        const obFvgEv: CandleEvidence[] = [
          ...orderBlockCandles.map((obBar, idx) => toEv(orderBlockCandles.length > 1 ? `Order Block (${idx + 1}/${orderBlockCandles.length})` : 'Order Block', obBar)),
          toEv('FVG Origin (1/3)', origin),
          toEv('FVG Displacement (2/3)', displacement),
          toEv('FVG Confirm (3/3)', confirmation),
        ];
        touch(
          box.kind === 'BRK' ? 'M4' : 'M5',
          box.kind === 'BRK' ? 'Model 4 · OB and FVG at Area 2' : 'Model 5 · OB and FVG at Area 1',
          box.kind === 'QML' ? box :
            { bottom: Math.max(box.bottom, orderBlockBounds.bottom), top: Math.min(box.top, orderBlockBounds.top) },
          'L12 10:33–19:55',
          obFvgEv,
        );
      }
      if (box.kind !== 'QML') continue;
      if (!isZoneAvailable(box, i) ||
          (bullish ? c.close < box.bottom : c.close > box.top)) break;
      const {stopBox, stop} = stopAt(false);
      const rawNext = candles[i + 1];
      const next = isContiguousNextBar(c, rawNext) && hasUsableOpen(rawNext) ? rawNext : undefined;
      const nextEntry = next ? next.open : NaN;
      if (ftr && !done.has('M2') && (bullish ? c.close > box.top : c.close < box.bottom)) {
        done.add('M2');
        const { target, tpLabel, targetBarForEv } = resolveBoxTarget(c.close, 'M2');
        const evidence = [toEv('Source zone', source), ...(targetBarForEv ? [toEv('P3 target source', targetBarForEv)] : [])];
        add('M2', 'Model 2 · Area 1 FTR test', direction, box.id, i, i + 1, nextEntry, box, stop, target, tpLabel,
          [...evidence, toEv('Pre-break opposite candle', ftr)], 'L07 01:26–09:30',
          'Pre-break FTR body touches ' + box.scope + ' QML; retest closed on the qualifying side', stopBox, 'next-open',
          targetBarForEv && Number.isFinite(target) ? third?.confirmTime ?? undefined : undefined);
      }
      if (!done.has('M3')) {
        // The first return belongs to the gap actually tested. A failed
        // close through the overlap ends Model 3 for this formation (L07).
        const gap = gaps.find(g => touches(c, g.area));
        if (!gap) continue;
        done.add('M3');
        const overlap = {bottom:Math.max(box.bottom, gap.area.bottom), top:Math.min(box.top, gap.area.top)};
        if (bullish ? c.close < overlap.bottom : c.close > overlap.top) continue;
        const { target, tpLabel } = resolveBoxTarget(c.close, 'M3');
        add('M3','Model 3 · Area 1 FVG test',direction,box.id,i,i+1,nextEntry,overlap,stop,target,tpLabel,
          [toEv('Source zone', source), toEv('Breaking-leg FVG origin', gap.origin),
            toEv('Breaking-leg FVG displacement', gap.displacement), toEv('Breaking-leg FVG confirmation', gap.confirmation)],
          'L07 16:28–20:40 / L08 02:36–06:53',
          'Closed test of the overlapping FVG and ' + box.scope + ' Area 1', stopBox, 'next-open');
      }
    }
  }

  for (const point of primary.points.filter(p => p.scope === 'parent' && p.status === 'confirmed' &&
    (p.pointKey === '1' || p.pointKey.startsWith('3.') || p.pointKey === '2'))) {
    // A continuation's rolled 3.x is the new P1, with its own formation time.
    const isM8 = point.pointKey !== '2';
    const model = isM8 ? 'M8' : 'M7';
    const isLong = point.direction === 'bullish';
    const formation = primary.points.find(p => p.scope === 'parent' && p.sequenceId === point.sequenceId &&
      p.direction === point.direction && p.pointKey === '2' && p.status === 'confirmed');
    if (formation?.confirmIdx == null || point.confirmIdx == null || point.confirmIdx > formation.confirmIdx) continue;
    // When a continuation forms a new P1/P2, the old prices remain history.
    // Do not turn a later visit to a retired level into another sweep.
    const nextFormation = primary.points.find(p => p.scope === 'parent' && p.pointKey === '2' &&
      p.status === 'confirmed' && p.sequenceId !== point.sequenceId && p.confirmIdx != null &&
      p.confirmIdx > formation.confirmIdx!);
    const opposingMss = primary.events.find(e => e.scope === 'parent' && e.kind === 'MSS' &&
      e.direction !== point.direction && e.candleIdx > formation.confirmIdx!);
    const until = Math.min(nextFormation?.confirmIdx ?? Infinity, opposingMss?.candleIdx ?? Infinity);
    const level = point.price;
    const source = candles[point.extremeIdx];
    if (!source || source.openTime !== point.extremeTime) continue;
    const owner = primary.boxes.find(b => b.scope === 'parent' && b.direction === point.direction &&
      b.kind === (isM8 ? 'QML' : 'BRK') && b.revealIdx === formation.confirmIdx && b.sourceCandleIdx === point.extremeIdx);
    const zone = owner ?? {bottom:level, top:level};
    const beyond = (price:number) => isLong ? price < level : price > level;
    let firstVisit: LiveCandle | undefined;
    let beyondCloses = 0;
    for (let i = formation.confirmIdx + 1; i < candles.length && i < until; i++) {
      const prev = candles[i - 1], c = candles[i], rawNext = candles[i + 1];
      const next = isContiguousNextBar(c, rawNext) && hasUsableOpen(rawNext) ? rawNext : undefined;
      if (!c.isClosed || !isContiguousNextBar(prev, c)) break;
      if (!firstVisit && touches(c, zone)) firstVisit = c;
      // The first bar must actually sweep the level, even for a two-bar reclaim.
      const priorBeyond = beyondCloses === 1 && !beyond(prev.open);
      const wick = beyondCloses === 0 && !beyond(c.open) && beyond(isLong ? c.low : c.high);
      beyondCloses = beyond(c.close) ? beyondCloses + 1 : 0;
      // M7 expires on two closes. M8 can still form a *new* sweep, but
      // recovering from an old run of closes is neither a wick nor the next bar.
      if (!isM8 && beyondCloses >= 2) break;
      const reclaim = isLong ? c.close > level : c.close < level;
      if (!reclaim || !(wick || priorBeyond)) continue;
      const sweepStart = priorBeyond ? prev : c;
      if (!firstVisit || firstVisit.openTime >= sweepStart.openTime) continue;
      const freshAtSweep = (area: PriceArea & {revealTime:number; touchedAt?:number; invalidatedAt?:number}) =>
        area.revealTime <= sweepStart.openTime && (area.touchedAt == null || area.touchedAt > sweepStart.openTime) &&
        (area.invalidatedAt == null || area.invalidatedAt > sweepStart.openTime);
      const competing = primary.boxes.some(b => b.id !== owner?.id && freshAtSweep(b) &&
        level >= b.bottom && level <= b.top);
      const freshGap = primary.fvgs?.some(g => freshAtSweep(g) && inside(g, zone));
      if (competing || freshGap) continue;
      const sweepSource = priorBeyond && (isLong ? prev.low < c.low : prev.high > c.high) ? prev : c;
      const sweep = isLong ? sweepSource.low : sweepSource.high;
      const rawWick = (p: typeof point) => {
        const ev = p.evidence.find(e => e.openTime === p.extremeTime);
        return ev ? (isLong ? ev.high : ev.low) : p.rawPrice ?? p.price;
      };
      const reachesWick = (bar: LiveCandle, p: typeof point) =>
        isLong ? bar.high >= rawWick(p) : bar.low <= rawWick(p);
      const entryRef = next ? next.open : c.close;
      const candidates = primary.points.filter(p => isM8 && p.scope === 'parent' && p.pointKey === '3' && p.status === 'confirmed' &&
        p.direction === point.direction && p.confirmIdx != null && p.confirmIdx <= i &&
        p.confirmTime != null && p.confirmTime <= c.closeTime + 1 && candles[p.extremeIdx]?.openTime === p.extremeTime &&
        // Must belong to same active structural cycle (no opposing parent MSS between P3 confirm and trigger)
        !primary.events.some(e =>
          e.scope === 'parent' && e.kind === 'MSS' && e.direction !== point.direction &&
          e.candleIdx > p.confirmIdx! && e.candleIdx <= i,
        ) &&
        // Select from the swings still untouched at the start of the trigger.
        !candles.slice(p.confirmIdx + 1, i).some(bar => bar.isClosed && reachesWick(bar, p)));
      // The next open can spend the trigger's target, never replace it.
      // Choose the swing before checking the recovery high/low. Even a close
      // beyond it cannot promote an older target in its place.
      const external = candidates.filter(p => isLong ? rawWick(p) > level : rawWick(p) < level)
        .sort((a,b) => b.extremeTime-a.extremeTime)[0];
      // Decision 5 leaves M7 unscored. M8 may use only the external study
      // anchor, and never an older substitute after touching it on recovery.
      const reviewTarget = external != null && reachesWick(c, external);
      const target = external && !reviewTarget ? rawWick(external) : NaN;
      const targetLabel = reviewTarget ? 'TP1 pending · trigger reached the external swing'
        : external ? 'External confirmed swing wick · study setting' : isM8 ? 'TP1 pending' : 'TP1 pending evidence';
      const swingRole = reviewTarget ? 'External swing for review ' : 'External target ';
      const nextEntry = next ? next.open : NaN;
      add(model,isM8 ? 'Model 8 · Retested Level 1 Sweep' : 'Model 7 · Retested Level 2 Sweep',
        isLong ? 'long':'short',point.id,i,i+1,nextEntry,{bottom:Math.min(sweep,entryRef),top:Math.max(sweep,entryRef)},
        sweep,target,targetLabel,
        [toEv(point.pointKey.startsWith('3.') ? 'Source rolled P1' : 'Source '+point.pointKey,source),
          toEv('Prior area visit',firstVisit),
          ...(priorBeyond ? [toEv('Initial close beyond',prev)] : []),
          ...(external ? [toEv(swingRole+external.id,candles[external.extremeIdx])] : [])],
        'L13 28:53–37:30', 'Sweep recovery' + (isM8 && isLong ? ' · bullish TP1 word “excel” interpreted as external in translation' : ''),
        sweepSource, 'next-open');
      break;
    }
  }
  return signals.sort((a,b) => a.time-b.time);
}
