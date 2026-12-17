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
  resolveEffectiveOverlayStates,
  resolveInitialDisplayMode,
  resolveSelectedMarkAtCutoff,
  resolveSelectedMarkFromSourcesAtCutoff,
  selectContextScenario,
} from './chartDisplayModes';
import { evaluateSbtStudySignals } from './signalsAndOverlays';
import { DEFAULT_LIVE_STUDY_SETTINGS, evaluateTimeframeStructure } from './structureEngine';
import type {
  AutoFib,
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
  const fromH1 = { ...brkAtRetire, sourceTf: '1h' as const };
  const h1Cutoff = { ...atTouch, boxes: atTouch.boxes.map(b => ({...b, sourceTf: '1h' as const })) };
  const selected = resolveSelectedMarkFromSourcesAtCutoff({kind:'box', item:fromH1}, {'15m':atRetire, '1h':h1Cutoff}, {});
  assert.equal(selected?.kind, 'box');
  if (selected?.kind === 'box') {
    assert.equal(selected.item.sourceTf, '1h');
    assert.equal(selected.item.status, 'tested');
    assert.equal(selected.item.invalidatedAt, undefined);
  }
  assert.equal(resolveSelectedMarkFromSourcesAtCutoff({kind:'box', item:fromH1}, {'15m':atRetire, '1h':beforeReveal}, {}), null);
  assert.equal(resolveSelectedMarkFromSourcesAtCutoff({kind:'box', item:fromH1}, {'15m':atRetire}, {}), null);
});

test('resolveEffectiveOverlayStates resolves off, hidden by Layers, waiting for anchors, and enabled across timeframe switches (1h -> 15m -> 1m)', () => {
  const baseOverlays = applyDisplayModeToOverlays('setup-analysis', getCoreStructureOverlays(['1h', '4h']));
  const baseAppearance = applyDisplayModeToAppearance('setup-analysis', DEFAULT_APPEARANCE);

  const sampleFib = (tf: '1h' | '15m' | '1m'): AutoFib => ({
    id: `fib-${tf}`,
    kind: 'FIB-02',
    scope: 'parent',
    sourceTf: tf,
    direction: 'bullish',
    status: 'confirmed',
    historical: false,
    triggerTime: 1_000,
    confirmedTime: 2_000,
    anchors: [
      { price: 100, time: 1_000 },
      { price: 120, time: 2_000 },
    ],
    levels: [
      { ratio: 0.5, price: 110 },
      { ratio: 0.618, price: 107.64 },
    ],
  });

  const samplePlan = (tf: '1h' | '15m' | '1m', extra?: Partial<StudyTradeSignal>): StudyTradeSignal => ({
    id: `plan-${tf}`,
    model: 'M2',
    modelTitle: 'Model 2',
    direction: 'long',
    timeframe: tf,
    htfContextTf: '4h',
    time: 2_000,
    candleIdx: 4,
    triggerCandleTime: 1_500,
    triggerConfirmedAt: 2_000,
    entryPrice: 105,
    entryZone: [103, 106],
    stopLoss: 99,
    tp1: 125,
    tp1Label: 'TP1',
    tp2: NaN,
    tp2Label: 'TP2 pending',
    riskReward: 3.33,
    planStatus: tf === '1h' ? 'watch' : undefined,
    newsCaution: false,
    rule: { ruleId: 'SBT-M2', lecture: 'L07', summary: 'M2', kind: 'draft' },
    evidence: [],
    notes: 'Effective state test',
    ...extra,
  });

  // 1. Both ON with active 1h Fib + 1h Watch plan -> 'enabled'
  const s1h = { ...evaluateTimeframeStructure([], '1h'), autoFibs: [sampleFib('1h')] };
  const on1h = resolveEffectiveOverlayStates({
    overlays: baseOverlays,
    appearance: baseAppearance,
    timeframe: '1h',
    structure: s1h,
    cutoff: 5_000,
    lastCandleCloseTime: 5_000,
    freshPlan: samplePlan('1h'),
  });
  assert.equal(on1h.autoFib.status, 'enabled');
  assert.equal(on1h.autoFib.label, 'enabled');
  assert.equal(on1h.entrySlTp.status, 'enabled');
  assert.match(on1h.entrySlTp.detail, /Watch/);

  const onlyTp2 = {
    ...baseAppearance,
    layers: {
      ...baseAppearance.layers,
      entry: { ...baseAppearance.layers.entry, visible: false },
      sl: { ...baseAppearance.layers.sl, visible: false },
      tp1: { ...baseAppearance.layers.tp1, visible: false },
      tp2: { ...baseAppearance.layers.tp2, visible: true, sources: ['1h' as const] },
    },
  };
  const effective = (extra: Partial<Parameters<typeof resolveEffectiveOverlayStates>[0]>) =>
    resolveEffectiveOverlayStates({
      overlays: baseOverlays, appearance: onlyTp2, timeframe: '1h', structure: s1h,
      cutoff: 5_000, lastCandleCloseTime: 4_999, freshPlan: samplePlan('1h'), ...extra,
    });
  assert.equal(effective({}).entrySlTp.status, 'waiting-for-anchors');
  assert.equal(effective({ freshPlan: samplePlan('1h', { tp2: 140 }) }).entrySlTp.status, 'enabled');
  assert.equal(effective({ freshPlan: samplePlan('1h', { tp2: 110 }) }).entrySlTp.status, 'waiting-for-anchors');
  assert.equal(effective({
    appearance: { ...baseAppearance, fibExtend: false },
    viewport: { firstOpen: 3_000, lastClose: 4_999, atLatest: true },
  }).autoFib.status, 'outside-viewport');
  assert.equal(effective({
    appearance: { ...baseAppearance, fibExtend: true },
    viewport: { firstOpen: 3_000, lastClose: 4_999, atLatest: true },
  }).autoFib.status, 'enabled');
  assert.equal(effective({
    viewport: { firstOpen: 0, lastClose: 1_499, atLatest: false },
  }).autoFib.status, 'outside-viewport');

  // 2. Switch 1h -> 15m when 15m is removed from Layers sources -> 'hidden by Layers'
  const hidden15mAppearance = {
    ...baseAppearance,
    layers: {
      ...baseAppearance.layers,
      fib: {
        ...baseAppearance.layers.fib,
        sources: baseAppearance.layers.fib.sources.filter((tf) => tf !== '15m'),
      },
      signals: {
        ...baseAppearance.layers.signals,
        sources: baseAppearance.layers.signals.sources.filter((tf) => tf !== '15m'),
      },
    },
  };
  const s15m = { ...evaluateTimeframeStructure([], '15m'), autoFibs: [sampleFib('15m')] };
  const hidden15m = resolveEffectiveOverlayStates({
    overlays: baseOverlays,
    appearance: hidden15mAppearance,
    timeframe: '15m',
    structure: s15m,
    cutoff: 5_000,
    lastCandleCloseTime: 5_000,
    freshPlan: samplePlan('15m'),
  });
  assert.equal(hidden15m.autoFib.status, 'hidden-by-layers');
  assert.equal(hidden15m.autoFib.label, 'hidden by Layers');
  assert.equal(hidden15m.entrySlTp.status, 'hidden-by-layers');
  assert.equal(hidden15m.entrySlTp.label, 'hidden by Layers');

  // 3. Also hidden by Layers when all entry/sl/tp1/tp2 line layers are off or fibKinds is empty or step2CheckMode is ON
  const emptySubLayersAppearance = {
    ...baseAppearance,
    fibKinds: [],
    layers: {
      ...baseAppearance.layers,
      entry: { ...baseAppearance.layers.entry, visible: false },
      sl: { ...baseAppearance.layers.sl, visible: false },
      tp1: { ...baseAppearance.layers.tp1, visible: false },
      tp2: { ...baseAppearance.layers.tp2, visible: false },
    },
  };
  const hiddenSub = resolveEffectiveOverlayStates({
    overlays: baseOverlays,
    appearance: emptySubLayersAppearance,
    timeframe: '15m',
    structure: s15m,
    cutoff: 5_000,
    lastCandleCloseTime: 5_000,
    freshPlan: samplePlan('15m'),
  });
  assert.equal(hiddenSub.autoFib.label, 'hidden by Layers');
  assert.equal(hiddenSub.entrySlTp.label, 'hidden by Layers');

  const checkMode = resolveEffectiveOverlayStates({
    overlays: { ...baseOverlays, step2CheckMode: true },
    appearance: baseAppearance,
    timeframe: '15m',
    structure: s15m,
    cutoff: 5_000,
    lastCandleCloseTime: 5_000,
    freshPlan: samplePlan('15m'),
  });
  assert.equal(checkMode.autoFib.label, 'hidden by Layers');
  assert.equal(checkMode.entrySlTp.label, 'hidden by Layers');

  // 4. No Fib anchors and no fresh model are independent conditions.
  const s1m = evaluateTimeframeStructure([], '1m');
  const waiting1m = resolveEffectiveOverlayStates({
    overlays: baseOverlays,
    appearance: baseAppearance,
    timeframe: '1m',
    structure: s1m,
    cutoff: 5_000,
    lastCandleCloseTime: 5_000,
    freshPlan: null,
  });
  assert.equal(waiting1m.autoFib.status, 'waiting-for-anchors');
  assert.equal(waiting1m.autoFib.label, 'waiting for anchors');
  assert.equal(waiting1m.entrySlTp.status, 'no-trigger');
  assert.equal(waiting1m.entrySlTp.label, 'no current trigger');
  const late = effective({appearance: baseAppearance, missingClose: 'Waiting for the 1h close'});
  assert.equal(late.entrySlTp.status, 'waiting-for-close');
  assert.equal(late.entrySlTp.detail, 'Waiting for the 1h close');
  const anchored = effective({appearance:baseAppearance, freshPlan:null});
  assert.equal(anchored.autoFib.status, 'enabled');
  assert.equal(anchored.entrySlTp.status, 'no-trigger');
  assert.equal(effective({freshPlan:samplePlan('1h', {lifecycleState:'waiting-next-open'})}).entrySlTp.label, 'waiting next open');

  // 5. Turned OFF in Mode bar -> 'off'
  const offState = resolveEffectiveOverlayStates({
    overlays: { ...baseOverlays, showFibs: false, showSignals: false },
    appearance: baseAppearance,
    timeframe: '1m',
    structure: s1m,
    cutoff: 5_000,
    lastCandleCloseTime: 5_000,
    freshPlan: null,
  });
  assert.equal(offState.autoFib.status, 'off');
  assert.equal(offState.entrySlTp.status, 'off');
});

test('selectContextScenario returns a matching zone only when a 10-bar projection is visible without an eligible setup', () => {
  const bullishBreaker = {
    id: 'brk-bull',
    kind: 'BRK' as const,
    scope: 'parent' as const,
    sourceTf: '5m' as const,
    direction: 'bullish' as const,
    status: 'active' as const,
    bottom: 47410,
    top: 47503,
    sourcePointLabel: 'P2',
    sourceCandleTime: 1000,
    sourceCandleIdx: 1,
    revealTime: 2000,
    revealIdx: 2,
    endTime: 3000,
    endIdx: 3,
    rule: { ruleId: 'SBT-BRK', lecture: 'L05', summary: 'BRK', kind: 'teacher-rule' as const },
    evidence: [],
  };
  const bearishQml = {
    ...bullishBreaker,
    id: 'qml-bear',
    kind: 'QML' as const,
    direction: 'bearish' as const,
    bottom: 47737,
    top: 47753,
  };

  // Matching parentDirection without eligible plan -> selects zone scenario
  assert.equal(selectContextScenario({
    showProjection: true, atLatest: false, currentPlan: undefined, contextAreas: [bullishBreaker],
  }), undefined);
  assert.equal(
    selectContextScenario({
      atLatest: true,
      showProjection: true,
      currentPlan: null,
      contextAreas: [bullishBreaker],
      parentDirection: 'bullish',
      lastPrice: 47600,
    })?.id,
    'brk-bull',
  );

  // Empty contextAreas or opposite-direction-only zones -> undefined (no 10-bar scenario drawn)
  assert.equal(
    selectContextScenario({
      atLatest: true,
      showProjection: true,
      currentPlan: null,
      contextAreas: [],
      parentDirection: 'bearish',
      lastPrice: 47600,
    }),
    undefined,
  );
  assert.equal(
    selectContextScenario({
      atLatest: true,
      showProjection: true,
      currentPlan: null,
      contextAreas: [bullishBreaker],
      parentDirection: 'bearish',
      lastPrice: 47600,
    }),
    undefined,
  );

  // When an eligible plan with finite TP1 exists or showProjection is off -> undefined
  assert.equal(
    selectContextScenario({
      atLatest: true,
      showProjection: false,
      currentPlan: null,
      contextAreas: [bearishQml],
      parentDirection: 'bearish',
      lastPrice: 47600,
    }),
    undefined,
  );
  assert.equal(
    selectContextScenario({
      atLatest: true,
      showProjection: true,
      currentPlan: {
        id: 'sig-1',
        model: 'M7',
        modelTitle: 'Model 7',
        direction: 'long',
        timeframe: '1h',
        htfContextTf: '4h',
        time: 2000,
        candleIdx: 4,
        entryPrice: 46684,
        entryZone: [46600, 46700],
        stopLoss: 45652,
        tp1: 51039,
        tp1Label: 'TP1',
        tp2: NaN,
        tp2Label: 'TP2 pending',
        riskReward: 4.22,
        newsCaution: false,
        rule: { ruleId: 'SBT-M7', lecture: 'L12', summary: 'M7', kind: 'draft' },
        evidence: [],
        notes: 'M7',
      },
      contextAreas: [bullishBreaker],
      parentDirection: 'bullish',
      lastPrice: 47600,
    }),
    undefined,
  );
});

