import { buildAutoFibs } from './autoFibs';
import { updateCourseReturns } from './courseReturns';
import { areContiguousStudyEvidenceBars, isCompleteStudyEvidenceBar } from './timeframeAggregator';
import type {
  CandleEvidence,
  CourseReturnArea,
  CourseReturnGroup,
  DoubleReturnZone,
  FvgZone,
  LiveCandle,
  LiveStudySettings,
  LiveTimeframe,
  LocalWaveState,
  MotherCandleBox,
  RuleAttribution,
  StructureBoxZone,
  StructureDirection,
  StructureEventMark,
  StructurePointMark,
  TimeBasis,
  TimeframeStructureResult,
} from '../types/liveMarking';
import type { StudyRule } from '../types/study';

export const DEFAULT_LIVE_STUDY_SETTINGS: LiveStudySettings = {
  stopBufferPips: 3,
  pipSizes: { XAUUSD: 0.1 },
  rtRuleMode: 'codebook-l03',
  motherCancelBoundary: 'open',
  bInvalidates: false,
  boxInvalidation: true,
  equalBoundaryCounts: false,
  wickFilterEnabled: true,
  wickMaxMultipleOfBody: 2,
  h1LevelEntryRule: 'm3-mss',
  firstTpRule: 'h4-p3',
  mssTimeframeRule: 'm5-min',
  chochDetector: 'unselected',
  doubleTopTwoWickDetector: false,
  htfCancelCloses: 1,
  oversizedZoneOverride: true,
  newsFilterEnabled: false,
  newsCooldownMinutes: 30,
};

function toEvidence(role: string, c: LiveCandle): CandleEvidence {
  return {
    role,
    closeTime: c.closeTime,
    openTime: c.openTime,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
    isClosed: c.isClosed,
  };
}

function getCloseBoundaryTime(c: LiveCandle): number {
  return c.closeTime + 1;
}

function makeRule(
  ruleId: string,
  lecture: string,
  summary: string,
  kind: RuleAttribution['kind'],
  codebookRules?: readonly StudyRule[],
  gradeOverride?: string,
): RuleAttribution {
  const matched = codebookRules?.find((r) => r.id === ruleId);
  if (matched) {
    return {
      ruleId: matched.id,
      lecture: `Lecture ${String(matched.lectureNumber).padStart(2, '0')} (${matched.timestamp})`,
      summary: matched.approvedForCodebook && matched.approvedWording
        ? matched.approvedWording
        : matched.plainMeaning,
      kind: kind === 'unresolved' ? 'unresolved' : kind === 'study-setting' ? 'study-setting' : matched.approvedForCodebook ? 'teacher-rule' : kind,
      grade: gradeOverride ?? (matched.approvedForCodebook ? 'TQ' : matched.evidenceStatus === 'teacher-stated' ? 'TQ' : 'Candidate'),
    };
  }
  return {
    ruleId,
    lecture,
    summary,
    kind,
    grade: gradeOverride ?? (kind === 'teacher-rule' ? 'TQ' : kind === 'study-setting' ? 'Study' : kind === 'unresolved' ? 'Unresolved' : 'Draft'),
  };
}

function isBullish(c: LiveCandle): boolean {
  return c.close > c.open;
}

function isBearish(c: LiveCandle): boolean {
  return c.close < c.open;
}

// Subtracting decimal OHLC prices can put an exactly 2× wick just over the
// threshold. Scale the roundoff allowance to the quoted prices, not a tick size.
function exceedsWickLimit(c: LiveCandle, tip: number, wick: number, multiple: number): boolean {
  const body = Math.abs(c.close - c.open);
  if (body === 0) return false;
  const scale = Math.max(Math.abs(c.open), Math.abs(c.close), Math.abs(tip));
  return wick - body * multiple > Number.EPSILON * scale * (1 + Math.abs(multiple));
}

// Unlike the strict wick filter, the optional oversized body preset includes 2×.
function hasOversizedBody(c: LiveCandle, prior: readonly LiveCandle[]): boolean {
  if (!prior.length || !isCompleteStudyEvidenceBar(c)) return false;
  let total = 0;
  let scale = Math.max(Math.abs(c.open), Math.abs(c.close));
  for (const bar of prior) {
    if (!isCompleteStudyEvidenceBar(bar)) return false;
    total += Math.abs(bar.open - bar.close);
    scale = Math.max(scale, Math.abs(bar.open), Math.abs(bar.close));
  }
  const body = Math.abs(c.open - c.close);
  return total > 0 && body > 0 && body - 2 * (total / prior.length) >= -3 * Number.EPSILON * scale;
}

/**
 * L17 (09:09-09:22): A wick strictly > 2x its own candle body (body === 0 NOT applied)
 * is ignored for MARKED PRICES ONLY (effective high = max(O,C), effective low = min(O,C)).
 */
export function isUpperWickFiltered(
  c: LiveCandle,
  settings: LiveStudySettings = DEFAULT_LIVE_STUDY_SETTINGS,
): boolean {
  if (!settings.wickFilterEnabled) return false;
  const upperWick = c.high - Math.max(c.open, c.close);
  return exceedsWickLimit(c, c.high, upperWick, settings.wickMaxMultipleOfBody);
}

export function isLowerWickFiltered(
  c: LiveCandle,
  settings: LiveStudySettings = DEFAULT_LIVE_STUDY_SETTINGS,
): boolean {
  if (!settings.wickFilterEnabled) return false;
  const lowerWick = Math.min(c.open, c.close) - c.low;
  return exceedsWickLimit(c, c.low, lowerWick, settings.wickMaxMultipleOfBody);
}

export function getEffectiveHigh(
  c: LiveCandle,
  settings: LiveStudySettings = DEFAULT_LIVE_STUDY_SETTINGS,
): number {
  return isUpperWickFiltered(c, settings) ? Math.max(c.open, c.close) : c.high;
}

export function getEffectiveLow(
  c: LiveCandle,
  settings: LiveStudySettings = DEFAULT_LIVE_STUDY_SETTINGS,
): number {
  return isLowerWickFiltered(c, settings) ? Math.min(c.open, c.close) : c.low;
}

function cmpBelow(a: number, b: number, equalCounts: boolean): boolean {
  return equalCounts ? a <= b : a < b;
}

function cmpAbove(a: number, b: number, equalCounts: boolean): boolean {
  return equalCounts ? a >= b : a > b;
}

/**
 * Exact QML (P1) & Breaker (P2) Box Bounds Table (§3):
 * - Bullish QML (P1): candle CLOSE -> effective HIGH
 * - Bearish QML (P1): effective LOW -> candle CLOSE
 * - Bullish BRK (P2): effective LOW -> candle OPEN
 * - Bearish BRK (P2): candle OPEN -> effective HIGH
 */
export function computeStructureBoxBounds(
  candle: LiveCandle,
  kind: 'QML' | 'BRK',
  direction: StructureDirection,
  settings: LiveStudySettings = DEFAULT_LIVE_STUDY_SETTINGS,
): { top: number; bottom: number } {
  if (kind === 'QML') {
    if (direction === 'bullish') {
      const a = candle.close;
      const b = getEffectiveHigh(candle, settings);
      return { bottom: Math.min(a, b), top: Math.max(a, b) };
    }
    const a = getEffectiveLow(candle, settings);
    const b = candle.close;
    return { bottom: Math.min(a, b), top: Math.max(a, b) };
  }

  // Breaker (P2)
  if (direction === 'bullish') {
    const a = getEffectiveLow(candle, settings);
    const b = candle.open;
    return { bottom: Math.min(a, b), top: Math.max(a, b) };
  }
  const a = candle.open;
  const b = getEffectiveHigh(candle, settings);
  return { bottom: Math.min(a, b), top: Math.max(a, b) };
}

function findExtremeIndex(
  candles: readonly LiveCandle[],
  fromIdx: number,
  toIdx: number,
  mode: 'high' | 'low',
  settings: LiveStudySettings,
): number {
  const start = Math.max(0, fromIdx);
  const end = Math.min(candles.length - 1, toIdx);
  // Most ranges include a verified decision candle. An intervening B or D
  // search excludes the break candle and can have no reliable source (-1).
  let best = -1;
  for (let i = start; i <= end; i += 1) {
    if (!isCompleteStudyEvidenceBar(candles[i])) continue;
    if (best === -1) {
      best = i;
      continue;
    }
    if (mode === 'high') {
      if (getEffectiveHigh(candles[i], settings) >= getEffectiveHigh(candles[best], settings)) {
        best = i;
      }
    } else {
      if (getEffectiveLow(candles[i], settings) <= getEffectiveLow(candles[best], settings)) {
        best = i;
      }
    }
  }
  return best;
}

export type MotherStepStatus = 'active' | 'qualified' | 'cancelled' | 'unresolved';

export interface MotherCandleEvaluation {
  status: MotherStepStatus;
  note: string;
  subcase?: 'a' | 'b';
  readings?: [string, string];
}

function buildUnresolvedReadings(
  mother: LiveCandle,
  x: LiveCandle,
  direction: StructureDirection,
): { subcase: 'a' | 'b'; readings: [string, string] } {
  const om = mother.open;
  if (direction === 'bullish') {
    const t = mother.high;
    const f = mother.low;
    if (x.close > om && x.close <= t) {
      return {
        subcase: 'b',
        readings: [
          `Open reading: close ${x.close} landed between open ${om} and near tip ${t} (would invalidate)`,
          `Tip reading: close ${x.close} <= near tip ${t} (stays pending until close > ${t})`,
        ],
      };
    }
    const farSuffix = x.close < f ? `; close ${x.close} < far ${f} so (a) wins` : '';
    return {
      subcase: 'a',
      readings: [
        `Open reading: wick high ${x.high} > open ${om} & close ${x.close} <= ${om}${farSuffix}`,
        `Tip reading: close ${x.close} <= near tip ${t} (cannot auto-confirm or auto-cancel)`,
      ],
    };
  }
  const t = mother.low;
  const f = mother.high;
  if (x.close >= t && x.close < om) {
    return {
      subcase: 'b',
      readings: [
        `Open reading: close ${x.close} landed between near tip ${t} and open ${om} (would invalidate)`,
        `Tip reading: close ${x.close} >= near tip ${t} (stays pending until close < ${t})`,
      ],
    };
  }
  const farSuffix = x.close > f ? `; close ${x.close} > far ${f} so (a) wins` : '';
  return {
    subcase: 'a',
    readings: [
      `Open reading: wick low ${x.low} < open ${om} & close ${x.close} >= ${om}${farSuffix}`,
      `Tip reading: close ${x.close} >= near tip ${t} (cannot auto-confirm or auto-cancel)`,
    ],
  };
}

/**
 * Pure L03 Mother Candle evaluator matching §3 & T2-03/T2-04 precedence strictly:
 * Red mother (bullish impulse pullback): Om = open (upper), T = high (wick tip), F = low (far line).
 * Per candle X, in exact order:
 *   1. (b) Om < close <= T -> "L03 case unresolved" (or invalid if bInvalidates=true)
 *   2. (a) high > Om and close <= Om -> "L03 case unresolved"
 *   3. close > T -> mother invalid
 *   4. close < F -> confirm
 *   5. else -> pending
 * Mirror identically for green mother (bearish impulse pullback).
 * Once unresolved or cancelled, no automatic confirm/cancel on subsequent candles.
 */
export function evaluateMotherCandleStep(
  mother: LiveCandle,
  x: LiveCandle,
  direction: StructureDirection,
  priorStatus: MotherStepStatus = 'active',
  settings: LiveStudySettings = DEFAULT_LIVE_STUDY_SETTINGS,
): MotherCandleEvaluation {
  if (priorStatus === 'unresolved') {
    return { status: 'unresolved', note: 'L03 case unresolved (frozen — no auto confirm/cancel)' };
  }
  if (priorStatus === 'cancelled') {
    return { status: 'cancelled', note: 'mother invalid' };
  }
  if (priorStatus === 'qualified') {
    return { status: 'qualified', note: 'confirm' };
  }

  const eq = settings.equalBoundaryCounts;
  const om = mother.open;

  if (direction === 'bullish') {
    const t = mother.high;
    const f = mother.low;
    // 1. (b) Om < close <= T
    if (cmpAbove(x.close, om, eq) && x.close <= t) {
      if (settings.bInvalidates) {
        return { status: 'cancelled', note: 'mother invalid ((b) invalidates ON)' };
      }
      const desc = buildUnresolvedReadings(mother, x, direction);
      return { status: 'unresolved', note: 'L03 case unresolved', subcase: desc.subcase, readings: desc.readings };
    }
    // 2. (a) high > Om and close <= Om
    if (cmpAbove(x.high, om, eq) && x.close <= om) {
      const desc = buildUnresolvedReadings(mother, x, direction);
      return { status: 'unresolved', note: 'L03 case unresolved', subcase: desc.subcase, readings: desc.readings };
    }
    // 3. close > T
    if (cmpAbove(x.close, t, eq)) {
      return { status: 'cancelled', note: 'mother invalid' };
    }
    // 4. close < F
    if (cmpBelow(x.close, f, eq)) {
      return { status: 'qualified', note: 'confirm' };
    }
    return { status: 'active', note: 'pending' };
  }

  // Bearish pullback (green mother mirror via 220-price): Om = open (lower), T = low (tip), F = high (far)
  const t = mother.low;
  const f = mother.high;
  if (x.close >= t && cmpBelow(x.close, om, eq)) {
    if (settings.bInvalidates) {
      return { status: 'cancelled', note: 'mother invalid ((b) invalidates ON)' };
    }
    const desc = buildUnresolvedReadings(mother, x, direction);
    return { status: 'unresolved', note: 'L03 case unresolved', subcase: desc.subcase, readings: desc.readings };
  }
  if (cmpBelow(x.low, om, eq) && x.close >= om) {
    const desc = buildUnresolvedReadings(mother, x, direction);
    return { status: 'unresolved', note: 'L03 case unresolved', subcase: desc.subcase, readings: desc.readings };
  }
  if (cmpBelow(x.close, t, eq)) {
    return { status: 'cancelled', note: 'mother invalid' };
  }
  if (cmpAbove(x.close, f, eq)) {
    return { status: 'qualified', note: 'confirm' };
  }
  return { status: 'active', note: 'pending' };
}

interface RetracementTracker {
  direction: StructureDirection;
  anchorExtremeIdx: number;
  motherIdx: number | null;
  motherStatus?: MotherStepStatus;
}

interface RetracementTrigger {
  confirmedIdx: number;
  ruleId: string;
  ruleLabel: string;
  evidence: CandleEvidence[];
  motherBox?: MotherCandleBox;
}

/**
 * Evaluates Lecture 03 OR retracement rules incrementally on bar `i`.
 * Reuses exact L03-R03 (two-candle), L03-R05 (inside-bar mother range), and L03-R06 (engulfing).
 */
function stepRetracementTracker(
  closedCandles: readonly LiveCandle[],
  i: number,
  tracker: RetracementTracker,
  tf: LiveTimeframe,
  settings: LiveStudySettings,
  motherBoxesOut: MotherCandleBox[],
  codebookRules?: readonly StudyRule[],
  idPrefix: string = tf,
): RetracementTrigger | null {
  if (i <= tracker.anchorExtremeIdx) return null;
  const curr = closedCandles[i];
  const prev = closedCandles[i - 1];
  const currentIsEvidence = isCompleteStudyEvidenceBar(curr);
  const consecutive = currentIsEvidence && prev != null && areContiguousStudyEvidenceBars(prev, curr);
  // Missing data could have confirmed or cancelled the old mother range. Start only
  // a new evidence chain here; never turn adjacent array rows into consecutive candles.
  if (!consecutive) {
    tracker.motherIdx = null;
    tracker.motherStatus = 'active';
  }
  if (!currentIsEvidence) return null;
  const eq = settings.equalBoundaryCounts;

  if (tracker.direction === 'bullish') {
    // Rising impulse -> bearish retracement trigger
    // Rule 3: Single bearish engulfing candle closing past prior candle low (L03-R06)
    if (
      consecutive && settings.rtRuleMode === 'codebook-l03' &&
      isBearish(curr) &&
      isBullish(prev) &&
      cmpBelow(curr.close, prev.low, eq)
    ) {
      return {
        confirmedIdx: i,
        ruleId: 'L03-R06',
        ruleLabel: 'Engulfing close < prior low',
        evidence: [toEvidence('Prior impulse candle', prev), toEvidence('Engulfing confirm close', curr)],
      };
    }

    // Rule 1: Two consecutive bearish candles where 2nd closes < 1st low (L03-R03)
    if (consecutive && isBearish(curr) && isBearish(prev) && cmpBelow(curr.close, prev.low, eq)) {
      return {
        confirmedIdx: i,
        ruleId: 'L03-R03',
        ruleLabel: 'Two-candle close < Bear 1 low',
        evidence: [toEvidence('Bear 1', prev), toEvidence('Bear 2 confirm close', curr)],
      };
    }

    if (settings.rtRuleMode === 'codebook-l03') {
      if (tracker.motherIdx === null && isBearish(curr)) {
        tracker.motherIdx = i;
        tracker.motherStatus = 'active';
        return null;
      }
      if (tracker.motherIdx !== null) {
        const mc = closedCandles[tracker.motherIdx];
        const cancelPrice =
          settings.motherCancelBoundary === 'open' ? mc.open : mc.high;
        const stepRes = evaluateMotherCandleStep(
          mc,
          curr,
          'bullish',
          tracker.motherStatus ?? 'active',
          settings,
        );
        if (stepRes.status === 'qualified') {
          const mBox: MotherCandleBox = {
            id: `${idPrefix}-MC-${mc.openTime}`,
            sourceTf: tf,
            direction: 'bullish',
            openTime: mc.openTime,
            candleIdx: tracker.motherIdx,
            openPrice: mc.open,
            highPrice: mc.high,
            lowPrice: mc.low,
            cancelBoundaryPrice: cancelPrice,
            qualifyBoundaryPrice: mc.low,
            status: 'qualified',
            resolvedAt: getCloseBoundaryTime(curr),
            resolutionNote: stepRes.note,
            decisionCandleTime: curr.openTime,
            decisionClosePrice: curr.close,
            rule: makeRule('L03-R05', 'Lecture 03 (19:43 / 22:05)', 'Close beyond Mother Candle far low confirms retracement.', 'draft', codebookRules),
            evidence: [toEvidence('Mother Candle', mc), toEvidence('Mother Low Break Close', curr)],
          };
          if (!motherBoxesOut.some((existing) => existing.id === mBox.id)) {
            motherBoxesOut.push(mBox);
          }
          tracker.motherIdx = null;
          tracker.motherStatus = 'active';
          return {
            confirmedIdx: i,
            ruleId: 'L03-R05',
            ruleLabel: 'RT-2 close < Mother low',
            evidence: [toEvidence('Mother Candle', mc), toEvidence('Confirm Close', curr)],
            motherBox: mBox,
          };
        }
        if (stepRes.status === 'unresolved') {
          if (tracker.motherStatus !== 'unresolved') {
            const uBox: MotherCandleBox = {
              id: `${idPrefix}-MC-${mc.openTime}`,
              sourceTf: tf,
              direction: 'bullish',
              openTime: mc.openTime,
              candleIdx: tracker.motherIdx,
              openPrice: mc.open,
              highPrice: mc.high,
              lowPrice: mc.low,
              cancelBoundaryPrice: cancelPrice,
              qualifyBoundaryPrice: mc.low,
              status: 'unresolved',
              resolvedAt: getCloseBoundaryTime(curr),
              resolutionNote: 'L03 case unresolved',
              decisionCandleTime: curr.openTime,
              decisionClosePrice: curr.close,
              unresolvedSubcase: stepRes.subcase,
              unresolvedReadings: stepRes.readings,
              rule: makeRule('L03-R05', 'Lecture 03 (22:28)', 'L03 case unresolved — neither automatically confirms nor cancels under Decision 4 [App wording — not a lecture rule].', 'unresolved', codebookRules, 'Unresolved'),
              evidence: [toEvidence('Mother Candle', mc), toEvidence('Unresolved Trigger Candle', curr)],
            };
            if (!motherBoxesOut.some((existing) => existing.id === uBox.id)) {
              motherBoxesOut.push(uBox);
            }
          }
          tracker.motherStatus = 'unresolved';
        } else if (stepRes.status === 'cancelled') {
          const cBox: MotherCandleBox = {
            id: `${idPrefix}-MC-${mc.openTime}`,
            sourceTf: tf,
            direction: 'bullish',
            openTime: mc.openTime,
            candleIdx: tracker.motherIdx,
            openPrice: mc.open,
            highPrice: mc.high,
            lowPrice: mc.low,
            cancelBoundaryPrice: cancelPrice,
            qualifyBoundaryPrice: mc.low,
            status: 'cancelled',
            resolvedAt: getCloseBoundaryTime(curr),
            resolutionNote: stepRes.note,
            decisionCandleTime: curr.openTime,
            decisionClosePrice: curr.close,
            rule: makeRule('L03-R05', 'Lecture 03 (22:28)', 'Close beyond Mother Candle near wick tip invalidated candidate.', 'draft', codebookRules),
            evidence: [toEvidence('Mother Candle', mc), toEvidence('Cancel Close', curr)],
          };
          if (!motherBoxesOut.some((existing) => existing.id === cBox.id)) {
            motherBoxesOut.push(cBox);
          }
          tracker.motherIdx = null;
          tracker.motherStatus = 'active';
        }
      }
    }
  } else {
    // Falling impulse -> bullish retracement trigger
    if (
      consecutive && settings.rtRuleMode === 'codebook-l03' &&
      isBullish(curr) &&
      isBearish(prev) &&
      cmpAbove(curr.close, prev.high, eq)
    ) {
      return {
        confirmedIdx: i,
        ruleId: 'L03-R06',
        ruleLabel: 'Engulfing close > prior high',
        evidence: [toEvidence('Prior impulse candle', prev), toEvidence('Engulfing confirm close', curr)],
      };
    }

    if (consecutive && isBullish(curr) && isBullish(prev) && cmpAbove(curr.close, prev.high, eq)) {
      return {
        confirmedIdx: i,
        ruleId: 'L03-R03',
        ruleLabel: 'Two-candle close > Bull 1 high',
        evidence: [toEvidence('Bull 1', prev), toEvidence('Bull 2 confirm close', curr)],
      };
    }

    if (settings.rtRuleMode === 'codebook-l03') {
      if (tracker.motherIdx === null && isBullish(curr)) {
        tracker.motherIdx = i;
        tracker.motherStatus = 'active';
        return null;
      }
      if (tracker.motherIdx !== null) {
        const mc = closedCandles[tracker.motherIdx];
        const cancelPrice =
          settings.motherCancelBoundary === 'open' ? mc.open : mc.low;
        const stepRes = evaluateMotherCandleStep(
          mc,
          curr,
          'bearish',
          tracker.motherStatus ?? 'active',
          settings,
        );
        if (stepRes.status === 'qualified') {
          const mBox: MotherCandleBox = {
            id: `${idPrefix}-MC-${mc.openTime}`,
            sourceTf: tf,
            direction: 'bearish',
            openTime: mc.openTime,
            candleIdx: tracker.motherIdx,
            openPrice: mc.open,
            highPrice: mc.high,
            lowPrice: mc.low,
            cancelBoundaryPrice: cancelPrice,
            qualifyBoundaryPrice: mc.high,
            status: 'qualified',
            resolvedAt: getCloseBoundaryTime(curr),
            resolutionNote: stepRes.note,
            decisionCandleTime: curr.openTime,
            decisionClosePrice: curr.close,
            rule: makeRule('L03-R05', 'Lecture 03 (19:43 / 22:05)', 'Close beyond Mother Candle far high confirms retracement.', 'draft', codebookRules),
            evidence: [toEvidence('Mother Candle', mc), toEvidence('Mother High Break Close', curr)],
          };
          if (!motherBoxesOut.some((existing) => existing.id === mBox.id)) {
            motherBoxesOut.push(mBox);
          }
          tracker.motherIdx = null;
          tracker.motherStatus = 'active';
          return {
            confirmedIdx: i,
            ruleId: 'L03-R05',
            ruleLabel: 'RT-2 close > Mother high',
            evidence: [toEvidence('Mother Candle', mc), toEvidence('Confirm Close', curr)],
            motherBox: mBox,
          };
        }
        if (stepRes.status === 'unresolved') {
          if (tracker.motherStatus !== 'unresolved') {
            const uBox: MotherCandleBox = {
              id: `${idPrefix}-MC-${mc.openTime}`,
              sourceTf: tf,
              direction: 'bearish',
              openTime: mc.openTime,
              candleIdx: tracker.motherIdx,
              openPrice: mc.open,
              highPrice: mc.high,
              lowPrice: mc.low,
              cancelBoundaryPrice: cancelPrice,
              qualifyBoundaryPrice: mc.high,
              status: 'unresolved',
              resolvedAt: getCloseBoundaryTime(curr),
              resolutionNote: 'L03 case unresolved',
              decisionCandleTime: curr.openTime,
              decisionClosePrice: curr.close,
              unresolvedSubcase: stepRes.subcase,
              unresolvedReadings: stepRes.readings,
              rule: makeRule('L03-R05', 'Lecture 03 (22:28)', 'L03 case unresolved — neither automatically confirms nor cancels under Decision 4 [App wording — not a lecture rule].', 'unresolved', codebookRules, 'Unresolved'),
              evidence: [toEvidence('Mother Candle', mc), toEvidence('Unresolved Trigger Candle', curr)],
            };
            if (!motherBoxesOut.some((existing) => existing.id === uBox.id)) {
              motherBoxesOut.push(uBox);
            }
          }
          tracker.motherStatus = 'unresolved';
        } else if (stepRes.status === 'cancelled') {
          const cBox: MotherCandleBox = {
            id: `${idPrefix}-MC-${mc.openTime}`,
            sourceTf: tf,
            direction: 'bearish',
            openTime: mc.openTime,
            candleIdx: tracker.motherIdx,
            openPrice: mc.open,
            highPrice: mc.high,
            lowPrice: mc.low,
            cancelBoundaryPrice: cancelPrice,
            qualifyBoundaryPrice: mc.high,
            status: 'cancelled',
            resolvedAt: getCloseBoundaryTime(curr),
            resolutionNote: stepRes.note,
            decisionCandleTime: curr.openTime,
            decisionClosePrice: curr.close,
            rule: makeRule('L03-R05', 'Lecture 03 (22:28)', 'Close beyond Mother Candle near wick tip invalidated candidate.', 'draft', codebookRules),
            evidence: [toEvidence('Mother Candle', mc), toEvidence('Cancel Close', curr)],
          };
          if (!motherBoxesOut.some((existing) => existing.id === cBox.id)) {
            motherBoxesOut.push(cBox);
          }
          tracker.motherIdx = null;
          tracker.motherStatus = 'active';
        }
      }
    }
  }
  return null;
}

interface InternalLocalTracker {
  direction: StructureDirection; // counter to parent
  parentSequenceId: number;
  startIdx: number;
  phase: 'SEEK_A' | 'SEEK_B' | 'SEEK_C' | 'SEEK_D' | 'SEEK_E' | 'HANDOFF_BOS';
  aIdx: number | null;
  bIdx: number | null;
  cIdx: number | null;
  dIdx: number | null;
  aExtremePrice: number | null;
  bExtremePrice: number | null;
  cExtremePrice: number | null;
  dExtremePrice: number | null;
  bestExtremeIdx: number;
  rtTracker: RetracementTracker;
  waveCount: number;
  emittedPoints: StructurePointMark[];
  handoffDone: boolean;
  handoffIdx: number | null;
  dRetracement: RetracementTracker | null;
  retracementEvidence: CandleEvidence[];
}

function createLocalTracker(
  localDir: StructureDirection,
  parentSeqId: number,
  startIdx: number,
  candles: readonly LiveCandle[],
): InternalLocalTracker {
  return {
    direction: localDir,
    parentSequenceId: parentSeqId,
    startIdx,
    phase: 'SEEK_A',
    aIdx: null,
    bIdx: null,
    cIdx: null,
    dIdx: null,
    aExtremePrice: null,
    bExtremePrice: null,
    cExtremePrice: null,
    dExtremePrice: null,
    bestExtremeIdx: startIdx,
    rtTracker: {
      direction: localDir,
      anchorExtremeIdx: startIdx,
      motherIdx: null,
    },
    waveCount: 0,
    emittedPoints: [],
    handoffDone: false,
    handoffIdx: null,
    dRetracement: null,
    retracementEvidence: [],
  };
}

function isNearDoubleExtreme(a: number, b: number): boolean {
  if (a === 0) return false;
  return Math.abs(a - b) / Math.abs(a) <= 0.0005;
}

/**
 * Pure, zero-lookahead multi-scope structure engine (Parent 1-2-3, QML/Breaker boxes,
 * Local A-E + C->1 / D->2 handoff, BOS 3.1 roll on old P3 wick, 2-close MSS / Failed MSS / Sweep).
 */
export interface StructureEvaluationContext {
  feed?: string;
  instrument?: string;
  timeBasis?: TimeBasis;
}

export function evaluateTimeframeStructure(
  allCandles: readonly LiveCandle[],
  timeframe: LiveTimeframe,
  settings: LiveStudySettings = DEFAULT_LIVE_STUDY_SETTINGS,
  codebookRules?: readonly StudyRule[],
  context: StructureEvaluationContext = {},
): TimeframeStructureResult {
  const feed = context.feed ?? 'hyperliquid';
  const instrument = context.instrument ?? 'UNSPECIFIED';
  const timeBasis: TimeBasis =
    context.timeBasis ?? allCandles[0]?.timeBasis ?? 'provider-native';
  const idPrefix = `${feed}:${instrument}:${timeBasis}:${timeframe}`;

  const closedCandles = allCandles.filter((c) => c.isClosed && !c.isPartial);
  const formingCandle =
    allCandles.length > 0 && !allCandles[allCandles.length - 1].isClosed
      ? allCandles[allCandles.length - 1]
      : null;

  const points: StructurePointMark[] = [];
  const boxes: StructureBoxZone[] = [];
  const courseReturnGroups: CourseReturnGroup[] = [];
  const courseDoubleReturns: DoubleReturnZone[] = [];
  const fvgs: FvgZone[] = [];
  const events: StructureEventMark[] = [];
  const motherCandles: MotherCandleBox[] = [];
  const localWaves: LocalWaveState[] = [];

  if (closedCandles.length < 2) {
    return {
      feed,
      instrument,
      timeBasis,
      timeframe,
      candleCount: allCandles.length,
      closedCandleCount: closedCandles.length,
      lastClosedTime: closedCandles.length > 0 ? getCloseBoundaryTime(closedCandles[closedCandles.length - 1]) : null,
      courseReturnGroups,
      courseDoubleReturns,
      fvgs,
      parentDirection: 'neutral',
      activeParentP1: null,
      activeParentP2: null,
      activeParentP3: null,
      points,
      boxes,
      events,
      motherCandles,
      localWaves,
      counts: {
        confirmedParentPoints: 0,
        confirmedLocalPoints: 0,
        confirmedTotalPoints: 0,
        activeQml: 0,
        activeBreaker: 0,
        historicalBoxes: 0,
        bos: 0,
        mss: 0,
        choch: 0,
        failedMss: 0,
        sweeps: 0,
        aePoints: 0,
        handoffs: 0,
      },
      emptyReason:
        allCandles.length > 0
          ? 'engine found no confirmed swing – check RT setting'
          : null,
    };
  }

  // Bootstrap bidirectional tracking until the first P1 confirms via L03 RT
  type ParentPhase = 'BOOTSTRAP' | 'SEEK_P2' | 'SEEK_P3' | 'CONFIRMED_123';
  let phase: ParentPhase = 'BOOTSTRAP';
  let direction: StructureDirection = 'bullish';
  let sequenceId = 1;
  let rollCount = 0;

  let p1Idx: number | null = null;
  let p1Price: number | null = null;
  let p2Idx: number | null = null;
  let p2Price: number | null = null;
  let p2ConfirmIdx: number | null = null;
  let p3Idx: number | null = null;
  let p3Price: number | null = null;
  let p3ConfirmIdx: number | null = null;

  // Opposite candidate tracking during BOOTSTRAP / pre-P2
  let bootBullArmed = false;
  let bootBearArmed = false;
  let bootSearchFromIdx = 0;
  let postMssExpectedDir: StructureDirection | null = null;
  let postMssOriginInvalidationPrice: number | null = null;
  let bootBullPeakIdx = 0;
  let bootBearTroughIdx = 0;
  let bootBullRt: RetracementTracker = {
    direction: 'bullish',
    anchorExtremeIdx: 0,
    motherIdx: null,
  };
  let bootBearRt: RetracementTracker = {
    direction: 'bearish',
    anchorExtremeIdx: 0,
    motherIdx: null,
  };
  let altP1Rt: ReturnType<typeof stepRetracementTracker> = null;
  let altP1Idx: number | null = null;
  let altP1Price: number | null = null;

  let activeRt: RetracementTracker = {
    direction: 'bullish',
    anchorExtremeIdx: 0,
    motherIdx: null,
  };

  let seekingBestExtremeIdx = 0;
  let pullbackExtremeIdx = 0;
  let mssFirstCloseIdx: number | null = null;
  let chochFirstCloseIdx: number | null = null;
  let chochEmittedForSeq = false;
  let localTracker: InternalLocalTracker | null = null;

  const eq = settings.equalBoundaryCounts;

  const addBoxPairOnBos = (
    scope: 'parent' | 'local',
    dir: StructureDirection,
    qIdx: number,
    qLabel: string,
    bIdx: number,
    bLabel: string,
    revealIdx: number,
    bosCandle: LiveCandle,
    rule: RuleAttribution,
    destination: StructureBoxZone[] = boxes,
  ) => {
    const qCandle = closedCandles[qIdx];
    const bCandle = closedCandles[bIdx];
    const qBounds = computeStructureBoxBounds(qCandle, 'QML', dir, settings);
    const bBounds = computeStructureBoxBounds(bCandle, 'BRK', dir, settings);
    const ordinaryBreakerBounds = { bottom: bBounds.bottom, top: bBounds.top };
    const priorBodies = closedCandles.slice(Math.max(0, bIdx - 20), bIdx);
    const narrowBreaker = settings.oversizedZoneOverride !== false &&
      priorBodies.length === 20 && hasOversizedBody(bCandle, priorBodies) &&
      (dir === 'bullish' ? bCandle.close < bCandle.open : bCandle.close > bCandle.open);
    if (narrowBreaker) {
      if (dir === 'bullish') bBounds.top = bCandle.close;
      else bBounds.bottom = bCandle.close;
    }
    const revealAtClose = getCloseBoundaryTime(bosCandle);

    destination.push({
      id: `${idPrefix}:${scope}:QML:${dir}:${qCandle.openTime}:${revealAtClose}`,
      feed,
      instrument,
      timeBasis,
      kind: 'QML',
      scope,
      sourceTf: timeframe,
      direction: dir,
      sourcePointLabel: qLabel,
      sourceCandleTime: qCandle.openTime,
      sourceCandleIdx: qIdx,
      revealTime: revealAtClose,
      revealIdx,
      top: qBounds.top,
      bottom: qBounds.bottom,
      endTime: null,
      endIdx: null,
      status: 'active',
      rule,
      evidence: [
        toEvidence(`${qLabel} QML Source Candle`, qCandle),
        toEvidence('1-2 Formation Confirm Close', bosCandle),
      ],
    });

    const breakerRule: RuleAttribution = narrowBreaker
      ? {
          ruleId: rule.ruleId,
          lecture: `${rule.lecture} · Study preset (2× 20-bar avg body)`,
          summary: `Close-to-wick oversized Breaker override (optional 2× 20-bar research assumption; ordinary open-to-wick bounds ${ordinaryBreakerBounds.bottom.toFixed(2)}–${ordinaryBreakerBounds.top.toFixed(2)}).`,
          kind: 'study-setting',
          grade: 'Study',
        }
      : rule;

    destination.push({
      id: `${idPrefix}:${scope}:BRK:${dir}:${bCandle.openTime}:${revealAtClose}`,
      feed,
      instrument,
      timeBasis,
      kind: 'BRK',
      scope,
      sourceTf: timeframe,
      direction: dir,
      sourcePointLabel: bLabel,
      sourceCandleTime: bCandle.openTime,
      sourceCandleIdx: bIdx,
      revealTime: revealAtClose,
      revealIdx,
      top: bBounds.top,
      bottom: bBounds.bottom,
      ...(narrowBreaker ? { ordinaryBounds: ordinaryBreakerBounds, oversizedOverrideApplied: true } : {}),
      endTime: null,
      endIdx: null,
      status: 'active',
      rule: breakerRule,
      evidence: [
        toEvidence(`${bLabel} Breaker Source Candle${narrowBreaker ? ' · oversized body, close-to-wick (study preset)' : ''}`, bCandle),
        toEvidence('1-2 Formation Confirm Close', bosCandle),
      ],
    });
  };

  const updateAllActiveBoxesForCandle = (curr: LiveCandle, i: number) => {
    for (const box of boxes) {
      if (box.status === 'historical' || i <= box.revealIdx) continue;
      if (settings.boxInvalidation) {
        if (box.direction === 'bullish') {
          if (curr.close < box.bottom) {
            box.status = 'historical';
            box.endTime = curr.openTime;
            box.endIdx = i;
            box.invalidatedAt = getCloseBoundaryTime(curr);
            box.invalidationCandle = toEvidence('Invalidating candle', curr);
            box.invalidationReason = `Body closed strictly below ${box.kind} bottom (${box.bottom.toFixed(2)}) [Study setting]`;
            continue;
          }
        } else {
          if (curr.close > box.top) {
            box.status = 'historical';
            box.endTime = curr.openTime;
            box.endIdx = i;
            box.invalidatedAt = getCloseBoundaryTime(curr);
            box.invalidationCandle = toEvidence('Invalidating candle', curr);
            box.invalidationReason = `Body closed strictly above ${box.kind} top (${box.top.toFixed(2)}) [Study setting]`;
            continue;
          }
        }
      }
      // Tested check (non-invalidating range overlap after reveal candle)
      if (box.status === 'active' && curr.low <= box.top && curr.high >= box.bottom) {
        box.status = 'tested';
        box.touchedAt = getCloseBoundaryTime(curr);
      }
    }
  };

  // The same C-close and D-source rules apply on a parent's MSS bar. In that case
  // the parent resets the tracker before stepLocalAeTracker, so capture the pair
  // here for teaching only. Never inject a local event or box into model inputs.
  const breaksC = (lt: InternalLocalTracker, curr: LiveCandle) =>
    lt.cExtremePrice != null && (lt.direction === 'bearish'
      ? cmpBelow(curr.close, lt.cExtremePrice, eq)
      : cmpAbove(curr.close, lt.cExtremePrice, eq));
  const resolveD = (lt: InternalLocalTracker, i: number) => lt.dIdx ??
    findExtremeIndex(closedCandles, lt.cIdx! + 1, i - 1, lt.direction === 'bearish' ? 'high' : 'low', settings);

  const revealCourseReturns = (event: StructureEventMark) => {
    const { id: mssId, candleIdx: i } = event;
    const curr = closedCandles[i];
    const revealTime = getCloseBoundaryTime(curr);
    const group: CourseReturnGroup = {
      id: `${mssId}:returns`, mssEventId: mssId, sourceTf: timeframe,
      scope: 'parent', sourceSequenceId: sequenceId, direction: event.direction,
      revealTime, revealIdx: i, status: 'active', areas: [],
    };
    courseReturnGroups.push(group);
    const pending = (reason: string) => {
      group.reason = reason;
      group.status = 'pending';
    };
    const areaFromBox = (box: StructureBoxZone, sourcePointId: string): CourseReturnArea => {
      const local = box.scope === 'local';
      const relation = box.kind === 'BRK'
        ? { kind: 'BRK', sourcePointLabel: local ? 'D' : 'P2' } as const
        : { kind: 'QML', sourcePointLabel: local ? 'C' : 'P1' } as const;
      const label = local ? `${relation.sourcePointLabel} ${box.kind}`
        : box.kind === 'BRK' ? 'Flipped P2 breaker' : 'P1 QML';
      return {
        ...relation, id: `${mssId}:${box.kind}`, sourceTf: timeframe, direction: box.direction,
        sourcePointId, mssEventId: mssId, ...(!local ? { sourceBoxId: box.id } : {}),
        sourceCandleTime: box.sourceCandleTime, sourceCandleIdx: box.sourceCandleIdx,
        revealTime, revealIdx: i, top: box.top, bottom: box.bottom,
        bigCandleApplied: !!box.oversizedOverrideApplied,
        ...(box.ordinaryBounds ? { ordinaryBounds: { ...box.ordinaryBounds } } : {}),
        endTime: null, endIdx: null, status: 'active',
        rule: box.oversizedOverrideApplied || local ? box.rule : makeRule(
          'L04-RETURN', 'Lecture 04 (12:52–16:07, 20:32–22:29)',
          `${label} revealed at the second consecutive close beyond protected P2.`,
          'teacher-rule', codebookRules,
        ),
        evidence: [
          toEvidence(`${label} source`, closedCandles[box.sourceCandleIdx]),
          ...event.evidence.slice(1),
        ],
      };
    };

    const lt = localTracker;
    if (lt?.phase === 'SEEK_D' && lt.parentSequenceId === sequenceId && lt.direction === event.direction &&
        lt.cIdx != null && i > lt.cIdx + 1 && breaksC(lt, curr)) {
      const d = resolveD(lt, i);
      if (d < 0) return pending('Pending C/D return areas. Wave D evidence is incomplete.');
      const cPoint = lt.emittedPoints.find(p => p.pointKey === 'C');
      if (!cPoint) return pending('Pending C/D return areas. Wave C confirmation is missing.');
      // Priority requires an intact counter-wave from the parent P3. A missing
      // close could have voided the wave or broken C before the shift.
      for (let j = lt.startIdx + 1; j <= i; j++) {
        if (!areContiguousStudyEvidenceBars(closedCandles[j - 1], closedCandles[j])) {
          return pending('Pending C/D return areas. The five-wave handoff evidence is incomplete.');
        }
      }
      const pair: StructureBoxZone[] = [];
      addBoxPairOnBos('local', lt.direction, lt.cIdx, 'C→1', d, 'D→2', i, curr,
        makeRule('L05-RETURN', 'Lecture 05 (36:09–37:08)',
          'A simultaneous five-wave handoff gives C and D priority at the parent shift.', 'teacher-rule', codebookRules), pair);
      group.status = 'handoff';
      group.reason = 'Five-wave handoff on the shift candle. C and D take priority.';
      group.areas = [
        areaFromBox(pair[0], cPoint.id),
        areaFromBox(pair[1], `${idPrefix}:local:D:${lt.direction}:${closedCandles[d].openTime}:${revealTime}`),
      ];
      return;
    }

    // Only this sequence can supply the sources. A roll promotes an old 3 to
    // this sequence's P1, but that same wick cannot also substitute for P3.
    const source = points.filter(p => p.scope === 'parent' && p.sequenceId === sequenceId &&
      p.direction === direction && p.status === 'confirmed' && p.confirmIdx != null && p.confirmIdx < i);
    const p1 = source.find(p => p.extremeIdx === p1Idx && (p.pointKey === '1' || p.pointKey.startsWith('3.')));
    const p2 = source.find(p => p.extremeIdx === p2Idx && p.pointKey === '2');
    const p3 = source.find(p => p.extremeIdx === p3Idx && p.pointKey === '3');
    if (!p3) return pending('Pending return areas. The source sequence had no confirmed P3 at this shift.');
    const pair = boxes.filter(b => b.scope === 'parent' && b.direction === direction && b.revealIdx === p2ConfirmIdx);
    const brk = pair.find(b => b.kind === 'BRK' && b.sourceCandleIdx === p2Idx);
    const qml = pair.find(b => b.kind === 'QML' && b.sourceCandleIdx === p1Idx);
    // Excluding an unverified wick from visible extrema cannot establish that
    // the remaining selected sources were the true extrema of the whole leg.
    if (!p1 || !p2 || !brk || !qml ||
        !closedCandles.slice(p1.extremeIdx, p3.confirmIdx! + 1).every(isCompleteStudyEvidenceBar)) {
      return pending('Pending return areas. Complete source candles for P1, P2 and P3 are required.');
    }

    const p3C = closedCandles[p3.extremeIdx];
    const prior20 = closedCandles.slice(Math.max(0, p3.extremeIdx - 20), p3.extremeIdx);
    const bigCandle = settings.oversizedZoneOverride !== false && hasOversizedBody(p3C, prior20);
    const isTop = p3.direction === 'bullish';
    const bodyRef = bigCandle ? p3C.close : p3C.open;
    const wickRef = isTop ? getEffectiveHigh(p3C, settings) : getEffectiveLow(p3C, settings);
    const ordinaryBottom = Math.min(p3C.open, wickRef);
    const ordinaryTop = Math.max(p3C.open, wickRef);
    const dzBottom = Math.min(bodyRef, wickRef);
    const dzTop = Math.max(bodyRef, wickRef);
    const dbl: CourseReturnArea = {
      kind: 'DBL', sourcePointLabel: 'P3', sourcePointId: p3.id,
      id: `${mssId}:DBL`,
      sourceTf: timeframe,
      direction: p3.direction,
      mssEventId: mssId,
      p3PointId: p3.id,
      sourceCandleTime: p3C.openTime,
      sourceCandleIdx: p3.extremeIdx,
      revealTime,
      revealIdx: i,
      top: dzTop,
      bottom: dzBottom,
      ...(bigCandle ? { ordinaryBounds: { bottom: ordinaryBottom, top: ordinaryTop } } : {}),
      bigCandleApplied: bigCandle,
      endTime: null,
      endIdx: null,
      status: 'active',
      rule: bigCandle
        ? makeRule(
            'L04-DBL-RETURN',
            `Lecture 04 (14:29) · Study preset (2× ${prior20.length}-bar avg body)`,
            `${isTop ? 'Double Top' : 'Double Bottom'} return zone using close → wick override (optional 2× average of ${prior20.length} available prior bars, ordinary open → wick ${ordinaryBottom.toFixed(2)}–${ordinaryTop.toFixed(2)}).`,
            'study-setting',
            codebookRules,
            'Study',
          )
        : makeRule(
            'L04-DBL-RETURN',
            'Lecture 04 (14:29–22:29)',
            `${isTop ? 'Double Top' : 'Double Bottom'} return zone (open → wick) revealed at MSS.`,
            'teacher-rule',
            codebookRules,
          ),
      evidence: [
        toEvidence(isTop ? 'P3 Top Candle' : 'P3 Bottom Candle', p3C),
        ...event.evidence.slice(1),
      ],
    };
    group.areas = [areaFromBox(brk, p2.id), areaFromBox(qml, p1.id), dbl];
    courseDoubleReturns.push(dbl);
  };

  const stepLocalAeTracker = (curr: LiveCandle, i: number) => {
    if (!localTracker) return;
    const lt = localTracker;
    const isBearLocal = lt.direction === 'bearish';

    // Update extreme candidate in local impulse direction using effective prices.
    // Same-color impulse extension resets anchorExtremeIdx & mother state; if an opposite-colored
    // candle sets the new extreme while no mother is active, allow it to open the RT-2 mother itself
    // without wiping any already active/unresolved mother.
    if (isBearLocal) {
      if (getEffectiveLow(curr, settings) <= getEffectiveLow(closedCandles[lt.bestExtremeIdx], settings)) {
        lt.bestExtremeIdx = i;
        if (isBearish(curr)) {
          lt.rtTracker.anchorExtremeIdx = i;
          lt.rtTracker.motherIdx = null;
          lt.rtTracker.motherStatus = 'active';
        } else if (lt.rtTracker.motherIdx === null) {
          lt.rtTracker.anchorExtremeIdx = Math.max(0, i - 1);
          lt.rtTracker.motherStatus = 'active';
        }
      }
    } else {
      if (getEffectiveHigh(curr, settings) >= getEffectiveHigh(closedCandles[lt.bestExtremeIdx], settings)) {
        lt.bestExtremeIdx = i;
        if (isBullish(curr)) {
          lt.rtTracker.anchorExtremeIdx = i;
          lt.rtTracker.motherIdx = null;
          lt.rtTracker.motherStatus = 'active';
        } else if (lt.rtTracker.motherIdx === null) {
          lt.rtTracker.anchorExtremeIdx = Math.max(0, i - 1);
          lt.rtTracker.motherStatus = 'active';
        }
      }
    }

    const internalRetracement = () => {
      if (i <= lt.rtTracker.anchorExtremeIdx) return null;
      const first = closedCandles[lt.rtTracker.anchorExtremeIdx + 1];
      if (isCompleteStudyEvidenceBar(first) && first.open === first.close) {
        const clearsDoji = closedCandles.slice(lt.rtTracker.anchorExtremeIdx + 1, i + 1)
          .some(bar => isCompleteStudyEvidenceBar(bar) && (isBearLocal ? bar.close > first.high : bar.close < first.low));
        if (!clearsDoji) return null;
      }
      return stepRetracementTracker(closedCandles, i, lt.rtTracker, timeframe, settings, motherCandles, codebookRules, idPrefix);
    };

    // L08 First-variation void: if internal sub-wave closes beyond internal P2 (B) before C-handoff completes
    if (
      (lt.phase === 'SEEK_C' || lt.phase === 'SEEK_D') &&
      lt.bExtremePrice !== null &&
      lt.bIdx !== null
    ) {
      const voidBroken = isBearLocal
        ? cmpAbove(curr.close, lt.bExtremePrice, eq)
        : cmpBelow(curr.close, lt.bExtremePrice, eq);
      if (voidBroken) {
        events.push({
          id: `${idPrefix}:local:VOID:${lt.direction}:${curr.openTime}`,
          kind: 'FIRST_VAR_VOID',
          scope: 'local',
          sourceTf: timeframe,
          direction: lt.direction,
          label: 'L08 1st-var void',
          price: lt.bExtremePrice,
          time: curr.openTime,
          confirmationTime: getCloseBoundaryTime(curr),
          candleIdx: i,
          rule: makeRule(
            'L08-VOID',
            'Lecture 08',
            'Internal sub-structure closed beyond internal P2 (Wave B) — first variation voided.',
            'draft',
            codebookRules,
          ),
          evidence: [
            toEvidence('Internal P2 (Wave B)', closedCandles[lt.bIdx!]),
            toEvidence('Void Close', curr),
          ],
        });
        localWaves.push({
          status: 'first-variation-void',
          direction: lt.direction,
          parentSequenceId: lt.parentSequenceId,
          points: lt.emittedPoints,
          note: 'L08 first-variation void beyond internal P2 (Wave B).',
        });
        localTracker = null;
        return;
      }
    }

    if (lt.phase === 'SEEK_A') {
      const trig = internalRetracement();
      if (trig) {
        const aIdx = findExtremeIndex(
          closedCandles,
          lt.startIdx + 1,
          trig.confirmedIdx,
          isBearLocal ? 'low' : 'high',
          settings,
        );
        const aC = closedCandles[aIdx];
        const aPrice = isBearLocal ? aC.low : aC.high;
        lt.aIdx = aIdx;
        lt.aExtremePrice = aPrice;
        lt.waveCount = 1;
        lt.phase = 'SEEK_B';
        const pt: StructurePointMark = {
          id: `${idPrefix}:local:A:${lt.direction}:${aC.openTime}:${getCloseBoundaryTime(curr)}`,
          scope: 'local',
          sourceTf: timeframe,
          direction: lt.direction,
          sequenceId: lt.parentSequenceId,
          pointKey: 'A',
          label: 'A',
          rawPrice: aPrice,
          price: isBearLocal ? getEffectiveLow(aC, settings) : getEffectiveHigh(aC, settings),
          extremeTime: aC.openTime,
          extremeIdx: aIdx,
          confirmTime: getCloseBoundaryTime(curr),
          confirmCandleOpenTime: curr.openTime,
          confirmIdx: i,
          status: 'confirmed',
          rule: makeRule('L05-AE', 'Lecture 05 / SBT Part 09', `Wave A confirmed via ${trig.ruleLabel}.`, 'draft', codebookRules),
          evidence: [toEvidence('Wave A Extreme', aC), ...trig.evidence],
        };
        points.push(pt);
        lt.emittedPoints.push(pt);
      }
      return;
    }

    if (lt.phase === 'SEEK_B' && lt.aExtremePrice !== null && lt.aIdx !== null) {
      // Body close beyond A confirms B
      const closedBeyondA = isBearLocal
        ? cmpBelow(curr.close, lt.aExtremePrice, eq)
        : cmpAbove(curr.close, lt.aExtremePrice, eq);
      if (closedBeyondA && i > lt.aIdx + 1) {
        const bIdx = findExtremeIndex(
          closedCandles,
          lt.aIdx + 1,
          i - 1,
          isBearLocal ? 'high' : 'low',
          settings,
        );
        // A later bar cannot stand in for the missing pullback before this break.
        if (bIdx < 0) {
          localTracker = null;
          return;
        }
        const bC = closedCandles[bIdx];
        const bPrice = isBearLocal ? bC.high : bC.low;
        lt.bIdx = bIdx;
        lt.bExtremePrice = bPrice;
        lt.waveCount = 2;
        lt.phase = 'SEEK_C';
        lt.bestExtremeIdx = i;
        lt.rtTracker = {
          direction: lt.direction,
          anchorExtremeIdx: i,
          motherIdx: null,
        };
        const pt: StructurePointMark = {
          id: `${idPrefix}:local:B:${lt.direction}:${bC.openTime}:${getCloseBoundaryTime(curr)}`,
          scope: 'local',
          sourceTf: timeframe,
          direction: lt.direction,
          sequenceId: lt.parentSequenceId,
          pointKey: 'B',
          label: 'B',
          rawPrice: bPrice,
          price: isBearLocal ? getEffectiveHigh(bC, settings) : getEffectiveLow(bC, settings),
          extremeTime: bC.openTime,
          extremeIdx: bIdx,
          confirmTime: getCloseBoundaryTime(curr),
          confirmCandleOpenTime: curr.openTime,
          confirmIdx: i,
          status: 'confirmed',
          rule: makeRule('L05-AE', 'Lecture 05 / SBT Part 09', 'Body close beyond Wave A confirms Wave B.', 'draft', codebookRules),
          evidence: [toEvidence('Wave B Extreme', bC), toEvidence(isBearLocal ? 'Close < Wave A' : 'Close > Wave A', curr)],
        };
        points.push(pt);
        lt.emittedPoints.push(pt);
      }
      return;
    }

    if (lt.phase === 'SEEK_C' && lt.bIdx !== null && lt.bExtremePrice !== null) {
      // Check L05 3-wave ignore: if price reverses beyond B without ever forming a C continuation swing
      const reversedPastB = isBearLocal
        ? cmpAbove(curr.close, lt.bExtremePrice, eq)
        : cmpBelow(curr.close, lt.bExtremePrice, eq);
      if (reversedPastB) {
        const cCandIdx = findExtremeIndex(
          closedCandles,
          lt.bIdx,
          i,
          isBearLocal ? 'low' : 'high',
          settings,
        );
        const cCandle = closedCandles[cCandIdx];
        const failedPastA = isBearLocal
          ? cCandle.low > (lt.aExtremePrice ?? Number.NEGATIVE_INFINITY)
          : cCandle.high < (lt.aExtremePrice ?? Number.POSITIVE_INFINITY);
        if (failedPastA) {
          events.push({
            id: `${idPrefix}:local:3WAVE:${lt.direction}:${curr.openTime}`,
            kind: 'THREE_WAVE_IGNORE',
            scope: 'local',
            sourceTf: timeframe,
            direction: lt.direction,
            label: '3-wave ignore (L05)',
            price: lt.bExtremePrice,
            time: curr.openTime,
            confirmationTime: getCloseBoundaryTime(curr),
            candleIdx: i,
            rule: makeRule(
              'L05-3WAVE',
              'Lecture 05',
              '3-wave correction failed to expand past Wave A before reversing through B — ignored under L05.',
              'draft',
              codebookRules,
            ),
            evidence: [toEvidence('Wave A', closedCandles[lt.aIdx!]), toEvidence('Wave B', closedCandles[lt.bIdx]), toEvidence('Reversal > B', curr)],
          });
          localWaves.push({
            status: 'three-wave-ignored',
            direction: lt.direction,
            parentSequenceId: lt.parentSequenceId,
            points: lt.emittedPoints,
            note: '3-wave correction failed to make 5-wave A-E expansion (L05 ignore).',
          });
          localTracker = null;
          return;
        }
      }

      const trig = internalRetracement();
      if (trig) {
        const cIdx = findExtremeIndex(
          closedCandles,
          lt.bIdx + 1,
          trig.confirmedIdx,
          isBearLocal ? 'low' : 'high',
          settings,
        );
        const cC = closedCandles[cIdx];
        const cPrice = isBearLocal ? cC.low : cC.high;
        lt.cIdx = cIdx;
        lt.cExtremePrice = cPrice;
        lt.waveCount = 3;
        lt.retracementEvidence = trig.evidence;
        if (cIdx < i) {
          lt.dRetracement = {
            direction: isBearLocal ? 'bullish' : 'bearish',
            anchorExtremeIdx: findExtremeIndex(closedCandles, cIdx + 1, i, isBearLocal ? 'high' : 'low', settings),
            motherIdx: null,
          };
        }
        lt.phase = 'SEEK_D';
        const pt: StructurePointMark = {
          id: `${idPrefix}:local:C:${lt.direction}:${cC.openTime}:${getCloseBoundaryTime(curr)}`,
          scope: 'local',
          sourceTf: timeframe,
          direction: lt.direction,
          sequenceId: lt.parentSequenceId,
          pointKey: 'C',
          label: 'C',
          rawPrice: cPrice,
          price: isBearLocal ? getEffectiveLow(cC, settings) : getEffectiveHigh(cC, settings),
          extremeTime: cC.openTime,
          extremeIdx: cIdx,
          confirmTime: getCloseBoundaryTime(curr),
          confirmCandleOpenTime: curr.openTime,
          confirmIdx: i,
          status: 'confirmed',
          rule: makeRule('L05-AE', 'Lecture 05 / SBT Part 09', `Wave C confirmed via ${trig.ruleLabel}.`, 'draft', codebookRules),
          evidence: [toEvidence('Wave C Extreme', cC), ...trig.evidence],
        };
        points.push(pt);
        lt.emittedPoints.push(pt);
      }
      return;
    }

    if (
      lt.phase === 'SEEK_D' &&
      lt.cIdx !== null &&
      lt.cExtremePrice !== null
    ) {
      // Handoff triggers when a closed candle body closes through C!
      const closedThroughC = breaksC(lt, curr);
      // A completed first retracement keeps its source even if a later rally
      // spikes higher before the break of C. The break bar cannot supply D.
      if (!closedThroughC && lt.dIdx === null) {
        const tracker = lt.dRetracement ?? { direction: isBearLocal ? 'bullish' : 'bearish', anchorExtremeIdx: i, motherIdx: null };
        lt.dRetracement = tracker;
        const previous = closedCandles[tracker.anchorExtremeIdx];
        const newExtreme = isBearLocal ? curr.high >= previous.high : curr.low <= previous.low;
        const trigger = stepRetracementTracker(closedCandles, i, tracker, timeframe, settings, motherCandles, codebookRules, idPrefix);
        if (trigger) {
          lt.dIdx = tracker.anchorExtremeIdx;
          lt.retracementEvidence = [...lt.retracementEvidence, ...trigger.evidence];
        } else if (newExtreme) {
          tracker.anchorExtremeIdx = i;
          tracker.motherIdx = null;
          tracker.motherStatus = 'active';
        }
      }
      if (closedThroughC && i > lt.cIdx + 1) {
        const dIdx = resolveD(lt, i);
        if (dIdx < 0) {
          localTracker = null;
          return;
        }
        const dC = closedCandles[dIdx];
        const cC = closedCandles[lt.cIdx];
        const dPrice = isBearLocal ? dC.high : dC.low;
        lt.dIdx = dIdx;
        lt.dExtremePrice = dPrice;
        lt.waveCount = 4;
        lt.phase = 'SEEK_E';
        lt.handoffDone = true;
        lt.handoffIdx = i;
        lt.bestExtremeIdx = i;
        lt.rtTracker = {
          direction: lt.direction,
          anchorExtremeIdx: i,
          motherIdx: null,
        };

        const dPt: StructurePointMark = {
          id: `${idPrefix}:local:D:${lt.direction}:${dC.openTime}:${getCloseBoundaryTime(curr)}`,
          scope: 'local',
          sourceTf: timeframe,
          direction: lt.direction,
          sequenceId: lt.parentSequenceId,
          pointKey: 'D',
          label: 'D.2',
          rawPrice: dPrice,
          price: isBearLocal ? getEffectiveHigh(dC, settings) : getEffectiveLow(dC, settings),
          extremeTime: dC.openTime,
          extremeIdx: dIdx,
          confirmTime: getCloseBoundaryTime(curr),
          confirmCandleOpenTime: curr.openTime,
          confirmIdx: i,
          status: 'confirmed',
          rule: makeRule(
            'SBT-HANDOFF',
            'FU04 16:56–17:35 / Lecture 05',
            'D-close reference unresolved · short-clip evidence. Close through C promotes C → Local 1 (QML) and D → Local 2 (Breaker), with E? developing.',
            'draft',
            codebookRules,
          ),
          evidence: [
            toEvidence('Wave D (→ Local 2)', dC),
            toEvidence('Wave C (→ Local 1)', cC),
            ...lt.retracementEvidence,
            toEvidence('BOS Close Through C', curr),
          ],
        };
        points.push(dPt, { ...dPt, pointKey: '2', id: dPt.id + ':P2' });
        lt.emittedPoints.push(dPt);

        // Update C label tag cleanly on its handoff event without mutating confirmed history
        points.push({
          id: `${idPrefix}:local:C1:${lt.direction}:${cC.openTime}:${getCloseBoundaryTime(curr)}`,
          scope: 'local',
          sourceTf: timeframe,
          direction: lt.direction,
          sequenceId: lt.parentSequenceId,
          pointKey: '1',
          label: 'C.1',
          rawPrice: lt.cExtremePrice,
          price: isBearLocal ? getEffectiveLow(cC, settings) : getEffectiveHigh(cC, settings),
          extremeTime: cC.openTime,
          extremeIdx: lt.cIdx,
          confirmTime: getCloseBoundaryTime(curr),
          confirmCandleOpenTime: curr.openTime,
          confirmIdx: i,
          status: 'confirmed',
          rule: makeRule(
            'SBT-HANDOFF',
            'Lecture 05 / SBT Part 04 & 10',
            'Body close through C locks C as Local P1 (QML source).',
            'draft',
            codebookRules,
          ),
          evidence: [toEvidence('C→1 Candle', cC), toEvidence(isBearLocal ? 'Close < C' : 'Close > C', curr)],
        });

        // Reveal Local QML (C candle) & Local Breaker (D candle)
        addBoxPairOnBos(
          'local',
          lt.direction,
          lt.cIdx,
          'C→1',
          dIdx,
          'D→2',
          i,
          curr,
          makeRule(
            'SBT-HANDOFF-BOX',
            'SBT Part 10',
            'A–E Handoff reveals Local QML (C candle) and Local Breaker (D candle).',
            'draft',
            codebookRules,
          ),
        );

        events.push({
          id: `${idPrefix}:local:HANDOFF:${lt.direction}:${cC.openTime}:${curr.openTime}`,
          kind: 'HANDOFF',
          scope: 'local',
          sourceTf: timeframe,
          direction: lt.direction,
          label: 'Local BOS (C.1, D.2)',
          referenceTime: cC.openTime,
          markedReferencePrice: isBearLocal ? getEffectiveLow(cC, settings) : getEffectiveHigh(cC, settings),
          confirmationTime: getCloseBoundaryTime(curr),
          price: lt.cExtremePrice,
          time: curr.openTime,
          candleIdx: i,
          rule: makeRule(
            'SBT-HANDOFF',
            'Lecture 05 / SBT Part 04 & 10',
            'Close past C transitions Local A–E into Local 1-2-3 (C→1 QML, D→2 Breaker, E? developing).',
            'draft',
            codebookRules,
          ),
          evidence: [toEvidence('C', cC), toEvidence('D', dC), toEvidence('Handoff BOS', curr)],
        });

        localWaves.push({
          status: 'handed-off',
          direction: lt.direction,
          parentSequenceId: lt.parentSequenceId,
          points: [...lt.emittedPoints],
          handoffLevelC: lt.cExtremePrice,
          handoffLevelD: dPrice,
          handoffConfirmTime: getCloseBoundaryTime(curr),
          note: 'C → Local P1 (QML), D → Local P2 (Breaker), E? developing.',
        });
      }
      return;
    }

    if (lt.phase === 'SEEK_E' && lt.dIdx !== null) {
      const trig = internalRetracement();
      if (trig) {
        const eIdx = findExtremeIndex(
          closedCandles,
          lt.handoffIdx!,
          trig.confirmedIdx,
          isBearLocal ? 'low' : 'high',
          settings,
        );
        const eC = closedCandles[eIdx];
        const ePrice = isBearLocal ? getEffectiveLow(eC, settings) : getEffectiveHigh(eC, settings);
        const ePt: StructurePointMark = {
          id: `${idPrefix}:local:E:${lt.direction}:${eC.openTime}:${getCloseBoundaryTime(curr)}`,
          scope: 'local',
          sourceTf: timeframe,
          direction: lt.direction,
          sequenceId: lt.parentSequenceId,
          pointKey: 'E',
          label: 'E Done',
          rawPrice: isBearLocal ? eC.low : eC.high,
          price: ePrice,
          extremeTime: eC.openTime,
          extremeIdx: eIdx,
          confirmTime: getCloseBoundaryTime(curr),
          confirmCandleOpenTime: curr.openTime,
          confirmIdx: i,
          status: 'confirmed',
          rule: makeRule('L05-AE', 'Lecture 05 / SBT Part 09', `Wave E confirmed via ${trig.ruleLabel}.`, 'draft', codebookRules),
          evidence: [toEvidence('Wave E Extreme', eC), ...trig.evidence],
        };
        points.push(ePt);
        lt.emittedPoints.push(ePt);
        // Reset tracker to follow next local rotation if parent hasn't rolled/shifted yet
        localTracker = null;
      }
    }
  };

  for (let i = 0; i < closedCandles.length; i += 1) {
    const curr = closedCandles[i];
    // Keep disputed rows indexed for source audits, but never let their close
    // confirm a structure, change an area's status or bridge a decision streak.
    if (!isCompleteStudyEvidenceBar(curr)) {
      mssFirstCloseIdx = null;
      chochFirstCloseIdx = null;
      for (const tracker of [bootBullRt, bootBearRt, activeRt, localTracker?.rtTracker, localTracker?.dRetracement]) {
        if (!tracker) continue;
        tracker.motherIdx = null;
        tracker.motherStatus = 'active';
      }
      continue;
    }

    // Update all active boxes first for invalidation & touch status
    updateAllActiveBoxesForCandle(curr, i);

    if (phase === 'BOOTSTRAP') {
      if (postMssExpectedDir !== null && postMssOriginInvalidationPrice !== null) {
        const originBroken =
          postMssExpectedDir === 'bearish'
            ? cmpAbove(curr.close, postMssOriginInvalidationPrice, eq)
            : cmpBelow(curr.close, postMssOriginInvalidationPrice, eq);
        if (originBroken) {
          postMssExpectedDir = null;
          postMssOriginInvalidationPrice = null;
        }
      }

      const bullTrig =
        bootBullArmed && postMssExpectedDir !== 'bearish'
          ? stepRetracementTracker(
              closedCandles,
              i,
              bootBullRt,
              timeframe,
              settings,
              motherCandles,
              codebookRules,
              idPrefix,
            )
          : null;
      const bearTrig =
        bootBearArmed && postMssExpectedDir !== 'bullish'
          ? stepRetracementTracker(
              closedCandles,
              i,
              bootBearRt,
              timeframe,
              settings,
              motherCandles,
              codebookRules,
              idPrefix,
            )
          : null;

      if (bullTrig && (!bearTrig || bootBullPeakIdx <= bootBearTroughIdx)) {
        const idx1 = findExtremeIndex(closedCandles, bootSearchFromIdx, bullTrig.confirmedIdx, 'high', settings);
        const c1 = closedCandles[idx1];
        direction = 'bullish';
        p1Idx = idx1;
        p1Price = getEffectiveHigh(c1, settings);
        phase = 'SEEK_P2';
        postMssExpectedDir = null;
        postMssOriginInvalidationPrice = null;
        seekingBestExtremeIdx = i;
        points.push({
          id: `${idPrefix}:parent:1:bullish:${c1.openTime}:${getCloseBoundaryTime(curr)}`,
          scope: 'parent',
          sourceTf: timeframe,
          direction: 'bullish',
          sequenceId,
          pointKey: '1',
          label: '1',
          price: p1Price,
          extremeTime: c1.openTime,
          extremeIdx: idx1,
          confirmTime: getCloseBoundaryTime(curr),
          confirmCandleOpenTime: curr.openTime,
          confirmIdx: i,
          status: 'confirmed',
          rule: makeRule(
            bullTrig.ruleId,
            'Lecture 03',
            `Parent P1 locked by ${bullTrig.ruleLabel}.`,
            'teacher-rule',
            codebookRules,
            bullTrig.motherBox ? bullTrig.motherBox.rule.grade : undefined,
          ),
          evidence: [toEvidence('Parent P1 Extreme', c1), ...bullTrig.evidence],
        });
        // Keep alt bearish tracker alive in case market drops straight down without breaking bullish P1
        bootBearTroughIdx = i;
        bootBearRt = { direction: 'bearish', anchorExtremeIdx: i, motherIdx: null, motherStatus: 'active' };
        altP1Idx = null;
        altP1Price = null;
        continue;
      }

      if (bearTrig) {
        const idx1 = findExtremeIndex(closedCandles, bootSearchFromIdx, bearTrig.confirmedIdx, 'low', settings);
        const c1 = closedCandles[idx1];
        direction = 'bearish';
        p1Idx = idx1;
        p1Price = getEffectiveLow(c1, settings);
        phase = 'SEEK_P2';
        postMssExpectedDir = null;
        postMssOriginInvalidationPrice = null;
        seekingBestExtremeIdx = i;
        points.push({
          id: `${idPrefix}:parent:1:bearish:${c1.openTime}:${getCloseBoundaryTime(curr)}`,
          scope: 'parent',
          sourceTf: timeframe,
          direction: 'bearish',
          sequenceId,
          pointKey: '1',
          label: '1',
          price: p1Price,
          extremeTime: c1.openTime,
          extremeIdx: idx1,
          confirmTime: getCloseBoundaryTime(curr),
          confirmCandleOpenTime: curr.openTime,
          confirmIdx: i,
          status: 'confirmed',
          rule: makeRule(
            bearTrig.ruleId,
            'Lecture 03',
            `Parent P1 locked by ${bearTrig.ruleLabel}.`,
            'teacher-rule',
            codebookRules,
            bearTrig.motherBox ? bearTrig.motherBox.rule.grade : undefined,
          ),
          evidence: [toEvidence('Parent P1 Extreme', c1), ...bearTrig.evidence],
        });
        bootBullPeakIdx = i;
        bootBullRt = { direction: 'bullish', anchorExtremeIdx: i, motherIdx: null, motherStatus: 'active' };
        altP1Idx = null;
        altP1Price = null;
        continue;
      }

      if (postMssExpectedDir !== 'bearish' && isBullish(curr) && (!bootBullArmed || curr.high >= closedCandles[bootBullPeakIdx].high)) {
        bootBullArmed = true;
        bootBullPeakIdx = i;
        bootBullRt.anchorExtremeIdx = i;
        bootBullRt.motherIdx = null;
        bootBullRt.motherStatus = 'active';
      }
      if (postMssExpectedDir !== 'bullish' && isBearish(curr) && (!bootBearArmed || curr.low <= closedCandles[bootBearTroughIdx].low)) {
        bootBearArmed = true;
        bootBearTroughIdx = i;
        bootBearRt.anchorExtremeIdx = i;
        bootBearRt.motherIdx = null;
        bootBearRt.motherStatus = 'active';
      }
      continue;
    }

    if (phase === 'SEEK_P2' && p1Idx !== null && p1Price !== null) {
      if (direction === 'bullish') {
        if (getEffectiveLow(curr, settings) <= getEffectiveLow(closedCandles[seekingBestExtremeIdx], settings)) {
          seekingBestExtremeIdx = i;
        }
        // Check alternate bearish P1 if downtrend develops before P1 breaks
        if (altP1Idx === null) {
          const altTrig = stepRetracementTracker(closedCandles, i, bootBearRt, timeframe, settings, motherCandles, codebookRules, idPrefix);
          if (altTrig) {
            const aIdx = findExtremeIndex(closedCandles, Math.min(i, p1Idx + 1), altTrig.confirmedIdx, 'low', settings);
            altP1Rt = altTrig;
            altP1Idx = aIdx;
            altP1Price = getEffectiveLow(closedCandles[aIdx], settings);
          } else if (isBearish(curr) && curr.low <= closedCandles[bootBearTroughIdx].low) {
            bootBearTroughIdx = i;
            bootBearRt.anchorExtremeIdx = i;
            bootBearRt.motherIdx = null;
            bootBearRt.motherStatus = 'active';
          }
        } else if (altP1Price !== null && cmpBelow(curr.close, closedCandles[altP1Idx].low, eq)) {
          // Market confirmed a bearish 1-2-3 instead of breaking bullish P1!
          const newP2Idx = findExtremeIndex(closedCandles, Math.min(i, altP1Idx + 1), i, 'high', settings);
          const cP1 = closedCandles[altP1Idx];
          const pivotRt = altP1Rt;
          const pivotConfirmIdx = pivotRt?.confirmedIdx ?? i;
          const pivotConfirm = closedCandles[pivotConfirmIdx];
          const cP2 = closedCandles[newP2Idx];
          direction = 'bearish';
          sequenceId += 1;
          p1Idx = altP1Idx;
          p1Price = getEffectiveLow(cP1, settings);
          p2Idx = newP2Idx;
          p2Price = getEffectiveHigh(cP2, settings);
          p2ConfirmIdx = i;
          phase = 'SEEK_P3';
          seekingBestExtremeIdx = i;
          activeRt = { direction: 'bearish', anchorExtremeIdx: i, motherIdx: null, motherStatus: 'active' };
          mssFirstCloseIdx = null;
          chochFirstCloseIdx = null;
          chochEmittedForSeq = false;
          altP1Idx = null;
          altP1Price = null;

          points.push({
            id: `${idPrefix}:parent:1:bearish:${cP1.openTime}:${getCloseBoundaryTime(pivotConfirm)}`,
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bearish',
            sequenceId,
            pointKey: '1',
            label: '1',
            price: p1Price,
            extremeTime: cP1.openTime,
            extremeIdx: p1Idx,
            pivotConfirmTime: getCloseBoundaryTime(pivotConfirm),
            confirmTime: getCloseBoundaryTime(curr),
            confirmCandleOpenTime: curr.openTime,
            confirmIdx: i,
            status: 'confirmed',
            rule: makeRule(pivotRt?.ruleId ?? 'L03-R04', 'Lecture 03', pivotRt?.ruleLabel ?? 'Bearish formation break', 'teacher-rule', codebookRules),
            evidence: [toEvidence('Bearish P1', cP1), ...(pivotRt?.evidence ?? []), toEvidence('BOS < P1 (formation)', curr)],
          });
          points.push({
            id: `${idPrefix}:parent:2:bearish:${cP2.openTime}:${getCloseBoundaryTime(curr)}`,
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bearish',
            sequenceId,
            pointKey: '2',
            label: '2',
            price: p2Price,
            extremeTime: cP2.openTime,
            extremeIdx: p2Idx,
            confirmTime: getCloseBoundaryTime(curr),
            confirmCandleOpenTime: curr.openTime,
            confirmIdx: i,
            status: 'confirmed',
            rule: makeRule('L03-R04', 'Lecture 03 (17:07)', 'Highest intervening wick locked as Bearish P2 on close < P1.', 'teacher-rule', codebookRules),
            evidence: [toEvidence('Bearish P2', cP2), toEvidence('BOS < P1', curr)],
          });
          events.push({
            id: `${idPrefix}:parent:BOS:bearish:${cP1.openTime}:${getCloseBoundaryTime(curr)}`,
            kind: 'BOS',
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bearish',
            label: 'BOS < P1',
            price: cP1.low,
            markedReferencePrice: p1Price,
            referenceTime: cP1.openTime,
            time: getCloseBoundaryTime(curr),
            candleIdx: i,
            rule: makeRule('L03-R04', 'Lecture 03 (17:07)', 'Body close below P1 locks P2 and starts impulse leg.', 'teacher-rule', codebookRules),
            evidence: [toEvidence('P1', cP1), toEvidence('BOS Close', curr)],
          });
          addBoxPairOnBos('parent', 'bearish', p1Idx, 'P1', p2Idx, 'P2', i, curr, makeRule('L03-R04', 'Lecture 03 / SBT Part 10', 'BOS < P1 reveals QML (P1) & Breaker (P2) boxes.', 'teacher-rule', codebookRules));
          continue;
        }

        // Check Bullish BOS / 1-2 Formation: body close strictly > P1
        if (cmpAbove(curr.close, closedCandles[p1Idx].high, eq)) {
          const foundP2Idx = findExtremeIndex(closedCandles, Math.min(i, p1Idx + 1), i, 'low', settings);
          const cP1 = closedCandles[p1Idx];
          const cP2 = closedCandles[foundP2Idx];
          p2Idx = foundP2Idx;
          p2Price = getEffectiveLow(cP2, settings);
          p2ConfirmIdx = i;
          phase = 'SEEK_P3';
          seekingBestExtremeIdx = i;
          activeRt = { direction: 'bullish', anchorExtremeIdx: i, motherIdx: null, motherStatus: 'active' };
          mssFirstCloseIdx = null;
          chochFirstCloseIdx = null;
          chochEmittedForSeq = false;
          altP1Idx = null;
          altP1Price = null;

          points.push({
            id: `${idPrefix}:parent:2:bullish:${cP2.openTime}:${getCloseBoundaryTime(curr)}`,
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bullish',
            sequenceId,
            pointKey: '2',
            label: '2',
            price: p2Price,
            extremeTime: cP2.openTime,
            extremeIdx: foundP2Idx,
            confirmTime: getCloseBoundaryTime(curr),
            confirmCandleOpenTime: curr.openTime,
            confirmIdx: i,
            status: 'confirmed',
            rule: makeRule('L03-R04', 'Lecture 03 (17:07)', 'Lowest wick after P1 through formation candle confirmed as P2 when body closed > P1.', 'teacher-rule', codebookRules),
            evidence: [toEvidence('P1 High', cP1), toEvidence('P2 Low Extreme', cP2), toEvidence('1-2 Formation Close > P1', curr)],
          });
          events.push({
            id: `${idPrefix}:parent:BOS:bullish:${cP1.openTime}:${getCloseBoundaryTime(curr)}`,
            kind: 'BOS',
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bullish',
            label: 'BOS > P1',
            price: cP1.high,
            markedReferencePrice: p1Price,
            referenceTime: cP1.openTime,
            time: getCloseBoundaryTime(curr),
            candleIdx: i,
            rule: makeRule('L03-R04', 'Lecture 03 (17:07)', 'Body close above P1 confirms P2 and unlocks QML/Breaker boxes.', 'teacher-rule', codebookRules),
            evidence: [toEvidence('P1', cP1), toEvidence('BOS Close', curr)],
          });
          addBoxPairOnBos('parent', 'bullish', p1Idx, 'P1', foundP2Idx, 'P2', i, curr, makeRule('L03-R04', 'Lecture 03 / SBT Part 10', 'BOS > P1 reveals P1 QML and P2 Breaker boxes.', 'teacher-rule', codebookRules));
        }
      } else {
        // Bearish SEEK_P2
        if (getEffectiveHigh(curr, settings) >= getEffectiveHigh(closedCandles[seekingBestExtremeIdx], settings)) {
          seekingBestExtremeIdx = i;
        }
        if (altP1Idx === null) {
          const altTrig = stepRetracementTracker(closedCandles, i, bootBullRt, timeframe, settings, motherCandles, codebookRules, idPrefix);
          if (altTrig) {
            const aIdx = findExtremeIndex(closedCandles, Math.min(i, p1Idx + 1), altTrig.confirmedIdx, 'high', settings);
            altP1Rt = altTrig;
            altP1Idx = aIdx;
            altP1Price = getEffectiveHigh(closedCandles[aIdx], settings);
          } else if (isBullish(curr) && curr.high >= closedCandles[bootBullPeakIdx].high) {
            bootBullPeakIdx = i;
            bootBullRt.anchorExtremeIdx = i;
            bootBullRt.motherIdx = null;
            bootBullRt.motherStatus = 'active';
          }
        } else if (altP1Price !== null && cmpAbove(curr.close, closedCandles[altP1Idx].high, eq)) {
          const newP2Idx = findExtremeIndex(closedCandles, Math.min(i, altP1Idx + 1), i, 'low', settings);
          const cP1 = closedCandles[altP1Idx];
          const pivotRt = altP1Rt;
          const pivotConfirmIdx = pivotRt?.confirmedIdx ?? i;
          const pivotConfirm = closedCandles[pivotConfirmIdx];
          const cP2 = closedCandles[newP2Idx];
          direction = 'bullish';
          sequenceId += 1;
          p1Idx = altP1Idx;
          p1Price = getEffectiveHigh(cP1, settings);
          p2Idx = newP2Idx;
          p2Price = getEffectiveLow(cP2, settings);
          p2ConfirmIdx = i;
          phase = 'SEEK_P3';
          seekingBestExtremeIdx = i;
          activeRt = { direction: 'bullish', anchorExtremeIdx: i, motherIdx: null, motherStatus: 'active' };
          mssFirstCloseIdx = null;
          chochFirstCloseIdx = null;
          chochEmittedForSeq = false;
          altP1Idx = null;
          altP1Price = null;

          points.push({
            id: `${idPrefix}:parent:1:bullish:${cP1.openTime}:${getCloseBoundaryTime(pivotConfirm)}`,
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bullish',
            sequenceId,
            pointKey: '1',
            label: '1',
            price: p1Price,
            extremeTime: cP1.openTime,
            extremeIdx: p1Idx,
            pivotConfirmTime: getCloseBoundaryTime(pivotConfirm),
            confirmTime: getCloseBoundaryTime(curr),
            confirmCandleOpenTime: curr.openTime,
            confirmIdx: i,
            status: 'confirmed',
            rule: makeRule(pivotRt?.ruleId ?? 'L03-R04', 'Lecture 03', pivotRt?.ruleLabel ?? 'Bullish formation break', 'teacher-rule', codebookRules),
            evidence: [toEvidence('Bullish P1', cP1), ...(pivotRt?.evidence ?? []), toEvidence('BOS > P1 (formation)', curr)],
          });
          points.push({
            id: `${idPrefix}:parent:2:bullish:${cP2.openTime}:${getCloseBoundaryTime(curr)}`,
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bullish',
            sequenceId,
            pointKey: '2',
            label: '2',
            price: p2Price,
            extremeTime: cP2.openTime,
            extremeIdx: p2Idx,
            confirmTime: getCloseBoundaryTime(curr),
            confirmCandleOpenTime: curr.openTime,
            confirmIdx: i,
            status: 'confirmed',
            rule: makeRule('L03-R04', 'Lecture 03 (17:07)', 'Lowest intervening wick locked as Bullish P2 on close > P1.', 'teacher-rule', codebookRules),
            evidence: [toEvidence('Bullish P2', cP2), toEvidence('BOS > P1', curr)],
          });
          events.push({
            id: `${idPrefix}:parent:BOS:bullish:${cP1.openTime}:${getCloseBoundaryTime(curr)}`,
            kind: 'BOS',
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bullish',
            label: 'BOS > P1',
            price: cP1.high,
            markedReferencePrice: p1Price,
            referenceTime: cP1.openTime,
            time: getCloseBoundaryTime(curr),
            candleIdx: i,
            rule: makeRule('L03-R04', 'Lecture 03 (17:07)', 'Body close above P1 locks P2 and starts impulse leg.', 'teacher-rule', codebookRules),
            evidence: [toEvidence('P1', cP1), toEvidence('BOS Close', curr)],
          });
          addBoxPairOnBos('parent', 'bullish', p1Idx, 'P1', p2Idx, 'P2', i, curr, makeRule('L03-R04', 'Lecture 03 / SBT Part 10', 'BOS > P1 reveals QML (P1) & Breaker (P2) boxes.', 'teacher-rule', codebookRules));
          continue;
        }

        // Check Bearish BOS / 1-2 Formation: body close strictly < P1
        if (cmpBelow(curr.close, closedCandles[p1Idx].low, eq)) {
          const foundP2Idx = findExtremeIndex(closedCandles, Math.min(i, p1Idx + 1), i, 'high', settings);
          const cP1 = closedCandles[p1Idx];
          const cP2 = closedCandles[foundP2Idx];
          p2Idx = foundP2Idx;
          p2Price = getEffectiveHigh(cP2, settings);
          p2ConfirmIdx = i;
          phase = 'SEEK_P3';
          seekingBestExtremeIdx = i;
          activeRt = { direction: 'bearish', anchorExtremeIdx: i, motherIdx: null, motherStatus: 'active' };
          mssFirstCloseIdx = null;
          chochFirstCloseIdx = null;
          chochEmittedForSeq = false;
          altP1Idx = null;
          altP1Price = null;

          points.push({
            id: `${idPrefix}:parent:2:bearish:${cP2.openTime}:${getCloseBoundaryTime(curr)}`,
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bearish',
            sequenceId,
            pointKey: '2',
            label: '2',
            price: p2Price,
            extremeTime: cP2.openTime,
            extremeIdx: foundP2Idx,
            confirmTime: getCloseBoundaryTime(curr),
            confirmCandleOpenTime: curr.openTime,
            confirmIdx: i,
            status: 'confirmed',
            rule: makeRule('L03-R04', 'Lecture 03 (17:07)', 'Highest wick after P1 through formation candle confirmed as P2 when body closed < P1.', 'teacher-rule', codebookRules),
            evidence: [toEvidence('P1 Low', cP1), toEvidence('P2 High Extreme', cP2), toEvidence('1-2 Formation Close < P1', curr)],
          });
          events.push({
            id: `${idPrefix}:parent:BOS:bearish:${cP1.openTime}:${getCloseBoundaryTime(curr)}`,
            kind: 'BOS',
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bearish',
            label: 'BOS < P1',
            price: cP1.low,
            markedReferencePrice: p1Price,
            referenceTime: cP1.openTime,
            time: getCloseBoundaryTime(curr),
            candleIdx: i,
            rule: makeRule('L03-R04', 'Lecture 03 (17:07)', 'Body close below P1 confirms P2 and unlocks QML/Breaker boxes.', 'teacher-rule', codebookRules),
            evidence: [toEvidence('P1', cP1), toEvidence('BOS Close', curr)],
          });
          addBoxPairOnBos('parent', 'bearish', p1Idx, 'P1', foundP2Idx, 'P2', i, curr, makeRule('L03-R04', 'Lecture 03 / SBT Part 10', 'BOS < P1 reveals P1 QML and P2 Breaker boxes.', 'teacher-rule', codebookRules));
        }
      }
      continue;
    }

    // Independent CHoCH detector (Decision #12 / §5.6) — never relabels MSS or alters parent phase
    const checkChochOnProtectedP2 = () => {
      const mode = settings.chochDetector ?? 'unselected';
      if (mode === 'unselected' || chochEmittedForSeq || p2Price === null || p2Idx === null) return;
      if (chochFirstCloseIdx !== null && !areContiguousStudyEvidenceBars(closedCandles[chochFirstCloseIdx], curr)) {
        chochFirstCloseIdx = null;
      }
      const isBull = direction === 'bullish';
      const nextDir: StructureDirection = isBull ? 'bearish' : 'bullish';
      const rawP2 = isBull ? closedCandles[p2Idx].low : closedCandles[p2Idx].high;
      const closedBeyond = isBull
        ? cmpBelow(curr.close, rawP2, eq)
        : cmpAbove(curr.close, rawP2, eq);

      if (mode === 'assume-one-close') {
        if (!closedBeyond) return;
        chochEmittedForSeq = true;
        events.push({
          id: `${idPrefix}:parent:CHoCH:${nextDir}:${closedCandles[p2Idx].openTime}:${curr.openTime}`,
          kind: 'CHoCH',
          scope: 'parent',
          sourceTf: timeframe,
          direction: nextDir,
          label: nextDir === 'bearish' ? 'CHoCH-' : 'CHoCH+',
          price: rawP2,
          markedReferencePrice: p2Price,
          referenceTime: closedCandles[p2Idx].openTime,
          time: curr.openTime,
          confirmationTime: getCloseBoundaryTime(curr),
          candleIdx: i,
          sourceSequenceId: sequenceId,
          firstCloseTime: curr.openTime,
          assumption: 'assumption: assume-one-close',
          rule: makeRule(
            'L10-CHOCH',
            'Lecture 10 (00:43–02:24) [Study setting]',
            'CHoCH (assumption: assume-one-close) triggered on first closed body beyond protected P2.',
            'study-setting',
            codebookRules,
          ),
          evidence: [
            toEvidence('Protected P2', closedCandles[p2Idx]),
            toEvidence('1st Close Beyond P2 (CHoCH)', curr),
          ],
        });
        return;
      }

      // mode === 'assume-two-close'
      if (chochFirstCloseIdx === null) {
        if (closedBeyond) chochFirstCloseIdx = i;
        return;
      }
      if (closedBeyond) {
        const firstCloseCandle = closedCandles[chochFirstCloseIdx];
        chochEmittedForSeq = true;
        chochFirstCloseIdx = null;
        events.push({
          id: `${idPrefix}:parent:CHoCH:${nextDir}:${closedCandles[p2Idx].openTime}:${curr.openTime}`,
          kind: 'CHoCH',
          scope: 'parent',
          sourceTf: timeframe,
          direction: nextDir,
          label: nextDir === 'bearish' ? 'CHoCH-' : 'CHoCH+',
          price: rawP2,
          markedReferencePrice: p2Price,
          referenceTime: closedCandles[p2Idx].openTime,
          time: curr.openTime,
          confirmationTime: getCloseBoundaryTime(curr),
          candleIdx: i,
          sourceSequenceId: sequenceId,
          firstCloseTime: firstCloseCandle.openTime,
          secondCloseTime: curr.openTime,
          assumption: 'assumption: assume-two-close',
          rule: makeRule(
            'L10-CHOCH',
            'Lecture 10 (00:43–02:24) [Study setting]',
            'CHoCH (assumption: assume-two-close) triggered on 2nd consecutive closed body beyond protected P2.',
            'study-setting',
            codebookRules,
          ),
          evidence: [
            toEvidence('Protected P2', closedCandles[p2Idx]),
            toEvidence('1st Close Beyond P2', firstCloseCandle),
            toEvidence('2nd Close Beyond P2 (CHoCH)', curr),
          ],
        });
      } else {
        chochFirstCloseIdx = null;
      }
    };

    // Step MSS check helper (shared by SEEK_P3 and CONFIRMED_123!)
    const checkMssOnProtectedP2 = (): boolean => {
      checkChochOnProtectedP2();
      if (p2Price === null || p2Idx === null) return false;
      if (mssFirstCloseIdx !== null && !areContiguousStudyEvidenceBars(closedCandles[mssFirstCloseIdx], curr)) {
        mssFirstCloseIdx = null;
      }
      const isBull = direction === 'bullish';
      const rawP2 = isBull ? closedCandles[p2Idx].low : closedCandles[p2Idx].high;
      const closedBeyond = isBull
        ? cmpBelow(curr.close, rawP2, eq)
        : cmpAbove(curr.close, rawP2, eq);
      const wickBeyond = isBull ? curr.low < rawP2 : curr.high > rawP2;

      if (mssFirstCloseIdx === null) {
        if (closedBeyond) {
          mssFirstCloseIdx = i;
        } else if (wickBeyond) {
          events.push({
            id: `${idPrefix}:parent:SWEEP:${direction}:${closedCandles[p2Idx].openTime}:${curr.openTime}`,
            kind: 'SWEEP',
            scope: 'parent',
            sourceTf: timeframe,
            direction,
            label: isBull ? 'Sweep < P2' : 'Sweep > P2',
            price: rawP2,
            markedReferencePrice: p2Price,
            referenceTime: closedCandles[p2Idx].openTime,
            time: curr.openTime,
            confirmationTime: getCloseBoundaryTime(curr),
            candleIdx: i,
            rule: makeRule('L04-SWEEP', 'Lecture 04 / L13', 'Wick traded past protected P2 and closed back inside — sweep only, not MSS.', 'teacher-rule', codebookRules),
            evidence: [toEvidence('Protected P2', closedCandles[p2Idx]), toEvidence('Sweep Candle', curr)],
          });
        }
        return false;
      }

      // Previous candle (i - 1) closed beyond P2! Check 2nd consecutive close:
      if (closedBeyond) {
        const firstCloseCandle = closedCandles[mssFirstCloseIdx];
        const nextDir: StructureDirection = isBull ? 'bearish' : 'bullish';
        const prevSeqId = sequenceId;
        const mssId = `${idPrefix}:parent:MSS:${nextDir}:${closedCandles[p2Idx].openTime}:${curr.openTime}`;
        const mssEvent: StructureEventMark = {
          id: mssId,
          kind: 'MSS',
          sequenceId: prevSeqId + 1,
          sourceSequenceId: prevSeqId,
          fibOriginIdx: p3Idx ?? (p2ConfirmIdx != null
            ? findExtremeIndex(closedCandles, Math.min(p2ConfirmIdx, mssFirstCloseIdx), mssFirstCloseIdx, isBull ? 'high' : 'low', settings)
            : undefined),
          fibOriginDeveloping: p3Idx == null,
          scope: 'parent',
          sourceTf: timeframe,
          direction: nextDir,
          label: nextDir === 'bearish' ? 'MSS-' : 'MSS+',
          price: rawP2,
          markedReferencePrice: p2Price,
          referenceTime: closedCandles[p2Idx].openTime,
          time: curr.openTime,
          confirmationTime: getCloseBoundaryTime(curr),
          candleIdx: i,
          firstCloseTime: firstCloseCandle.openTime,
          secondCloseTime: curr.openTime,
          rule: makeRule(
            'L04-MSS',
            'Lecture 04 / L10 (02:28)',
            'Market Structure Shift confirmed on 2nd consecutive candle body close beyond protected P2.',
            'teacher-rule',
            codebookRules,
          ),
          evidence: [
            toEvidence('Protected P2', closedCandles[p2Idx]),
            toEvidence('1st Close Beyond P2', firstCloseCandle),
            toEvidence('2nd Close (MSS Confirmed)', curr),
          ],
        };
        events.push(mssEvent);

        revealCourseReturns(mssEvent);

        // Anchor the opposing MSS leg cleanly without repainting prior history or scanning past old cycles:
        const mssAnchorIdx = mssFirstCloseIdx ?? i;
        const mssOriginIdx = findExtremeIndex(
          closedCandles,
          mssAnchorIdx,
          i,
          nextDir === 'bullish' ? 'high' : 'low',
          settings,
        );
        direction = nextDir;
        sequenceId += 1;
        rollCount = 0;
        p1Idx = null;
        p1Price = null;
        p2Idx = null;
        p2Price = null;
        p2ConfirmIdx = null;
        p3Idx = null;
        p3Price = null;
        p3ConfirmIdx = null;
        mssFirstCloseIdx = null;
        chochFirstCloseIdx = null;
        chochEmittedForSeq = false;
        localTracker = null;
        phase = 'BOOTSTRAP';
        bootSearchFromIdx = mssAnchorIdx;
        postMssExpectedDir = nextDir;
        const originIdxForMss = mssEvent.fibOriginIdx ?? mssOriginIdx;
        postMssOriginInvalidationPrice = nextDir === 'bearish'
          ? closedCandles[originIdxForMss]?.high ?? null
          : closedCandles[originIdxForMss]?.low ?? null;
        bootBullArmed = nextDir === 'bullish';
        bootBearArmed = nextDir === 'bearish';
        bootBullPeakIdx = mssOriginIdx;
        bootBearTroughIdx = mssOriginIdx;
        bootBullRt = { direction: 'bullish', anchorExtremeIdx: mssOriginIdx, motherIdx: null };
        bootBearRt = { direction: 'bearish', anchorExtremeIdx: mssOriginIdx, motherIdx: null };
        return true;
      }

      // Closed strictly back inside on the 2nd candle -> Failed MSS!
      // Exact equality (curr.close === rawP2 when equalBoundaryCounts=false) is neutral: neither MSS nor Failed MSS.
      const closedBackInside = isBull ? curr.close > rawP2 : curr.close < rawP2;
      if (!eq && curr.close === rawP2) {
        mssFirstCloseIdx = null;
        return false;
      }
      if (closedBackInside || eq) {
        events.push({
          id: `${idPrefix}:parent:FMSS:${direction}:${closedCandles[p2Idx].openTime}:${curr.openTime}`,
          kind: 'FAILED_MSS',
          scope: 'parent',
          sourceTf: timeframe,
          direction,
          label: 'Failed MSS',
          price: rawP2,
          markedReferencePrice: p2Price,
          referenceTime: closedCandles[p2Idx].openTime,
          time: curr.openTime,
          confirmationTime: getCloseBoundaryTime(curr),
          candleIdx: i,
          firstCloseTime: closedCandles[mssFirstCloseIdx].openTime,
          secondCloseTime: curr.openTime,
          rule: makeRule(
            'L04-FAILED-MSS',
            'Lecture 04 / L10',
            'Single close beyond protected P2 followed by a close back inside — Failed MSS (no 2nd close).',
            'teacher-rule',
            codebookRules,
          ),
          evidence: [
            toEvidence('Protected P2', closedCandles[p2Idx]),
            toEvidence('1st Close Beyond P2', closedCandles[mssFirstCloseIdx]),
            toEvidence('Back Inside Close', curr),
          ],
        });
      }
      mssFirstCloseIdx = null;
      return false;
    };

    if (phase === 'SEEK_P3' && p2ConfirmIdx !== null && p2Idx !== null && p2Price !== null) {
      if (checkMssOnProtectedP2()) continue;

      if (direction === 'bullish') {
        const trig = stepRetracementTracker(
          closedCandles,
          i,
          activeRt,
          timeframe,
          settings,
          motherCandles,
          codebookRules,
          idPrefix,
        );
        if (trig) {
          const foundP3Idx = findExtremeIndex(
            closedCandles,
            p2ConfirmIdx,
            trig.confirmedIdx,
            'high',
            settings,
          );
          const cP3 = closedCandles[foundP3Idx];
          p3Idx = foundP3Idx;
          p3Price = getEffectiveHigh(cP3, settings);
          p3ConfirmIdx = i;
          phase = 'CONFIRMED_123';
          pullbackExtremeIdx = i;
          const isDT = Boolean(settings.doubleTopTwoWickDetector) && p1Price !== null && isNearDoubleExtreme(p3Price, p1Price);

          points.push({
            id: `${idPrefix}:parent:3:bullish:${cP3.openTime}:${getCloseBoundaryTime(curr)}`,
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bullish',
            sequenceId,
            pointKey: '3',
            label: isDT ? '3 (DT)' : '3',
            price: p3Price,
            extremeTime: cP3.openTime,
            extremeIdx: foundP3Idx,
            confirmTime: getCloseBoundaryTime(curr),
            confirmCandleOpenTime: curr.openTime,
            confirmIdx: i,
            status: 'confirmed',
            isDoubleExtreme: isDT,
            doubleExtremeRefPrice: isDT ? p1Price ?? undefined : undefined,
            rule: makeRule(
              trig.ruleId,
              'Lecture 03 (10:25 / 15:25)',
              `Point 3 confirmed via ${trig.ruleLabel}${isDT ? ' (Two-wick Double Top detector [Study setting])' : ''}.`,
              'teacher-rule',
              codebookRules,
              trig.motherBox ? trig.motherBox.rule.grade : undefined,
            ),
            evidence: [toEvidence('Parent P3 Extreme', cP3), ...trig.evidence],
          });

          // Start Local A-E counter-wave tracking inside the newly started pullback!
          localTracker = createLocalTracker('bearish', sequenceId, foundP3Idx, closedCandles);
          stepLocalAeTracker(curr, i);
        } else if (isBullish(curr) && curr.high >= closedCandles[seekingBestExtremeIdx].high) {
          seekingBestExtremeIdx = i;
          activeRt.anchorExtremeIdx = i;
          activeRt.motherIdx = null;
          activeRt.motherStatus = 'active';
        }
      } else {
        // Bearish SEEK_P3
        const trig = stepRetracementTracker(
          closedCandles,
          i,
          activeRt,
          timeframe,
          settings,
          motherCandles,
          codebookRules,
          idPrefix,
        );
        if (trig) {
          const foundP3Idx = findExtremeIndex(
            closedCandles,
            p2ConfirmIdx,
            trig.confirmedIdx,
            'low',
            settings,
          );
          const cP3 = closedCandles[foundP3Idx];
          p3Idx = foundP3Idx;
          p3Price = getEffectiveLow(cP3, settings);
          p3ConfirmIdx = i;
          phase = 'CONFIRMED_123';
          pullbackExtremeIdx = i;
          const isDB = Boolean(settings.doubleTopTwoWickDetector) && p1Price !== null && isNearDoubleExtreme(p3Price, p1Price);

          points.push({
            id: `${idPrefix}:parent:3:bearish:${cP3.openTime}:${getCloseBoundaryTime(curr)}`,
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bearish',
            sequenceId,
            pointKey: '3',
            label: isDB ? '3 (DB)' : '3',
            price: p3Price,
            extremeTime: cP3.openTime,
            extremeIdx: foundP3Idx,
            confirmTime: getCloseBoundaryTime(curr),
            confirmCandleOpenTime: curr.openTime,
            confirmIdx: i,
            status: 'confirmed',
            isDoubleExtreme: isDB,
            doubleExtremeRefPrice: isDB ? p1Price ?? undefined : undefined,
            rule: makeRule(
              trig.ruleId,
              'Lecture 03 (10:25 / 15:25)',
              `Point 3 confirmed via ${trig.ruleLabel}${isDB ? ' (Two-wick Double Bottom detector [Study setting])' : ''}.`,
              'teacher-rule',
              codebookRules,
              trig.motherBox ? trig.motherBox.rule.grade : undefined,
            ),
            evidence: [toEvidence('Parent P3 Extreme', cP3), ...trig.evidence],
          });

          localTracker = createLocalTracker('bullish', sequenceId, foundP3Idx, closedCandles);
          stepLocalAeTracker(curr, i);
        } else if (isBearish(curr) && curr.low <= closedCandles[seekingBestExtremeIdx].low) {
          seekingBestExtremeIdx = i;
          activeRt.anchorExtremeIdx = i;
          activeRt.motherIdx = null;
          activeRt.motherStatus = 'active';
        }
      }
      continue;
    }

    if (
      phase === 'CONFIRMED_123' &&
      p3Idx !== null &&
      p3Price !== null &&
      p3ConfirmIdx !== null
    ) {
      if (checkMssOnProtectedP2()) continue;

      // Step Local A-E counter-waves inside pullback
      stepLocalAeTracker(curr, i);

      if (direction === 'bullish') {
        if (getEffectiveLow(curr, settings) <= getEffectiveLow(closedCandles[pullbackExtremeIdx], settings)) {
          pullbackExtremeIdx = i;
        }
        // Continuation BOS: body close > P3 after P3 pullback -> 3.1 roll on the old P3 wick!
        if (cmpAbove(curr.close, closedCandles[p3Idx].high, eq)) {
          const newP2Idx = findExtremeIndex(closedCandles, Math.min(i, p3Idx + 1), i, 'low', settings);
          const oldP3Candle = closedCandles[p3Idx];
          const newP2Candle = closedCandles[newP2Idx];
          const newP2EffPrice = getEffectiveLow(newP2Candle, settings);

          rollCount += 1;
          sequenceId += 1;
          const rollKey = `3.${rollCount}` as const;
          const rollDisplay = `3·${rollCount}`;

          // Roll point placed strictly on the OLD P3 wick without mutating the old P3 point!
          points.push({
            id: `${idPrefix}:parent:ROLL:bullish:${oldP3Candle.openTime}:${getCloseBoundaryTime(curr)}`,
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bullish',
            sequenceId,
            pointKey: rollKey,
            label: rollDisplay,
            price: oldP3Candle.high,
            extremeTime: oldP3Candle.openTime,
            extremeIdx: p3Idx,
            confirmTime: getCloseBoundaryTime(curr),
            confirmCandleOpenTime: curr.openTime,
            confirmIdx: i,
            status: 'confirmed',
            rule: makeRule(
              'L03-BOS-ROLL',
              'Lecture 03 (10:25) / SBT Part 08',
              `Continuation BOS close > P3 rolls new P1 (${rollDisplay}) onto the exact old P3 wick.`,
              'teacher-rule',
              codebookRules,
            ),
            evidence: [
              toEvidence(`Old P3 Wick (${rollDisplay} Anchor)`, oldP3Candle),
              toEvidence('Continuation BOS Close', curr),
            ],
          });

          points.push({
            id: `${idPrefix}:parent:2:bullish:${newP2Candle.openTime}:${getCloseBoundaryTime(curr)}`,
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bullish',
            sequenceId,
            pointKey: '2',
            label: '2',
            price: newP2EffPrice,
            extremeTime: newP2Candle.openTime,
            extremeIdx: newP2Idx,
            confirmTime: getCloseBoundaryTime(curr),
            confirmCandleOpenTime: curr.openTime,
            confirmIdx: i,
            status: 'confirmed',
            rule: makeRule(
              'L03-R04',
              'Lecture 03 (17:07)',
              'Lowest pullback wick confirmed as new protected P2 on continuation BOS > P3.',
              'teacher-rule',
              codebookRules,
            ),
            evidence: [toEvidence('New P2 Low', newP2Candle), toEvidence('BOS > P3', curr)],
          });

          events.push({
            id: `${idPrefix}:parent:BOS:bullish:${oldP3Candle.openTime}:${getCloseBoundaryTime(curr)}`,
            kind: 'BOS',
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bullish',
            label: `BOS > ${rollCount === 1 ? 'P3' : `3·${rollCount - 1}`}`,
            price: oldP3Candle.high,
            markedReferencePrice: p3Price,
            time: getCloseBoundaryTime(curr),
            candleIdx: i,
            referenceTime: oldP3Candle.openTime,
            rule: makeRule(
              'L03-BOS-ROLL',
              'Lecture 03 / SBT Part 08',
              `Body close above prior P3 (${p3Price.toFixed(2)}) confirms continuation BOS and locks ${rollDisplay} + new P2.`,
              'teacher-rule',
              codebookRules,
            ),
            evidence: [toEvidence('Old P3', oldP3Candle), toEvidence('BOS Close', curr)],
          });

          addBoxPairOnBos(
            'parent',
            'bullish',
            p3Idx,
            rollDisplay,
            newP2Idx,
            'P2',
            i,
            curr,
            makeRule(
              'L03-BOS-ROLL',
              'SBT Part 10',
              `Continuation BOS reveals new QML (${rollDisplay} candle) and Breaker (new P2 candle).`,
              'draft',
              codebookRules,
            ),
          );

          p1Idx = p3Idx;
          p1Price = p3Price;
          p2Idx = newP2Idx;
          p2Price = newP2EffPrice;
          p2ConfirmIdx = i;
          p3Idx = null;
          p3Price = null;
          p3ConfirmIdx = null;
          phase = 'SEEK_P3';
          seekingBestExtremeIdx = i;
          activeRt = { direction: 'bullish', anchorExtremeIdx: i, motherIdx: null, motherStatus: 'active' };
          mssFirstCloseIdx = null;
          chochFirstCloseIdx = null;
          chochEmittedForSeq = false;
          localTracker = null;
        }
      } else {
        // Bearish CONFIRMED_123 continuation BOS < P3
        if (getEffectiveHigh(curr, settings) >= getEffectiveHigh(closedCandles[pullbackExtremeIdx], settings)) {
          pullbackExtremeIdx = i;
        }
        if (cmpBelow(curr.close, closedCandles[p3Idx].low, eq)) {
          const newP2Idx = findExtremeIndex(closedCandles, Math.min(i, p3Idx + 1), i, 'high', settings);
          const oldP3Candle = closedCandles[p3Idx];
          const newP2Candle = closedCandles[newP2Idx];
          const newP2EffPrice = getEffectiveHigh(newP2Candle, settings);

          rollCount += 1;
          sequenceId += 1;
          const rollKey = `3.${rollCount}` as const;
          const rollDisplay = `3·${rollCount}`;

          points.push({
            id: `${idPrefix}:parent:ROLL:bearish:${oldP3Candle.openTime}:${getCloseBoundaryTime(curr)}`,
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bearish',
            sequenceId,
            pointKey: rollKey,
            label: rollDisplay,
            price: oldP3Candle.low,
            extremeTime: oldP3Candle.openTime,
            extremeIdx: p3Idx,
            confirmTime: getCloseBoundaryTime(curr),
            confirmCandleOpenTime: curr.openTime,
            confirmIdx: i,
            status: 'confirmed',
            rule: makeRule(
              'L03-BOS-ROLL',
              'Lecture 03 (10:25) / SBT Part 08',
              `Continuation BOS close < P3 rolls new P1 (${rollDisplay}) onto the exact old P3 wick.`,
              'teacher-rule',
              codebookRules,
            ),
            evidence: [
              toEvidence(`Old P3 Wick (${rollDisplay} Anchor)`, oldP3Candle),
              toEvidence('Continuation BOS Close', curr),
            ],
          });

          points.push({
            id: `${idPrefix}:parent:2:bearish:${newP2Candle.openTime}:${getCloseBoundaryTime(curr)}`,
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bearish',
            sequenceId,
            pointKey: '2',
            label: '2',
            price: newP2EffPrice,
            extremeTime: newP2Candle.openTime,
            extremeIdx: newP2Idx,
            confirmTime: getCloseBoundaryTime(curr),
            confirmCandleOpenTime: curr.openTime,
            confirmIdx: i,
            status: 'confirmed',
            rule: makeRule(
              'L03-R04',
              'Lecture 03 (17:07)',
              'Highest pullback wick confirmed as new protected P2 on continuation BOS < P3.',
              'teacher-rule',
              codebookRules,
            ),
            evidence: [toEvidence('New P2 High', newP2Candle), toEvidence('BOS < P3', curr)],
          });

          events.push({
            id: `${idPrefix}:parent:BOS:bearish:${oldP3Candle.openTime}:${getCloseBoundaryTime(curr)}`,
            kind: 'BOS',
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bearish',
            label: `BOS < ${rollCount === 1 ? 'P3' : `3·${rollCount - 1}`}`,
            price: oldP3Candle.low,
            markedReferencePrice: p3Price,
            time: getCloseBoundaryTime(curr),
            candleIdx: i,
            referenceTime: oldP3Candle.openTime,
            rule: makeRule(
              'L03-BOS-ROLL',
              'Lecture 03 / SBT Part 08',
              `Body close below prior P3 (${p3Price.toFixed(2)}) confirms continuation BOS and locks ${rollDisplay} + new P2.`,
              'teacher-rule',
              codebookRules,
            ),
            evidence: [toEvidence('Old P3', oldP3Candle), toEvidence('BOS Close', curr)],
          });

          addBoxPairOnBos(
            'parent',
            'bearish',
            p3Idx,
            rollDisplay,
            newP2Idx,
            'P2',
            i,
            curr,
            makeRule(
              'L03-BOS-ROLL',
              'SBT Part 10',
              `Continuation BOS reveals new QML (${rollDisplay} candle) and Breaker (new P2 candle).`,
              'draft',
              codebookRules,
            ),
          );

          p1Idx = p3Idx;
          p1Price = p3Price;
          p2Idx = newP2Idx;
          p2Price = newP2EffPrice;
          p2ConfirmIdx = i;
          p3Idx = null;
          p3Price = null;
          p3ConfirmIdx = null;
          phase = 'SEEK_P3';
          seekingBestExtremeIdx = i;
          activeRt = { direction: 'bearish', anchorExtremeIdx: i, motherIdx: null, motherStatus: 'active' };
          mssFirstCloseIdx = null;
          chochFirstCloseIdx = null;
          chochEmittedForSeq = false;
          localTracker = null;
        }
      }
    }
  }

  // Emit non-confirming Developing P3? from closed candles ONLY (forming candle never confirms or alters P3? in Step 2 closed-candle determinism)
  if (phase === 'SEEK_P3' && p2ConfirmIdx !== null) {
    const devIdx = findExtremeIndex(
      closedCandles,
      p2ConfirmIdx,
      closedCandles.length - 1,
      direction === 'bullish' ? 'high' : 'low',
      settings,
    );
    const devCandle = closedCandles[devIdx];
    if (devCandle) {
      const devPrice =
        direction === 'bullish'
          ? getEffectiveHigh(devCandle, settings)
          : getEffectiveLow(devCandle, settings);
      points.push({
        id: `${idPrefix}:parent:3?:${direction}:${devCandle.openTime}`,
        scope: 'parent',
        sourceTf: timeframe,
        direction,
        sequenceId,
        pointKey: '3?',
        label: '3?',
        price: devPrice,
        extremeTime: devCandle.openTime,
        extremeIdx: devIdx,
        confirmTime: null,
        confirmCandleOpenTime: null,
        confirmIdx: null,
        status: 'developing',
        rule: makeRule(
          'L03-R08',
          'Lecture 03 (28:45)',
          'Developing P3? — waiting for a qualifying Lecture 03 retracement close before locking Point 3.',
          'teacher-rule',
          codebookRules,
        ),
        evidence: [toEvidence('Developing P3? Candle', devCandle)],
      });
    }
  }

  if (localTracker?.phase === 'SEEK_D' && localTracker.cIdx != null && localTracker.cIdx + 1 < closedCandles.length) {
    const lt = localTracker;
    const bearish = lt.direction === 'bearish';
    const idx = lt.dIdx ?? findExtremeIndex(closedCandles, localTracker.cIdx + 1, closedCandles.length - 1, bearish ? 'high' : 'low', settings);
    const candle = closedCandles[idx];
    if (candle) points.push({
      id: `${idPrefix}:local:D?:${lt.direction}:${candle.openTime}`, pointKey: 'D', label: 'D?', scope: 'local',
      sourceTf: timeframe, direction: lt.direction, sequenceId: lt.parentSequenceId, extremeIdx: idx,
      extremeTime: candle.openTime, rawPrice: bearish ? candle.high : candle.low,
      price: bearish ? getEffectiveHigh(candle, settings) : getEffectiveLow(candle, settings),
      confirmIdx: null, confirmTime: null, status: 'developing',
      rule: makeRule('SBT-HANDOFF', 'FU04 16:56–17:35', 'D retracement candidate. D-close reference unresolved · short-clip evidence.', 'draft', codebookRules),
      evidence: [toEvidence('D candidate wick', candle), ...lt.retracementEvidence],
    });
  }

  if (localTracker && localTracker.phase === 'SEEK_E') {
    const lt = localTracker;
    const dIdxVal = lt.dIdx;
    if (dIdxVal !== null) {
      const isBearLocal = lt.direction === 'bearish';
      const eCand = closedCandles[lt.bestExtremeIdx] ?? closedCandles[dIdxVal];
      points.push({
      id: `${idPrefix}:local:E?:${lt.direction}:${eCand.openTime}`,
      scope: 'local',
      sourceTf: timeframe,
      direction: lt.direction,
      sequenceId: lt.parentSequenceId,
      pointKey: 'E?',
      label: 'E?',
      rawPrice: isBearLocal ? eCand.low : eCand.high,
      price: isBearLocal ? getEffectiveLow(eCand, settings) : getEffectiveHigh(eCand, settings),
      extremeTime: eCand.openTime,
      extremeIdx: lt.bestExtremeIdx,
      confirmTime: null,
      confirmIdx: null,
      status: 'developing',
      rule: makeRule(
        'SBT-HANDOFF',
        'Lecture 05 / SBT Part 09',
        'E? developing beyond C→1 — waiting for opposing retracement close to confirm Wave E.',
        'draft',
        codebookRules,
      ),
        evidence: [toEvidence('Developing E? Candle', eCand)],
      });
    }
  }

  // Emit in-flight pending ('active') mother candles (and read-only forming note if formingCandle exists).
  // Forming candles never confirm, cancel, or flip unresolved mothers.
  const activeTrackers: RetracementTracker[] = [];
  if (phase === 'BOOTSTRAP') {
    if (bootBullArmed && postMssExpectedDir !== 'bearish') activeTrackers.push(bootBullRt);
    if (bootBearArmed && postMssExpectedDir !== 'bullish') activeTrackers.push(bootBearRt);
  } else if (phase === 'SEEK_P2') {
    if (altP1Idx === null) activeTrackers.push(direction === 'bullish' ? bootBearRt : bootBullRt);
  } else if (phase === 'SEEK_P3') {
    activeTrackers.push(activeRt);
  }
  if (localTracker) {
    if (localTracker.phase === 'SEEK_A' || localTracker.phase === 'SEEK_C' || localTracker.phase === 'SEEK_E') {
      activeTrackers.push(localTracker.rtTracker);
    } else if (localTracker.phase === 'SEEK_D' && localTracker.dRetracement) {
      activeTrackers.push(localTracker.dRetracement);
    }
  }
  for (const tracker of activeTrackers) {
    if (tracker.motherIdx === null) continue;
    const mc = closedCandles[tracker.motherIdx];
    if (!mc) continue;
    const id = `${idPrefix}-MC-${mc.openTime}`;
    const existing = motherCandles.find((m) => m.id === id);
    if (existing) {
      if (existing.status === 'unresolved' && formingCandle) {
        existing.formingNote =
          'L03 case unresolved — forming candle cannot flip or auto-confirm/cancel [App wording — not a lecture rule].';
      }
      continue;
    }
    if ((tracker.motherStatus ?? 'active') !== 'active') continue;
    const cancelPrice =
      tracker.direction === 'bullish'
        ? (settings.motherCancelBoundary === 'open' ? mc.open : mc.high)
        : (settings.motherCancelBoundary === 'open' ? mc.open : mc.low);
    const qualifyPrice = tracker.direction === 'bullish' ? mc.low : mc.high;
    const lastClosed = closedCandles[closedCandles.length - 1];
    let formingNote: string | undefined;
    if (formingCandle) {
      const preview = evaluateMotherCandleStep(mc, formingCandle, tracker.direction, 'active', settings);
      formingNote =
        preview.status === 'qualified'
          ? 'Conditional on unclosed forming bar (pending close past far line; forming candle never confirms) [App wording — not a lecture rule].'
          : preview.status === 'cancelled'
            ? 'Conditional on unclosed forming bar (trading past near tip; forming candle never cancels) [App wording — not a lecture rule].'
            : preview.status === 'unresolved'
              ? 'Conditional on unclosed forming bar (probing open/tip; forming candle never flips unresolved) [App wording — not a lecture rule].'
              : 'Forming bar pending inside mother range [App wording — not a lecture rule].';
    }
    motherCandles.push({
      id,
      sourceTf: timeframe,
      direction: tracker.direction,
      openTime: mc.openTime,
      candleIdx: tracker.motherIdx,
      openPrice: mc.open,
      highPrice: mc.high,
      lowPrice: mc.low,
      cancelBoundaryPrice: cancelPrice,
      qualifyBoundaryPrice: qualifyPrice,
      status: 'active',
      resolutionNote: 'pending',
      formingNote,
      rule: makeRule(
        'L03-R05',
        'Lecture 03 (19:43 / 22:05)',
        'Mother candle pending — waiting for a closed decision candle beyond far line or near wick tip [App wording — not a lecture rule].',
        'draft',
        codebookRules,
      ),
      evidence: [
        toEvidence('Mother Candle', mc),
        ...(lastClosed && lastClosed.openTime > mc.openTime ? [toEvidence('Latest Closed Bar (Pending)', lastClosed)] : []),
      ],
    });
  }

  // Final counts & non-silent empty reason
  const confirmedParentPoints = points.filter(
    (p) => p.scope === 'parent' && p.status === 'confirmed',
  ).length;
  const confirmedLocalPoints = points.filter(
    (p) => p.scope === 'local' && p.status === 'confirmed',
  ).length;
  const confirmedTotalPoints = confirmedParentPoints + confirmedLocalPoints;
  const activeQml = boxes.filter((b) => b.kind === 'QML' && b.status !== 'historical').length;
  const activeBreaker = boxes.filter((b) => b.kind === 'BRK' && b.status !== 'historical').length;
  const historicalBoxes = boxes.filter((b) => b.status === 'historical').length;
  const bos = events.filter((e) => e.kind === 'BOS').length;
  const mss = events.filter((e) => e.kind === 'MSS').length;
  const choch = events.filter((e) => e.kind === 'CHoCH').length;
  const failedMss = events.filter((e) => e.kind === 'FAILED_MSS').length;
  const sweeps = events.filter((e) => e.kind === 'SWEEP').length;
  const aePoints = points.filter((p) => p.scope === 'local').length;
  const handoffs = events.filter((e) => e.kind === 'HANDOFF').length;

  // Causal 3-candle Fair Value Gap (FVG) extraction:
  // Requires 3 closed candles, matching middle-candle direction, strict outer-wick separation,
  // and post-3rd-candle-close reveal & lifecycle tracking (active | tested | historical).
  for (let i = 2; i < closedCandles.length; i += 1) {
    const left = closedCandles[i - 2];
    const middle = closedCandles[i - 1];
    const right = closedCandles[i];
    if (!areContiguousStudyEvidenceBars(left, middle) || !areContiguousStudyEvidenceBars(middle, right)) continue;
    const isUp = middle.close > middle.open && left.high < right.low;
    const isDown = middle.close < middle.open && left.low > right.high;
    if (!isUp && !isDown) continue;
    const bottom = isUp ? left.high : right.high;
    const top = isUp ? right.low : left.low;
    if (!(bottom < top)) continue;

    const dir: StructureDirection = isUp ? 'bullish' : 'bearish';
    const revealTime = getCloseBoundaryTime(right);
    const fvg: FvgZone = {
      id: `${idPrefix}:FVG:${dir}:${right.openTime}`,
      sourceTf: timeframe,
      direction: dir,
      top,
      bottom,
      startTime: left.openTime,
      leftCandleTime: left.openTime,
      middleCandleTime: middle.openTime,
      rightCandleTime: right.openTime,
      revealTime,
      revealIdx: i,
      endTime: null,
      endIdx: null,
      status: 'active',
      rule: makeRule(
        'L07-FVG',
        'Lecture 07 / L08',
        `3-candle ${dir} Fair Value Gap confirmed on closed 3rd candle (${left.openTime} → ${right.openTime}) with outer-wick separation.`,
        'teacher-rule',
        codebookRules,
      ),
      evidence: [
        toEvidence('FVG Left Candle (1/3)', left),
        toEvidence('FVG Displacement Middle (2/3)', middle),
        toEvidence('FVG Confirming Right Candle (3/3)', right),
      ],
    };

    for (let j = i + 1; j < closedCandles.length; j += 1) {
      const bar = closedCandles[j];
      if (!isCompleteStudyEvidenceBar(bar)) continue;
      if (fvg.status === 'active' && bar.low <= top && bar.high >= bottom) {
        fvg.status = 'tested';
        fvg.touchedAt = getCloseBoundaryTime(bar);
      }
      const fullyMitigated = isUp ? bar.low <= bottom : bar.high >= top;
      if (fullyMitigated) {
        const closedPast = isUp ? bar.close < bottom : bar.close > top;
        fvg.status = 'historical';
        fvg.endTime = bar.openTime;
        fvg.endIdx = j;
        fvg.invalidatedAt = getCloseBoundaryTime(bar);
        fvg.invalidationCandle = toEvidence('Mitigating Candle', bar);
        fvg.invalidationReason = closedPast
          ? `Closed strictly beyond FVG far edge (${isUp ? bottom.toFixed(2) : top.toFixed(2)})`
          : `Mitigated through FVG far boundary (${isUp ? bottom.toFixed(2) : top.toFixed(2)})`;
        break;
      }
    }
    fvgs.push(fvg);
  }

  const pendingClose = mssFirstCloseIdx === closedCandles.length - 1 ? closedCandles.at(-1) : undefined;
  const protectedP2 = p2Idx == null ? undefined : closedCandles[p2Idx];
  updateCourseReturns(courseReturnGroups, closedCandles, points, settings.boxInvalidation);
  // Keep the legacy event.time used by model decisions and chart coordinates.
  // Inspector and export need separate opening and knowable timestamps.
  for (const event of events) {
    const decision = closedCandles[event.candleIdx];
    event.candleOpenTime = decision.openTime;
    event.confirmationTime ??= getCloseBoundaryTime(decision);
  }
  return {
    feed,
    instrument,
    timeBasis,
    timeframe,
    candleCount: allCandles.length,
    closedCandleCount: closedCandles.length,
    lastClosedTime: closedCandles.length > 0 ? getCloseBoundaryTime(closedCandles[closedCandles.length - 1]) : null,
    autoFibs: buildAutoFibs(closedCandles, points, events, timeframe, boxes),
    courseReturnGroups,
    courseDoubleReturns,
    fvgs,
    parentDirection: confirmedParentPoints > 0 ? direction : 'neutral',
    activeParentSequenceId: sequenceId,
    ...(pendingClose && protectedP2 ? {
      pendingMss: {
        direction: direction === 'bullish' ? 'bearish' : 'bullish',
        sourceTf: timeframe,
        price: direction === 'bullish' ? protectedP2.low : protectedP2.high,
        referenceTime: protectedP2.openTime,
        firstCloseCandleOpenTime: pendingClose.openTime,
        firstCloseTime: getCloseBoundaryTime(pendingClose),
        closePrice: pendingClose.close,
        count: 1,
        required: 2,
      },
    } : {}),
    activeParentP1: p1Price,
    activeParentP2: p2Price,
    activeParentP3: p3Price,
    points,
    boxes,
    events,
    motherCandles,
    localWaves,
    counts: {
      confirmedParentPoints,
      confirmedLocalPoints,
      confirmedTotalPoints,
      activeQml,
      activeBreaker,
      historicalBoxes,
      bos,
      mss,
      choch,
      failedMss,
      sweeps,
      aePoints,
      handoffs,
    },
    emptyReason:
      allCandles.length > 0 && confirmedTotalPoints === 0
        ? 'engine found no confirmed swing – check RT setting'
        : null,
  };
}
