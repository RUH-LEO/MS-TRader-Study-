import type {
  CandleEvidence,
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
  TimeframeStructureResult,
} from '../types/liveMarking';
import type { StudyRule } from '../types/study';

export const DEFAULT_LIVE_STUDY_SETTINGS: LiveStudySettings = {
  rtRuleMode: 'codebook-l03',
  motherCancelBoundary: 'open',
  equalBoundaryCounts: false,
  wickFilterEnabled: false,
  wickMaxMultipleOfBody: 2.5,
  h1LevelEntryRule: 'm3-mss',
  firstTpRule: 'h4-p3',
  mssTimeframeRule: 'm5-min',
  htfCancelCloses: 1,
  newsFilterEnabled: false,
  newsCooldownMinutes: 30,
};

function toEvidence(role: string, c: LiveCandle): CandleEvidence {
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

function makeRule(
  ruleId: string,
  lecture: string,
  summary: string,
  kind: RuleAttribution['kind'],
  codebookRules?: readonly StudyRule[],
): RuleAttribution {
  const matched = codebookRules?.find((r) => r.id === ruleId);
  if (matched) {
    return {
      ruleId: matched.id,
      lecture: `Lecture ${String(matched.lectureNumber).padStart(2, '0')} (${matched.timestamp})`,
      summary: matched.approvedForCodebook && matched.approvedWording
        ? matched.approvedWording
        : matched.plainMeaning,
      kind: matched.approvedForCodebook ? 'teacher-rule' : kind,
    };
  }
  return { ruleId, lecture, summary, kind };
}

function isBullish(c: LiveCandle): boolean {
  return c.close > c.open;
}

function isBearish(c: LiveCandle): boolean {
  return c.close < c.open;
}

function passesWickFilter(
  c: LiveCandle,
  direction: 'upper' | 'lower',
  settings: LiveStudySettings,
): boolean {
  if (!settings.wickFilterEnabled) return true;
  const body = Math.max(1e-9, Math.abs(c.close - c.open));
  const wick =
    direction === 'upper'
      ? c.high - Math.max(c.open, c.close)
      : Math.min(c.open, c.close) - c.low;
  return wick <= body * settings.wickMaxMultipleOfBody;
}

function cmpBelow(a: number, b: number, equalCounts: boolean): boolean {
  return equalCounts ? a <= b : a < b;
}

function cmpAbove(a: number, b: number, equalCounts: boolean): boolean {
  return equalCounts ? a >= b : a > b;
}

/**
 * Exact QML (P1) & Breaker (P2) Box Bounds Table:
 * - Bullish P1 (Swing High): top = high, bottom = min(open, close)
 * - Bearish P1 (Swing Low):  bottom = low, top = max(open, close)
 * - Bullish P2 (Swing Low):  bottom = low, top = max(open, close)
 * - Bearish P2 (Swing High): top = high, bottom = min(open, close)
 */
export function computeStructureBoxBounds(
  candle: LiveCandle,
  kind: 'QML' | 'BRK',
  direction: StructureDirection,
): { top: number; bottom: number } {
  const isSwingHigh =
    (kind === 'QML' && direction === 'bullish') ||
    (kind === 'BRK' && direction === 'bearish');

  if (isSwingHigh) {
    const top = candle.high;
    const bodyLow = Math.min(candle.open, candle.close);
    // Ensure non-zero thickness on rare flat-body marubozu
    const bottom = bodyLow < top ? bodyLow : Math.min(candle.low, top);
    return { top, bottom };
  }

  const bottom = candle.low;
  const bodyHigh = Math.max(candle.open, candle.close);
  const top = bodyHigh > bottom ? bodyHigh : Math.max(candle.high, bottom);
  return { top, bottom };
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
  let best = start;
  for (let i = start + 1; i <= end; i += 1) {
    if (mode === 'high') {
      if (
        candles[i].high >= candles[best].high &&
        passesWickFilter(candles[i], 'upper', settings)
      ) {
        best = i;
      }
    } else {
      if (
        candles[i].low <= candles[best].low &&
        passesWickFilter(candles[i], 'lower', settings)
      ) {
        best = i;
      }
    }
  }
  return best;
}

interface RetracementTracker {
  direction: StructureDirection;
  anchorExtremeIdx: number;
  motherIdx: number | null;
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
): RetracementTrigger | null {
  if (i <= tracker.anchorExtremeIdx) return null;
  const curr = closedCandles[i];
  const prev = closedCandles[i - 1];
  const eq = settings.equalBoundaryCounts;

  if (tracker.direction === 'bullish') {
    // Rising impulse -> bearish retracement trigger
    // Rule 3: Single bearish engulfing candle closing past prior candle low (L03-R06)
    if (
      settings.rtRuleMode === 'codebook-l03' &&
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
    if (isBearish(curr) && isBearish(prev) && cmpBelow(curr.close, prev.low, eq)) {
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
        return null;
      }
      if (tracker.motherIdx !== null) {
        const mc = closedCandles[tracker.motherIdx];
        const cancelPrice =
          settings.motherCancelBoundary === 'open' ? mc.open : mc.high;
        if (isBearish(curr) && cmpBelow(curr.close, mc.low, eq)) {
          const mBox: MotherCandleBox = {
            id: `${tf}-MC-${mc.openTime}`,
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
            resolvedAt: curr.openTime,
            rule: makeRule('L03-R05', 'Lecture 03 (19:43 / 22:05)', 'Close beyond Mother Candle low confirms retracement.', 'draft', codebookRules),
            evidence: [toEvidence('Mother Candle', mc), toEvidence('Mother Low Break Close', curr)],
          };
          motherBoxesOut.push(mBox);
          tracker.motherIdx = null;
          return {
            confirmedIdx: i,
            ruleId: 'L03-R05',
            ruleLabel: 'Inside-bar close < Mother low',
            evidence: [toEvidence('Mother Candle', mc), toEvidence('Confirm Close', curr)],
            motherBox: mBox,
          };
        }
        // Opposite boundary cancellation (OQ-01)
        if (isBullish(curr) && cmpAbove(curr.close, cancelPrice, eq)) {
          motherBoxesOut.push({
            id: `${tf}-MC-${mc.openTime}`,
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
            resolvedAt: curr.openTime,
            rule: makeRule('L03-R05', 'Lecture 03 (22:28)', 'Opposite boundary close cancelled Mother Candle candidate.', 'draft', codebookRules),
            evidence: [toEvidence('Mother Candle', mc), toEvidence('Cancel Close', curr)],
          });
          tracker.motherIdx = null;
        }
      }
    }
  } else {
    // Falling impulse -> bullish retracement trigger
    if (
      settings.rtRuleMode === 'codebook-l03' &&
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

    if (isBullish(curr) && isBullish(prev) && cmpAbove(curr.close, prev.high, eq)) {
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
        return null;
      }
      if (tracker.motherIdx !== null) {
        const mc = closedCandles[tracker.motherIdx];
        const cancelPrice =
          settings.motherCancelBoundary === 'open' ? mc.open : mc.low;
        if (isBullish(curr) && cmpAbove(curr.close, mc.high, eq)) {
          const mBox: MotherCandleBox = {
            id: `${tf}-MC-${mc.openTime}`,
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
            resolvedAt: curr.openTime,
            rule: makeRule('L03-R05', 'Lecture 03 (19:43 / 22:05)', 'Close beyond Mother Candle high confirms retracement.', 'draft', codebookRules),
            evidence: [toEvidence('Mother Candle', mc), toEvidence('Mother High Break Close', curr)],
          };
          motherBoxesOut.push(mBox);
          tracker.motherIdx = null;
          return {
            confirmedIdx: i,
            ruleId: 'L03-R05',
            ruleLabel: 'Inside-bar close > Mother high',
            evidence: [toEvidence('Mother Candle', mc), toEvidence('Confirm Close', curr)],
            motherBox: mBox,
          };
        }
        if (isBearish(curr) && cmpBelow(curr.close, cancelPrice, eq)) {
          motherBoxesOut.push({
            id: `${tf}-MC-${mc.openTime}`,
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
            resolvedAt: curr.openTime,
            rule: makeRule('L03-R05', 'Lecture 03 (22:28)', 'Opposite boundary close cancelled Mother Candle candidate.', 'draft', codebookRules),
            evidence: [toEvidence('Mother Candle', mc), toEvidence('Cancel Close', curr)],
          });
          tracker.motherIdx = null;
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
export function evaluateTimeframeStructure(
  allCandles: readonly LiveCandle[],
  timeframe: LiveTimeframe,
  settings: LiveStudySettings = DEFAULT_LIVE_STUDY_SETTINGS,
  codebookRules?: readonly StudyRule[],
): TimeframeStructureResult {
  const closedCandles = allCandles.filter((c) => c.isClosed);
  const formingCandle =
    allCandles.length > 0 && !allCandles[allCandles.length - 1].isClosed
      ? allCandles[allCandles.length - 1]
      : null;

  const points: StructurePointMark[] = [];
  const boxes: StructureBoxZone[] = [];
  const events: StructureEventMark[] = [];
  const motherCandles: MotherCandleBox[] = [];
  const localWaves: LocalWaveState[] = [];

  if (closedCandles.length < 4) {
    return {
      timeframe,
      candleCount: allCandles.length,
      closedCandleCount: closedCandles.length,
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
  ) => {
    const qCandle = closedCandles[qIdx];
    const bCandle = closedCandles[bIdx];
    const qBounds = computeStructureBoxBounds(qCandle, 'QML', dir);
    const bBounds = computeStructureBoxBounds(bCandle, 'BRK', dir);

    boxes.push({
      id: `${timeframe}-${scope}-QML-${qCandle.openTime}-${revealIdx}`,
      kind: 'QML',
      scope,
      sourceTf: timeframe,
      direction: dir,
      sourcePointLabel: qLabel,
      sourceCandleTime: qCandle.openTime,
      sourceCandleIdx: qIdx,
      revealTime: bosCandle.openTime,
      revealIdx,
      top: qBounds.top,
      bottom: qBounds.bottom,
      endTime: null,
      endIdx: null,
      status: 'active',
      rule,
      evidence: [
        toEvidence(`${qLabel} QML Source Candle`, qCandle),
        toEvidence('BOS Confirm Close', bosCandle),
      ],
    });

    boxes.push({
      id: `${timeframe}-${scope}-BRK-${bCandle.openTime}-${revealIdx}`,
      kind: 'BRK',
      scope,
      sourceTf: timeframe,
      direction: dir,
      sourcePointLabel: bLabel,
      sourceCandleTime: bCandle.openTime,
      sourceCandleIdx: bIdx,
      revealTime: bosCandle.openTime,
      revealIdx,
      top: bBounds.top,
      bottom: bBounds.bottom,
      endTime: null,
      endIdx: null,
      status: 'active',
      rule,
      evidence: [
        toEvidence(`${bLabel} Breaker Source Candle`, bCandle),
        toEvidence('BOS Confirm Close', bosCandle),
      ],
    });
  };

  const invalidateBoxesInDirection = (
    dir: StructureDirection,
    candle: LiveCandle,
    candleIdx: number,
    reason: string,
  ) => {
    for (const box of boxes) {
      if (box.status === 'historical') continue;
      if (box.direction === dir && candleIdx > box.revealIdx) {
        box.status = 'historical';
        box.endTime = candle.openTime;
        box.endIdx = candleIdx;
        box.invalidatedAt = candle.openTime;
        box.invalidationReason = reason;
      }
    }
  };

  const updateAllActiveBoxesForCandle = (curr: LiveCandle, i: number) => {
    for (const box of boxes) {
      if (box.status === 'historical' || i <= box.revealIdx) continue;
      if (box.direction === 'bullish') {
        if (cmpBelow(curr.close, box.bottom, eq)) {
          box.status = 'historical';
          box.endTime = curr.openTime;
          box.endIdx = i;
          box.invalidatedAt = curr.openTime;
          box.invalidationReason = `Closed below ${box.kind} bottom (${box.bottom.toFixed(2)})`;
          continue;
        }
      } else {
        if (cmpAbove(curr.close, box.top, eq)) {
          box.status = 'historical';
          box.endTime = curr.openTime;
          box.endIdx = i;
          box.invalidatedAt = curr.openTime;
          box.invalidationReason = `Closed above ${box.kind} top (${box.top.toFixed(2)})`;
          continue;
        }
      }
      // Tested check (non-invalidating touch)
      if (box.status === 'active' && curr.low <= box.top && curr.high >= box.bottom) {
        box.status = 'tested';
        box.touchedAt = curr.openTime;
      }
    }
  };

  const stepLocalAeTracker = (curr: LiveCandle, i: number) => {
    if (!localTracker) return;
    const lt = localTracker;
    const isBearLocal = lt.direction === 'bearish';

    // Update extreme candidate in local impulse direction
    if (isBearLocal) {
      if (
        curr.low <= closedCandles[lt.bestExtremeIdx].low &&
        passesWickFilter(curr, 'lower', settings)
      ) {
        lt.bestExtremeIdx = i;
        lt.rtTracker.anchorExtremeIdx = i;
        lt.rtTracker.motherIdx = null;
      }
    } else {
      if (
        curr.high >= closedCandles[lt.bestExtremeIdx].high &&
        passesWickFilter(curr, 'upper', settings)
      ) {
        lt.bestExtremeIdx = i;
        lt.rtTracker.anchorExtremeIdx = i;
        lt.rtTracker.motherIdx = null;
      }
    }

    // L08 First-variation void: if internal sub-wave closes beyond internal P2 (B) before C-handoff completes
    if (
      (lt.phase === 'SEEK_C' || lt.phase === 'SEEK_D') &&
      lt.bExtremePrice !== null &&
      lt.cIdx !== null
    ) {
      const voidBroken = isBearLocal
        ? cmpAbove(curr.close, lt.bExtremePrice, eq)
        : cmpBelow(curr.close, lt.bExtremePrice, eq);
      if (voidBroken) {
        events.push({
          id: `${timeframe}-VOID-${curr.openTime}`,
          kind: 'FIRST_VAR_VOID',
          scope: 'local',
          sourceTf: timeframe,
          direction: lt.direction,
          label: 'L08 1st-var void',
          price: lt.bExtremePrice,
          time: curr.openTime,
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
      const trig = stepRetracementTracker(
        closedCandles,
        i,
        lt.rtTracker,
        timeframe,
        settings,
        motherCandles,
        codebookRules,
      );
      if (trig) {
        const aIdx = findExtremeIndex(
          closedCandles,
          lt.startIdx,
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
          id: `${timeframe}-L-A-${aC.openTime}`,
          scope: 'local',
          sourceTf: timeframe,
          direction: lt.direction,
          sequenceId: lt.parentSequenceId,
          pointKey: 'A',
          label: 'A',
          price: aPrice,
          extremeTime: aC.openTime,
          extremeIdx: aIdx,
          confirmTime: curr.openTime,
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
      if (closedBeyondA) {
        const bIdx = findExtremeIndex(
          closedCandles,
          lt.aIdx,
          i,
          isBearLocal ? 'high' : 'low',
          settings,
        );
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
          id: `${timeframe}-L-B-${bC.openTime}`,
          scope: 'local',
          sourceTf: timeframe,
          direction: lt.direction,
          sequenceId: lt.parentSequenceId,
          pointKey: 'B',
          label: 'B',
          price: bPrice,
          extremeTime: bC.openTime,
          extremeIdx: bIdx,
          confirmTime: curr.openTime,
          confirmIdx: i,
          status: 'confirmed',
          rule: makeRule('L05-AE', 'Lecture 05 / SBT Part 09', 'Body close beyond Wave A confirms Wave B.', 'draft', codebookRules),
          evidence: [toEvidence('Wave B Extreme', bC), toEvidence('Close > Wave A', curr)],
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
            id: `${timeframe}-3WAVE-${curr.openTime}`,
            kind: 'THREE_WAVE_IGNORE',
            scope: 'local',
            sourceTf: timeframe,
            direction: lt.direction,
            label: '3-wave ignore (L05)',
            price: lt.bExtremePrice,
            time: curr.openTime,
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

      const trig = stepRetracementTracker(
        closedCandles,
        i,
        lt.rtTracker,
        timeframe,
        settings,
        motherCandles,
        codebookRules,
      );
      if (trig) {
        const cIdx = findExtremeIndex(
          closedCandles,
          lt.bIdx,
          trig.confirmedIdx,
          isBearLocal ? 'low' : 'high',
          settings,
        );
        const cC = closedCandles[cIdx];
        const cPrice = isBearLocal ? cC.low : cC.high;
        lt.cIdx = cIdx;
        lt.cExtremePrice = cPrice;
        lt.waveCount = 3;
        lt.phase = 'SEEK_D';
        const pt: StructurePointMark = {
          id: `${timeframe}-L-C-${cC.openTime}`,
          scope: 'local',
          sourceTf: timeframe,
          direction: lt.direction,
          sequenceId: lt.parentSequenceId,
          pointKey: 'C',
          label: 'C',
          price: cPrice,
          extremeTime: cC.openTime,
          extremeIdx: cIdx,
          confirmTime: curr.openTime,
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
      const closedThroughC = isBearLocal
        ? cmpBelow(curr.close, lt.cExtremePrice, eq)
        : cmpAbove(curr.close, lt.cExtremePrice, eq);
      if (closedThroughC) {
        const dIdx = findExtremeIndex(
          closedCandles,
          lt.cIdx,
          i,
          isBearLocal ? 'high' : 'low',
          settings,
        );
        const dC = closedCandles[dIdx];
        const cC = closedCandles[lt.cIdx];
        const dPrice = isBearLocal ? dC.high : dC.low;
        lt.dIdx = dIdx;
        lt.dExtremePrice = dPrice;
        lt.waveCount = 4;
        lt.phase = 'SEEK_E';
        lt.handoffDone = true;
        lt.bestExtremeIdx = i;
        lt.rtTracker = {
          direction: lt.direction,
          anchorExtremeIdx: i,
          motherIdx: null,
        };

        const dPt: StructurePointMark = {
          id: `${timeframe}-L-D-${dC.openTime}`,
          scope: 'local',
          sourceTf: timeframe,
          direction: lt.direction,
          sequenceId: lt.parentSequenceId,
          pointKey: 'D',
          label: 'D→2',
          price: dPrice,
          extremeTime: dC.openTime,
          extremeIdx: dIdx,
          confirmTime: curr.openTime,
          confirmIdx: i,
          status: 'confirmed',
          rule: makeRule(
            'SBT-HANDOFF',
            'Lecture 05 / SBT Part 04 & 10',
            'Close through C promotes C → Local 1 (QML) and D → Local 2 (Breaker), with E? developing.',
            'draft',
            codebookRules,
          ),
          evidence: [
            toEvidence('Wave C (→ Local 1)', cC),
            toEvidence('Wave D (→ Local 2)', dC),
            toEvidence('BOS Close Through C', curr),
          ],
        };
        points.push(dPt);
        lt.emittedPoints.push(dPt);

        // Update C label tag cleanly on its handoff event without mutating confirmed history
        points.push({
          id: `${timeframe}-L-C1-${cC.openTime}-${i}`,
          scope: 'local',
          sourceTf: timeframe,
          direction: lt.direction,
          sequenceId: lt.parentSequenceId,
          pointKey: '1',
          label: 'C→1',
          price: lt.cExtremePrice,
          extremeTime: cC.openTime,
          extremeIdx: lt.cIdx,
          confirmTime: curr.openTime,
          confirmIdx: i,
          status: 'confirmed',
          rule: makeRule(
            'SBT-HANDOFF',
            'Lecture 05 / SBT Part 04 & 10',
            'Body close through C locks C as Local P1 (QML source).',
            'draft',
            codebookRules,
          ),
          evidence: [toEvidence('C→1 Candle', cC), toEvidence('Close > C', curr)],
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
          id: `${timeframe}-HANDOFF-${curr.openTime}`,
          kind: 'HANDOFF',
          scope: 'local',
          sourceTf: timeframe,
          direction: lt.direction,
          label: 'A–E Handoff (C→1, D→2)',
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
          handoffConfirmTime: curr.openTime,
          note: 'C → Local P1 (QML), D → Local P2 (Breaker), E? developing.',
        });
      }
      return;
    }

    if (lt.phase === 'SEEK_E' && lt.dIdx !== null) {
      const trig = stepRetracementTracker(
        closedCandles,
        i,
        lt.rtTracker,
        timeframe,
        settings,
        motherCandles,
        codebookRules,
      );
      if (trig) {
        const eIdx = findExtremeIndex(
          closedCandles,
          lt.dIdx,
          trig.confirmedIdx,
          isBearLocal ? 'low' : 'high',
          settings,
        );
        const eC = closedCandles[eIdx];
        const ePrice = isBearLocal ? eC.low : eC.high;
        const ePt: StructurePointMark = {
          id: `${timeframe}-L-E-${eC.openTime}`,
          scope: 'local',
          sourceTf: timeframe,
          direction: lt.direction,
          sequenceId: lt.parentSequenceId,
          pointKey: 'E',
          label: 'E (3)',
          price: ePrice,
          extremeTime: eC.openTime,
          extremeIdx: eIdx,
          confirmTime: curr.openTime,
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

    // Update all active boxes first for invalidation & touch status
    updateAllActiveBoxesForCandle(curr, i);

    if (phase === 'BOOTSTRAP') {
      if (
        curr.high >= closedCandles[bootBullPeakIdx].high &&
        passesWickFilter(curr, 'upper', settings)
      ) {
        bootBullPeakIdx = i;
        bootBullRt.anchorExtremeIdx = i;
        bootBullRt.motherIdx = null;
      }
      if (
        curr.low <= closedCandles[bootBearTroughIdx].low &&
        passesWickFilter(curr, 'lower', settings)
      ) {
        bootBearTroughIdx = i;
        bootBearRt.anchorExtremeIdx = i;
        bootBearRt.motherIdx = null;
      }

      const bullTrig = stepRetracementTracker(
        closedCandles,
        i,
        bootBullRt,
        timeframe,
        settings,
        motherCandles,
        codebookRules,
      );
      const bearTrig = stepRetracementTracker(
        closedCandles,
        i,
        bootBearRt,
        timeframe,
        settings,
        motherCandles,
        codebookRules,
      );

      if (bullTrig && (!bearTrig || bootBullPeakIdx <= bootBearTroughIdx)) {
        const idx1 = findExtremeIndex(closedCandles, 0, bullTrig.confirmedIdx, 'high', settings);
        const c1 = closedCandles[idx1];
        direction = 'bullish';
        p1Idx = idx1;
        p1Price = c1.high;
        phase = 'SEEK_P2';
        seekingBestExtremeIdx = i;
        points.push({
          id: `${timeframe}-P1-${c1.openTime}-${sequenceId}`,
          scope: 'parent',
          sourceTf: timeframe,
          direction: 'bullish',
          sequenceId,
          pointKey: '1',
          label: '1',
          price: p1Price,
          extremeTime: c1.openTime,
          extremeIdx: idx1,
          confirmTime: curr.openTime,
          confirmIdx: i,
          status: 'confirmed',
          rule: makeRule(bullTrig.ruleId, 'Lecture 03', `Parent P1 locked by ${bullTrig.ruleLabel}.`, 'teacher-rule', codebookRules),
          evidence: [toEvidence('Parent P1 Extreme', c1), ...bullTrig.evidence],
        });
        // Keep alt bearish tracker alive in case market drops straight down without breaking bullish P1
        bootBearTroughIdx = i;
        bootBearRt = { direction: 'bearish', anchorExtremeIdx: i, motherIdx: null };
        altP1Idx = null;
        altP1Price = null;
        continue;
      }

      if (bearTrig) {
        const idx1 = findExtremeIndex(closedCandles, 0, bearTrig.confirmedIdx, 'low', settings);
        const c1 = closedCandles[idx1];
        direction = 'bearish';
        p1Idx = idx1;
        p1Price = c1.low;
        phase = 'SEEK_P2';
        seekingBestExtremeIdx = i;
        points.push({
          id: `${timeframe}-P1-${c1.openTime}-${sequenceId}`,
          scope: 'parent',
          sourceTf: timeframe,
          direction: 'bearish',
          sequenceId,
          pointKey: '1',
          label: '1',
          price: p1Price,
          extremeTime: c1.openTime,
          extremeIdx: idx1,
          confirmTime: curr.openTime,
          confirmIdx: i,
          status: 'confirmed',
          rule: makeRule(bearTrig.ruleId, 'Lecture 03', `Parent P1 locked by ${bearTrig.ruleLabel}.`, 'teacher-rule', codebookRules),
          evidence: [toEvidence('Parent P1 Extreme', c1), ...bearTrig.evidence],
        });
        bootBullPeakIdx = i;
        bootBullRt = { direction: 'bullish', anchorExtremeIdx: i, motherIdx: null };
        altP1Idx = null;
        altP1Price = null;
      }
      continue;
    }

    if (phase === 'SEEK_P2' && p1Idx !== null && p1Price !== null) {
      if (direction === 'bullish') {
        if (curr.low <= closedCandles[seekingBestExtremeIdx].low) {
          seekingBestExtremeIdx = i;
        }
        // Check alternate bearish P1 if downtrend develops before P1 breaks
        if (curr.low <= closedCandles[bootBearTroughIdx].low) {
          bootBearTroughIdx = i;
          bootBearRt.anchorExtremeIdx = i;
          bootBearRt.motherIdx = null;
        }
        if (altP1Idx === null) {
          const altTrig = stepRetracementTracker(closedCandles, i, bootBearRt, timeframe, settings, motherCandles, codebookRules);
          if (altTrig) {
            const aIdx = findExtremeIndex(closedCandles, p1Idx, altTrig.confirmedIdx, 'low', settings);
            altP1Idx = aIdx;
            altP1Price = closedCandles[aIdx].low;
          }
        } else if (altP1Price !== null && cmpBelow(curr.close, altP1Price, eq)) {
          // Market confirmed a bearish 1-2-3 instead of breaking bullish P1!
          const newP2Idx = findExtremeIndex(closedCandles, altP1Idx, i, 'high', settings);
          const cP1 = closedCandles[altP1Idx];
          const cP2 = closedCandles[newP2Idx];
          direction = 'bearish';
          sequenceId += 1;
          p1Idx = altP1Idx;
          p1Price = cP1.low;
          p2Idx = newP2Idx;
          p2Price = cP2.high;
          p2ConfirmIdx = i;
          phase = 'SEEK_P3';
          seekingBestExtremeIdx = i;
          activeRt = { direction: 'bearish', anchorExtremeIdx: i, motherIdx: null };
          mssFirstCloseIdx = null;
          altP1Idx = null;
          altP1Price = null;

          points.push({
            id: `${timeframe}-P1-${cP1.openTime}-${sequenceId}`,
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bearish',
            sequenceId,
            pointKey: '1',
            label: '1',
            price: p1Price,
            extremeTime: cP1.openTime,
            extremeIdx: p1Idx,
            confirmTime: curr.openTime,
            confirmIdx: i,
            status: 'confirmed',
            rule: makeRule('L03-R04', 'Lecture 03 (17:07)', 'Bearish P1 confirmed as downtrend closed past opposing extreme.', 'teacher-rule', codebookRules),
            evidence: [toEvidence('Bearish P1', cP1), toEvidence('BOS < P1', curr)],
          });
          points.push({
            id: `${timeframe}-P2-${cP2.openTime}-${sequenceId}`,
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bearish',
            sequenceId,
            pointKey: '2',
            label: '2',
            price: p2Price,
            extremeTime: cP2.openTime,
            extremeIdx: p2Idx,
            confirmTime: curr.openTime,
            confirmIdx: i,
            status: 'confirmed',
            rule: makeRule('L03-R04', 'Lecture 03 (17:07)', 'Highest intervening wick locked as Bearish P2 on close < P1.', 'teacher-rule', codebookRules),
            evidence: [toEvidence('Bearish P2', cP2), toEvidence('BOS < P1', curr)],
          });
          events.push({
            id: `${timeframe}-BOS-${curr.openTime}-${sequenceId}`,
            kind: 'BOS',
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bearish',
            label: 'BOS < P1',
            price: p1Price,
            time: curr.openTime,
            candleIdx: i,
            rule: makeRule('L03-R04', 'Lecture 03 (17:07)', 'Body close below P1 locks P2 and starts impulse leg.', 'teacher-rule', codebookRules),
            evidence: [toEvidence('P1', cP1), toEvidence('BOS Close', curr)],
          });
          addBoxPairOnBos('parent', 'bearish', p1Idx, 'P1', p2Idx, 'P2', i, curr, makeRule('L03-R04', 'Lecture 03 / SBT Part 10', 'BOS < P1 reveals QML (P1) & Breaker (P2) boxes.', 'draft', codebookRules));
          continue;
        }

        // Check Bullish BOS: close > P1
        if (cmpAbove(curr.close, p1Price, eq)) {
          const foundP2Idx = findExtremeIndex(closedCandles, p1Idx, i, 'low', settings);
          const cP1 = closedCandles[p1Idx];
          const cP2 = closedCandles[foundP2Idx];
          p2Idx = foundP2Idx;
          p2Price = cP2.low;
          p2ConfirmIdx = i;
          phase = 'SEEK_P3';
          seekingBestExtremeIdx = i;
          activeRt = { direction: 'bullish', anchorExtremeIdx: i, motherIdx: null };
          mssFirstCloseIdx = null;
          altP1Idx = null;
          altP1Price = null;

          points.push({
            id: `${timeframe}-P2-${cP2.openTime}-${sequenceId}`,
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bullish',
            sequenceId,
            pointKey: '2',
            label: '2',
            price: p2Price,
            extremeTime: cP2.openTime,
            extremeIdx: foundP2Idx,
            confirmTime: curr.openTime,
            confirmIdx: i,
            status: 'confirmed',
            rule: makeRule('L03-R04', 'Lecture 03 (17:07)', 'Lowest intervening wick confirmed as P2 when candle body closed > P1.', 'teacher-rule', codebookRules),
            evidence: [toEvidence('P1 High', cP1), toEvidence('P2 Low Extreme', cP2), toEvidence('BOS Close > P1', curr)],
          });
          events.push({
            id: `${timeframe}-BOS-${curr.openTime}-${sequenceId}`,
            kind: 'BOS',
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bullish',
            label: 'BOS > P1',
            price: p1Price,
            time: curr.openTime,
            candleIdx: i,
            rule: makeRule('L03-R04', 'Lecture 03 (17:07)', 'Body close above P1 confirms P2 and unlocks QML/Breaker boxes.', 'teacher-rule', codebookRules),
            evidence: [toEvidence('P1', cP1), toEvidence('BOS Close', curr)],
          });
          addBoxPairOnBos('parent', 'bullish', p1Idx, 'P1', foundP2Idx, 'P2', i, curr, makeRule('L03-R04', 'Lecture 03 / SBT Part 10', 'BOS > P1 reveals P1 QML and P2 Breaker boxes.', 'draft', codebookRules));
        }
      } else {
        // Bearish SEEK_P2
        if (curr.high >= closedCandles[seekingBestExtremeIdx].high) {
          seekingBestExtremeIdx = i;
        }
        if (curr.high >= closedCandles[bootBullPeakIdx].high) {
          bootBullPeakIdx = i;
          bootBullRt.anchorExtremeIdx = i;
          bootBullRt.motherIdx = null;
        }
        if (altP1Idx === null) {
          const altTrig = stepRetracementTracker(closedCandles, i, bootBullRt, timeframe, settings, motherCandles, codebookRules);
          if (altTrig) {
            const aIdx = findExtremeIndex(closedCandles, p1Idx, altTrig.confirmedIdx, 'high', settings);
            altP1Idx = aIdx;
            altP1Price = closedCandles[aIdx].high;
          }
        } else if (altP1Price !== null && cmpAbove(curr.close, altP1Price, eq)) {
          const newP2Idx = findExtremeIndex(closedCandles, altP1Idx, i, 'low', settings);
          const cP1 = closedCandles[altP1Idx];
          const cP2 = closedCandles[newP2Idx];
          direction = 'bullish';
          sequenceId += 1;
          p1Idx = altP1Idx;
          p1Price = cP1.high;
          p2Idx = newP2Idx;
          p2Price = cP2.low;
          p2ConfirmIdx = i;
          phase = 'SEEK_P3';
          seekingBestExtremeIdx = i;
          activeRt = { direction: 'bullish', anchorExtremeIdx: i, motherIdx: null };
          mssFirstCloseIdx = null;
          altP1Idx = null;
          altP1Price = null;

          points.push({
            id: `${timeframe}-P1-${cP1.openTime}-${sequenceId}`,
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bullish',
            sequenceId,
            pointKey: '1',
            label: '1',
            price: p1Price,
            extremeTime: cP1.openTime,
            extremeIdx: p1Idx,
            confirmTime: curr.openTime,
            confirmIdx: i,
            status: 'confirmed',
            rule: makeRule('L03-R04', 'Lecture 03 (17:07)', 'Bullish P1 confirmed as uptrend closed past opposing extreme.', 'teacher-rule', codebookRules),
            evidence: [toEvidence('Bullish P1', cP1), toEvidence('BOS > P1', curr)],
          });
          points.push({
            id: `${timeframe}-P2-${cP2.openTime}-${sequenceId}`,
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bullish',
            sequenceId,
            pointKey: '2',
            label: '2',
            price: p2Price,
            extremeTime: cP2.openTime,
            extremeIdx: p2Idx,
            confirmTime: curr.openTime,
            confirmIdx: i,
            status: 'confirmed',
            rule: makeRule('L03-R04', 'Lecture 03 (17:07)', 'Lowest intervening wick locked as Bullish P2 on close > P1.', 'teacher-rule', codebookRules),
            evidence: [toEvidence('Bullish P2', cP2), toEvidence('BOS > P1', curr)],
          });
          events.push({
            id: `${timeframe}-BOS-${curr.openTime}-${sequenceId}`,
            kind: 'BOS',
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bullish',
            label: 'BOS > P1',
            price: p1Price,
            time: curr.openTime,
            candleIdx: i,
            rule: makeRule('L03-R04', 'Lecture 03 (17:07)', 'Body close above P1 locks P2 and starts impulse leg.', 'teacher-rule', codebookRules),
            evidence: [toEvidence('P1', cP1), toEvidence('BOS Close', curr)],
          });
          addBoxPairOnBos('parent', 'bullish', p1Idx, 'P1', p2Idx, 'P2', i, curr, makeRule('L03-R04', 'Lecture 03 / SBT Part 10', 'BOS > P1 reveals QML (P1) & Breaker (P2) boxes.', 'draft', codebookRules));
          continue;
        }

        // Check Bearish BOS: close < P1
        if (cmpBelow(curr.close, p1Price, eq)) {
          const foundP2Idx = findExtremeIndex(closedCandles, p1Idx, i, 'high', settings);
          const cP1 = closedCandles[p1Idx];
          const cP2 = closedCandles[foundP2Idx];
          p2Idx = foundP2Idx;
          p2Price = cP2.high;
          p2ConfirmIdx = i;
          phase = 'SEEK_P3';
          seekingBestExtremeIdx = i;
          activeRt = { direction: 'bearish', anchorExtremeIdx: i, motherIdx: null };
          mssFirstCloseIdx = null;
          altP1Idx = null;
          altP1Price = null;

          points.push({
            id: `${timeframe}-P2-${cP2.openTime}-${sequenceId}`,
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bearish',
            sequenceId,
            pointKey: '2',
            label: '2',
            price: p2Price,
            extremeTime: cP2.openTime,
            extremeIdx: foundP2Idx,
            confirmTime: curr.openTime,
            confirmIdx: i,
            status: 'confirmed',
            rule: makeRule('L03-R04', 'Lecture 03 (17:07)', 'Highest intervening wick confirmed as P2 when candle body closed < P1.', 'teacher-rule', codebookRules),
            evidence: [toEvidence('P1 Low', cP1), toEvidence('P2 High Extreme', cP2), toEvidence('BOS Close < P1', curr)],
          });
          events.push({
            id: `${timeframe}-BOS-${curr.openTime}-${sequenceId}`,
            kind: 'BOS',
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bearish',
            label: 'BOS < P1',
            price: p1Price,
            time: curr.openTime,
            candleIdx: i,
            rule: makeRule('L03-R04', 'Lecture 03 (17:07)', 'Body close below P1 confirms P2 and unlocks QML/Breaker boxes.', 'teacher-rule', codebookRules),
            evidence: [toEvidence('P1', cP1), toEvidence('BOS Close', curr)],
          });
          addBoxPairOnBos('parent', 'bearish', p1Idx, 'P1', foundP2Idx, 'P2', i, curr, makeRule('L03-R04', 'Lecture 03 / SBT Part 10', 'BOS < P1 reveals P1 QML and P2 Breaker boxes.', 'draft', codebookRules));
        }
      }
      continue;
    }

    // Step MSS check helper (shared by SEEK_P3 and CONFIRMED_123!)
    const checkMssOnProtectedP2 = (): boolean => {
      if (p2Price === null || p2Idx === null) return false;
      const isBull = direction === 'bullish';
      const closedBeyond = isBull
        ? cmpBelow(curr.close, p2Price, eq)
        : cmpAbove(curr.close, p2Price, eq);
      const wickBeyond = isBull ? curr.low < p2Price : curr.high > p2Price;

      if (mssFirstCloseIdx === null) {
        if (closedBeyond) {
          mssFirstCloseIdx = i;
        } else if (wickBeyond) {
          events.push({
            id: `${timeframe}-SWEEP-${curr.openTime}`,
            kind: 'SWEEP',
            scope: 'parent',
            sourceTf: timeframe,
            direction,
            label: isBull ? 'Sweep < P2' : 'Sweep > P2',
            price: p2Price,
            time: curr.openTime,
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
        events.push({
          id: `${timeframe}-MSS-${curr.openTime}`,
          kind: 'MSS',
          scope: 'parent',
          sourceTf: timeframe,
          direction: nextDir,
          label: nextDir === 'bearish' ? 'MSS-' : 'MSS+',
          price: p2Price,
          time: curr.openTime,
          candleIdx: i,
          firstCloseTime: firstCloseCandle.openTime,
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
        });

        invalidateBoxesInDirection(
          direction,
          curr,
          i,
          `${nextDir === 'bearish' ? 'MSS-' : 'MSS+'} confirmed on 2nd close past P2`,
        );

        // Anchor the opposing MSS leg cleanly without repainting prior history:
        const mssOriginPeakIdx = findExtremeIndex(
          closedCandles,
          p2Idx,
          i,
          isBull ? 'high' : 'low',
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
        localTracker = null;
        phase = 'BOOTSTRAP';
        bootBullPeakIdx = i;
        bootBearTroughIdx = i;
        bootBullRt = { direction: 'bullish', anchorExtremeIdx: mssOriginPeakIdx, motherIdx: null };
        bootBearRt = { direction: 'bearish', anchorExtremeIdx: mssOriginPeakIdx, motherIdx: null };
        return true;
      }

      // Closed back inside on the 2nd candle -> Failed MSS!
      events.push({
        id: `${timeframe}-FMSS-${curr.openTime}`,
        kind: 'FAILED_MSS',
        scope: 'parent',
        sourceTf: timeframe,
        direction,
        label: 'Failed MSS',
        price: p2Price,
        time: curr.openTime,
        candleIdx: i,
        firstCloseTime: closedCandles[mssFirstCloseIdx].openTime,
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
      mssFirstCloseIdx = null;
      return false;
    };

    if (phase === 'SEEK_P3' && p2ConfirmIdx !== null && p2Idx !== null && p2Price !== null) {
      if (checkMssOnProtectedP2()) continue;

      if (direction === 'bullish') {
        if (
          curr.high >= closedCandles[seekingBestExtremeIdx].high &&
          passesWickFilter(curr, 'upper', settings)
        ) {
          seekingBestExtremeIdx = i;
          activeRt.anchorExtremeIdx = i;
          activeRt.motherIdx = null;
        }
        const trig = stepRetracementTracker(
          closedCandles,
          i,
          activeRt,
          timeframe,
          settings,
          motherCandles,
          codebookRules,
        );
        if (trig && p1Price !== null && closedCandles[seekingBestExtremeIdx].high >= p1Price * 0.9997) {
          const foundP3Idx = findExtremeIndex(
            closedCandles,
            p2ConfirmIdx,
            trig.confirmedIdx,
            'high',
            settings,
          );
          const cP3 = closedCandles[foundP3Idx];
          p3Idx = foundP3Idx;
          p3Price = cP3.high;
          p3ConfirmIdx = i;
          phase = 'CONFIRMED_123';
          pullbackExtremeIdx = i;
          const isDT = isNearDoubleExtreme(p3Price, p1Price);

          points.push({
            id: `${timeframe}-P3-${cP3.openTime}-${sequenceId}`,
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bullish',
            sequenceId,
            pointKey: '3',
            label: isDT ? '3 (DT)' : '3',
            price: p3Price,
            extremeTime: cP3.openTime,
            extremeIdx: foundP3Idx,
            confirmTime: curr.openTime,
            confirmIdx: i,
            status: 'confirmed',
            isDoubleExtreme: isDT,
            doubleExtremeRefPrice: isDT ? p1Price : undefined,
            rule: makeRule(
              trig.ruleId,
              'Lecture 03 (10:25 / 15:25)',
              `Point 3 confirmed via ${trig.ruleLabel}${isDT ? ' (Double Top noted vs P1)' : ''}.`,
              'teacher-rule',
              codebookRules,
            ),
            evidence: [toEvidence('Parent P3 Extreme', cP3), ...trig.evidence],
          });

          // Start Local A-E counter-wave tracking inside the newly started pullback!
          localTracker = createLocalTracker('bearish', sequenceId, foundP3Idx, closedCandles);
          // Process current bar `i` inside local tracker so pullback wave progress starts cleanly
          stepLocalAeTracker(curr, i);
        }
      } else {
        // Bearish SEEK_P3
        if (
          curr.low <= closedCandles[seekingBestExtremeIdx].low &&
          passesWickFilter(curr, 'lower', settings)
        ) {
          seekingBestExtremeIdx = i;
          activeRt.anchorExtremeIdx = i;
          activeRt.motherIdx = null;
        }
        const trig = stepRetracementTracker(
          closedCandles,
          i,
          activeRt,
          timeframe,
          settings,
          motherCandles,
          codebookRules,
        );
        if (trig && p1Price !== null && closedCandles[seekingBestExtremeIdx].low <= p1Price * 1.0003) {
          const foundP3Idx = findExtremeIndex(
            closedCandles,
            p2ConfirmIdx,
            trig.confirmedIdx,
            'low',
            settings,
          );
          const cP3 = closedCandles[foundP3Idx];
          p3Idx = foundP3Idx;
          p3Price = cP3.low;
          p3ConfirmIdx = i;
          phase = 'CONFIRMED_123';
          pullbackExtremeIdx = i;
          const isDB = isNearDoubleExtreme(p3Price, p1Price);

          points.push({
            id: `${timeframe}-P3-${cP3.openTime}-${sequenceId}`,
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bearish',
            sequenceId,
            pointKey: '3',
            label: isDB ? '3 (DB)' : '3',
            price: p3Price,
            extremeTime: cP3.openTime,
            extremeIdx: foundP3Idx,
            confirmTime: curr.openTime,
            confirmIdx: i,
            status: 'confirmed',
            isDoubleExtreme: isDB,
            doubleExtremeRefPrice: isDB ? p1Price : undefined,
            rule: makeRule(
              trig.ruleId,
              'Lecture 03 (10:25 / 15:25)',
              `Point 3 confirmed via ${trig.ruleLabel}${isDB ? ' (Double Bottom noted vs P1)' : ''}.`,
              'teacher-rule',
              codebookRules,
            ),
            evidence: [toEvidence('Parent P3 Extreme', cP3), ...trig.evidence],
          });

          localTracker = createLocalTracker('bullish', sequenceId, foundP3Idx, closedCandles);
          stepLocalAeTracker(curr, i);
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
        if (curr.low <= closedCandles[pullbackExtremeIdx].low) {
          pullbackExtremeIdx = i;
        }
        // Continuation BOS: body close > P3 after P3 pullback -> 3.1 roll on the old P3 wick!
        if (cmpAbove(curr.close, p3Price, eq)) {
          const newP2Idx = findExtremeIndex(closedCandles, p3Idx, i, 'low', settings);
          const oldP3Candle = closedCandles[p3Idx];
          const newP2Candle = closedCandles[newP2Idx];

          rollCount += 1;
          sequenceId += 1;
          const rollKey =
            rollCount === 1 ? '3.1' : rollCount === 2 ? '3.2' : '3.3';
          const rollDisplay =
            rollCount === 1 ? '3·1' : rollCount === 2 ? '3·2' : '3·3';

          // Roll point placed strictly on the OLD P3 wick without mutating the old P3 point!
          points.push({
            id: `${timeframe}-ROLL-${oldP3Candle.openTime}-${sequenceId}`,
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bullish',
            sequenceId,
            pointKey: rollKey,
            label: rollDisplay,
            price: p3Price,
            extremeTime: oldP3Candle.openTime,
            extremeIdx: p3Idx,
            confirmTime: curr.openTime,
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
              toEvidence('Old P3 Wick (3·1 Anchor)', oldP3Candle),
              toEvidence('Continuation BOS Close', curr),
            ],
          });

          points.push({
            id: `${timeframe}-P2-${newP2Candle.openTime}-${sequenceId}`,
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bullish',
            sequenceId,
            pointKey: '2',
            label: '2',
            price: newP2Candle.low,
            extremeTime: newP2Candle.openTime,
            extremeIdx: newP2Idx,
            confirmTime: curr.openTime,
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
            id: `${timeframe}-BOS-${curr.openTime}-${sequenceId}`,
            kind: 'BOS',
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bullish',
            label: `BOS > ${rollCount === 1 ? 'P3' : `3·${rollCount - 1}`}`,
            price: p3Price,
            time: curr.openTime,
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
          p2Price = newP2Candle.low;
          p2ConfirmIdx = i;
          p3Idx = null;
          p3Price = null;
          p3ConfirmIdx = null;
          phase = 'SEEK_P3';
          seekingBestExtremeIdx = i;
          activeRt = { direction: 'bullish', anchorExtremeIdx: i, motherIdx: null };
          mssFirstCloseIdx = null;
          localTracker = null;
        }
      } else {
        // Bearish CONFIRMED_123 continuation BOS < P3
        if (curr.high >= closedCandles[pullbackExtremeIdx].high) {
          pullbackExtremeIdx = i;
        }
        if (cmpBelow(curr.close, p3Price, eq)) {
          const newP2Idx = findExtremeIndex(closedCandles, p3Idx, i, 'high', settings);
          const oldP3Candle = closedCandles[p3Idx];
          const newP2Candle = closedCandles[newP2Idx];

          rollCount += 1;
          sequenceId += 1;
          const rollKey =
            rollCount === 1 ? '3.1' : rollCount === 2 ? '3.2' : '3.3';
          const rollDisplay =
            rollCount === 1 ? '3·1' : rollCount === 2 ? '3·2' : '3·3';

          points.push({
            id: `${timeframe}-ROLL-${oldP3Candle.openTime}-${sequenceId}`,
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bearish',
            sequenceId,
            pointKey: rollKey,
            label: rollDisplay,
            price: p3Price,
            extremeTime: oldP3Candle.openTime,
            extremeIdx: p3Idx,
            confirmTime: curr.openTime,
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
              toEvidence('Old P3 Wick (3·1 Anchor)', oldP3Candle),
              toEvidence('Continuation BOS Close', curr),
            ],
          });

          points.push({
            id: `${timeframe}-P2-${newP2Candle.openTime}-${sequenceId}`,
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bearish',
            sequenceId,
            pointKey: '2',
            label: '2',
            price: newP2Candle.high,
            extremeTime: newP2Candle.openTime,
            extremeIdx: newP2Idx,
            confirmTime: curr.openTime,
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
            id: `${timeframe}-BOS-${curr.openTime}-${sequenceId}`,
            kind: 'BOS',
            scope: 'parent',
            sourceTf: timeframe,
            direction: 'bearish',
            label: `BOS < ${rollCount === 1 ? 'P3' : `3·${rollCount - 1}`}`,
            price: p3Price,
            time: curr.openTime,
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
          p2Price = newP2Candle.high;
          p2ConfirmIdx = i;
          p3Idx = null;
          p3Price = null;
          p3ConfirmIdx = null;
          phase = 'SEEK_P3';
          seekingBestExtremeIdx = i;
          activeRt = { direction: 'bearish', anchorExtremeIdx: i, motherIdx: null };
          mssFirstCloseIdx = null;
          localTracker = null;
        }
      }
    }
  }

  // Emit non-confirming Developing marks (`P3?` or `E?`) from closed candles (or forming preview) without confirming them
  if (phase === 'SEEK_P3' && p2ConfirmIdx !== null) {
    const devIdx = findExtremeIndex(
      closedCandles,
      p2ConfirmIdx,
      closedCandles.length - 1,
      direction === 'bullish' ? 'high' : 'low',
      settings,
    );
    const devCandle = closedCandles[devIdx] ?? formingCandle;
    if (devCandle) {
      const devPrice = direction === 'bullish' ? devCandle.high : devCandle.low;
      points.push({
        id: `${timeframe}-P3-DEV-${devCandle.openTime}-${sequenceId}`,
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

  if (localTracker && localTracker.phase === 'SEEK_E') {
    const lt = localTracker;
    const dIdxVal = lt.dIdx;
    if (dIdxVal !== null) {
      const isBearLocal = lt.direction === 'bearish';
      const eCand = closedCandles[lt.bestExtremeIdx] ?? closedCandles[dIdxVal];
      points.push({
      id: `${timeframe}-L-EDEV-${eCand.openTime}`,
      scope: 'local',
      sourceTf: timeframe,
      direction: lt.direction,
      sequenceId: lt.parentSequenceId,
      pointKey: 'E?',
      label: 'E?',
      price: isBearLocal ? eCand.low : eCand.high,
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
  const failedMss = events.filter((e) => e.kind === 'FAILED_MSS').length;
  const sweeps = events.filter((e) => e.kind === 'SWEEP').length;
  const aePoints = points.filter((p) => p.scope === 'local').length;
  const handoffs = events.filter((e) => e.kind === 'HANDOFF').length;

  return {
    timeframe,
    candleCount: allCandles.length,
    closedCandleCount: closedCandles.length,
    parentDirection: confirmedParentPoints > 0 ? direction : 'neutral',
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
