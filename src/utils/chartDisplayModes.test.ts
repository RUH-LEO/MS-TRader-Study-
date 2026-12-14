import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_APPEARANCE } from '../components/chartAppearance';
import { buildHypotheticalScenarioBars } from '../components/chartMarkRenderer';
import {
  applyDisplayModeToAppearance,
  applyDisplayModeToOverlays,
  classifyMarkForInspector,
  DISPLAY_MODE_CONFIGS,
  getCoreStructureOverlays,
  resolveInitialDisplayMode,
  resolveSelectedMarkAtCutoff,
} from './chartDisplayModes';
import { evaluateSbtStudySignals } from './signalsAndOverlays';
import { DEFAULT_LIVE_STUDY_SETTINGS, evaluateTimeframeStructure } from './structureEngine';
import type {
  LiveCandle,
  LiveOverlayVisibility,
  MotherCandleBox,
  StructurePointMark,
  StudyTradeSignal,
} from '../types/liveMarking';
import type { StudyRule } from '../types/study';

const SAMPLE_RULE: StudyRule = {
  id: 'L03-R01',
  lectureNumber: 3,
  timestamp: '04:12',
  timestampVerified: true,
  title: '2-Candle RT',
  plainMeaning: 'Two closed candles confirm retracement.',
  observableCondition: 'Two closed candles close past the mother candle far wick.',
  invalidation: 'Invalidated by close past near wick tip.',
  evidenceStatus: 'teacher-stated',
  reviewState: 'approved',
  version: 1,
  teacherStatement: 'Two closed candles confirm the retracement.',
  teacherStatementSource: 'verified-quote',
  aiInterpretation: 'Wait for candle close past far line.',
  approvedWording: 'Two closed candles confirm retracement.',
  approvedForCodebook: true,
};

test('New users default to teacher-marking mode with projection off and structured teaching layers', () => {
  assert.equal(resolveInitialDisplayMode(null, false), 'teacher-marking');
  assert.equal(resolveInitialDisplayMode(undefined, false), 'teacher-marking');

  const coreOverlays = getCoreStructureOverlays(['1h', '4h']);
  assert.equal(coreOverlays.step2CheckMode, false);
  assert.equal(coreOverlays.showParent123, true);
  assert.equal(coreOverlays.showQmlBoxes, true);
  assert.equal(coreOverlays.showBreakerBoxes, true);
  assert.equal(coreOverlays.showBos, true);
  assert.equal(coreOverlays.showMss, true);
  assert.equal(coreOverlays.showMotherCandles, false);
  assert.equal(coreOverlays.showHistoricalBoxes, false);
  assert.equal(coreOverlays.showSignals, false);
  assert.equal(coreOverlays.showFibs, false);

  const teacherOverlays = applyDisplayModeToOverlays('teacher-marking', coreOverlays);
  assert.equal(teacherOverlays.showParent123, true);
  assert.equal(teacherOverlays.showLocalAE, true);
  assert.equal(teacherOverlays.showQmlBoxes, true);
  assert.equal(teacherOverlays.showBreakerBoxes, true);
  assert.equal(teacherOverlays.showMotherCandles, true);
  assert.equal(teacherOverlays.showCrossTfOverlays, true);
  assert.equal(teacherOverlays.showHistoricalBoxes, false);
  assert.equal(teacherOverlays.showSignals, false);
  assert.equal(teacherOverlays.showFibs, false);

  const teacherAppearance = applyDisplayModeToAppearance('teacher-marking', DEFAULT_APPEARANCE);
  assert.equal(teacherAppearance.layers.fvg.visible, false);
  assert.equal(teacherAppearance.layers.doubleReturn.visible, true);
  assert.equal(teacherAppearance.layers.parent.visible, true);
});

test('Returning users with legacy saved overlays keep full-research mode and do not lose explicit display mode', () => {
  assert.equal(resolveInitialDisplayMode(null, true), 'full-research');
  assert.equal(resolveInitialDisplayMode('teacher-marking', true), 'teacher-marking');
  assert.equal(resolveInitialDisplayMode('clean-chart', false), 'clean-chart');
});

test('All 5 display modes configure overlays & appearance deterministically while preserving crossTfSources', () => {
  const base: LiveOverlayVisibility = {
    ...getCoreStructureOverlays(['1h', '4h', '1d']),
    step2CheckMode: true,
  };
  assert.equal(DISPLAY_MODE_CONFIGS.length, 5);

  const clean = applyDisplayModeToOverlays('clean-chart', base);
  assert.equal(clean.showParent123, false);
  assert.equal(clean.showSignals, false);
  assert.deepEqual(clean.crossTfSources, ['1h', '4h', '1d']);

  const teacher = applyDisplayModeToOverlays('teacher-marking', base);
  assert.equal(teacher.showMotherCandles, true);
  assert.equal(teacher.showLocalAE, true);
  assert.equal(teacher.showCrossTfOverlays, true);
  assert.equal(teacher.showSignals, false);

  const setup = applyDisplayModeToOverlays('setup-analysis', base);
  assert.equal(setup.showSignals, true);
  assert.equal(setup.showFibs, true);
  assert.equal(setup.showHistoricalBoxes, false);

  const research = applyDisplayModeToOverlays('full-research', base);
  assert.equal(research.showHistoricalBoxes, true);
  assert.equal(research.showMotherCandles, true);
  assert.equal(research.showSignals, true);
  assert.equal(research.showFibs, true);
});

test('classifyMarkForInspector separates CONFIRMED, DRAFT, and UNRESOLVED and omits fabricated timestamps', () => {
  const confirmedPoint: StructurePointMark = {
    id: 'pt-1',
    scope: 'parent',
    sourceTf: '15m',
    direction: 'bullish',
    sequenceId: 1,
    pointKey: '1',
    label: '1',
    price: 50000,
    extremeTime: 1_700_000_000_000,
    extremeIdx: 4,
    confirmTime: 1_700_001_800_000,
    confirmIdx: 6,
    status: 'confirmed',
    rule: {
      ruleId: 'L03-R01',
      lecture: 'L03',
      summary: 'Closed 2-candle confirmation',
      kind: 'teacher-rule',
      grade: 'TQ',
    },
    evidence: [],
  };
  const classifiedPoint = classifyMarkForInspector({ kind: 'point', item: confirmedPoint }, [SAMPLE_RULE]);
  assert.equal(classifiedPoint.evidenceBadge, 'CONFIRMED');
  assert.equal(classifiedPoint.groundedLectureRef, 'L03-R01 · Lecture 03 (04:12)');

  const unresolvedMother: MotherCandleBox = {
    id: 'mc-1',
    sourceTf: '1h',
    direction: 'bullish',
    openTime: 1_700_000_000_000,
    candleIdx: 8,
    openPrice: 50896,
    highPrice: 51100,
    lowPrice: 49025,
    cancelBoundaryPrice: 50896,
    qualifyBoundaryPrice: 49025,
    status: 'unresolved',
    unresolvedSubcase: 'a',
    unresolvedReadings: ['Open reading', 'Tip reading'],
    rule: {
      ruleId: 'L03-R05-UNRESOLVED',
      lecture: 'L03',
      summary: 'Unresolved subcase a',
      kind: 'unresolved',
    },
    evidence: [],
  };
  const classifiedMother = classifyMarkForInspector({ kind: 'mother', item: unresolvedMother }, [SAMPLE_RULE]);
  assert.equal(classifiedMother.evidenceBadge, 'UNRESOLVED');
  assert.equal(classifiedMother.groundedLectureRef, null);
  assert.equal(classifiedMother.incompleteConditions.length, 2);

  const provisionalSignal: StudyTradeSignal = {
    id: 'sig-m2',
    model: 'M2',
    modelTitle: 'Model 2',
    direction: 'long',
    timeframe: '1h',
    htfContextTf: '4h',
    time: 1_700_000_000_000,
    candleIdx: 12,
    entryPrice: 48846,
    entryZone: [48800, 48900],
    stopLoss: 48062,
    tp1: 50896,
    tp1Label: 'H1 QML',
    tp2: Number.NaN,
    tp2Label: 'TP2 pending',
    riskReward: 2.61,
    approvalStatus: 'provisional',
    newsCaution: false,
    rule: {
      ruleId: 'M2-PROVISIONAL',
      lecture: 'Model 2',
      summary: 'Provisional M2 setup',
      kind: 'draft',
    },
    evidence: [],
    notes: 'Study draft',
  };
  const classifiedSig = classifyMarkForInspector({ kind: 'signal', item: provisionalSignal }, [SAMPLE_RULE]);
  assert.equal(classifiedSig.evidenceBadge, 'DRAFT');
  assert.equal(classifiedSig.groundedLectureRef, null);
  assert.ok(classifiedSig.incompleteConditions.some((c) => c.includes('Provisional')));
  assert.ok(classifiedSig.incompleteConditions.some((c) => c.includes('TP2 pending')));

  const classifiedFvg = classifyMarkForInspector(
    {
      kind: 'fvg',
      item: {
        id: 'fvg-1h-1',
        sourceTf: '1h',
        direction: 'bullish',
        top: 50500,
        bottom: 50100,
        startTime: 1_700_000_000_000,
        leftCandleTime: 1_700_000_000_000,
        middleCandleTime: 1_700_003_600_000,
        rightCandleTime: 1_700_007_200_000,
        revealTime: 1_700_010_800_000,
        revealIdx: 5,
        endTime: null,
        endIdx: null,
        status: 'tested',
        touchedAt: 1_700_014_400_000,
        rule: {
          ruleId: 'L03-R01',
          lecture: 'L03',
          summary: 'Outer-wick FVG confirmed on 3rd candle close',
          kind: 'teacher-rule',
        },
        evidence: [],
      },
    },
    [SAMPLE_RULE],
  );
  assert.equal(classifiedFvg.evidenceBadge, 'CONFIRMED');
  assert.equal(classifiedFvg.validityStatus, 'Active · tested');
  assert.match(classifiedFvg.exactBounds, /50,100\.00 – 50,500\.00/);
});

test('Hypothetical projection bars remain strictly isolated from structureEngine and signal evaluation', () => {
  const closedCandles: LiveCandle[] = Array.from({ length: 12 }, (_, idx) => ({
    openTime: 1_700_000_000_000 + idx * 900_000,
    closeTime: 1_700_000_899_999 + idx * 900_000,
    open: 100 + idx,
    high: 103 + idx,
    low: 99 + idx,
    close: 102 + idx,
    volume: 500,
    trades: 10,
    isClosed: true,
  }));

  const structBefore = evaluateTimeframeStructure(closedCandles, '15m', DEFAULT_LIVE_STUDY_SETTINGS, []);
  const sigBefore = evaluateSbtStudySignals({
    primaryTf: '15m',
    instrument: 'BTC',
    candles: closedCandles,
    structuresByTf: { '15m': structBefore },
    settings: DEFAULT_LIVE_STUDY_SETTINGS,
  });

  const hypoBars = buildHypotheticalScenarioBars(
    [
      { bar: 0, price: 113 },
      { bar: 5, price: 118 },
      { bar: 10, price: 124 },
    ],
    4,
  );
  assert.equal(hypoBars.length, 10);
  // Confirm every hypothetical bar has distinct OHLC candle geometry (not a flat line)
  assert.ok(hypoBars.every((b) => b.high > b.low && Math.abs(b.close - b.open) > 0));

  // Real structure and signal counts remain identical before/after generating visual projection bars
  const structAfter = evaluateTimeframeStructure(closedCandles, '15m', DEFAULT_LIVE_STUDY_SETTINGS, []);
  const sigAfter = evaluateSbtStudySignals({
    primaryTf: '15m',
    instrument: 'BTC',
    candles: closedCandles,
    structuresByTf: { '15m': structAfter },
    settings: DEFAULT_LIVE_STUDY_SETTINGS,
  });
  assert.deepEqual(structBefore.counts, structAfter.counts);
  assert.deepEqual(sigBefore, sigAfter);
});

test('resolveSelectedMarkAtCutoff tracks live/replay status transitions without stale future fields', () => {
  const mk = (idx: number, open: number, high: number, low: number, close: number): LiveCandle => ({
    openTime: 1_700_000_000_000 + idx * 900_000,
    closeTime: 1_700_000_899_999 + idx * 900_000,
    open,
    high,
    low,
    close,
    volume: 100,
    trades: 5,
    isClosed: true,
  });
  // Form bullish P1=105, P2=95, P3=112, then touch QML (105..100?) wait: let's build bearish P1->P2->P3 or bullish QML:
  const bars = [
    mk(0, 96, 105, 95.5, 104), // P1 high=105
    mk(1, 104, 104.2, 98, 99),
    mk(2, 99, 99.5, 95, 96), // confirms P1=105
    mk(3, 96, 108, 95.8, 107), // locks P2=95 & breaks P1=105 (bullish QML? No, P1 is high -> BRK at P2)
    mk(4, 107, 112, 106.5, 111.5),
    mk(5, 111.5, 111.8, 105.8, 106), // confirms P3=112
    mk(6, 106, 107, 96.5, 101), // touches P2 BRK (95..96) -> no touch yet
    mk(7, 101, 102, 95.6, 98), // touches P2 BRK -> tested!
    mk(8, 98, 99, 93, 94), // closes strictly below P2 BRK -> historical/retired!
  ];
  const atReveal = evaluateTimeframeStructure(bars.slice(0, 6), '15m', DEFAULT_LIVE_STUDY_SETTINGS);
  const atTouch = evaluateTimeframeStructure(bars.slice(0, 8), '15m', DEFAULT_LIVE_STUDY_SETTINGS);
  const atRetire = evaluateTimeframeStructure(bars, '15m', DEFAULT_LIVE_STUDY_SETTINGS);

  const brkAtRetire = atRetire.boxes.find((b) => b.kind === 'BRK' && b.scope === 'parent');
  assert.ok(brkAtRetire);
  assert.equal(brkAtRetire.status, 'historical');
  assert.ok(brkAtRetire.invalidatedAt != null);

  // Scrubbing backward to touch cutoff MUST replace retired snapshot with tested snapshot (no future invalidatedAt)
  const syncedTouch = resolveSelectedMarkAtCutoff({ kind: 'box', item: brkAtRetire }, atTouch, []);
  assert.equal(syncedTouch?.kind, 'box');
  if (syncedTouch?.kind === 'box') {
    assert.equal(syncedTouch.item.status, 'tested');
    assert.equal(syncedTouch.item.invalidatedAt, undefined);
    assert.ok(syncedTouch.item.touchedAt != null);
  }

  // Scrubbing backward before touch MUST revert to active with no touchedAt
  const syncedReveal = resolveSelectedMarkAtCutoff({ kind: 'box', item: brkAtRetire }, atReveal, []);
  assert.equal(syncedReveal?.kind, 'box');
  if (syncedReveal?.kind === 'box') {
    assert.equal(syncedReveal.item.status, 'active');
    assert.equal(syncedReveal.item.touchedAt, undefined);
  }

  // Scrubbing before creation clears selection to null
  const beforeReveal = evaluateTimeframeStructure(bars.slice(0, 2), '15m', DEFAULT_LIVE_STUDY_SETTINGS);
  assert.equal(resolveSelectedMarkAtCutoff({ kind: 'box', item: brkAtRetire }, beforeReveal, []), null);
});

