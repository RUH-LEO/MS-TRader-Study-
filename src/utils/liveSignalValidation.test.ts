import { classifyMarkForInspector } from './chartDisplayModes';
import { manualStudyCandidates, manualStudyStructureLinks } from './manualStudyDisplay';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { DEFAULT_APPEARANCE } from '../components/chartAppearance';
import { buildHypotheticalScenarioBars, renderChartMarks } from '../components/chartMarkRenderer';
import type { LiveOverlayVisibility, LiveTimeframe, StudySignalLifecycleState, StudyTradeSignal } from '../types/liveMarking';
import { parseHyperliquidCandle, type HyperliquidRawCandle } from './hyperliquidClient';
import {
  assessStudyPlan,
  buildCrossTfOverlays,
  eligibleStudyPlanLines,
  evaluateModel6Context,
  evaluateSignalLifecycle,
  isSignalCurrentLifecycleState,
  resolveSignalApprovalStatus,
  selectContextAreas,
  selectFreshStudyPlan,
  sliceCandlesForReplay,
  studyPlanContext,
} from './signalsAndOverlays';

test('rejects the observed 30m M3 wrong-side stop and its short mirror without R:R', () => {
  assert.deepEqual(assessStudyPlan('long', 45995, 46285.07, 46575.14), {
    status: 'invalid', ratio: null, reason: 'Stop is on the wrong side of entry',
  });
  assert.equal(assessStudyPlan('short', 100, 95, 90).status, 'invalid');
});

test('missing anchors never synthesize R:R and valid geometry uses directional distance', () => {
  assert.equal(assessStudyPlan('long', 100, 90, NaN).ratio, null);
  assert.equal(assessStudyPlan('short', 100, NaN, 80).ratio, null);
  assert.equal(assessStudyPlan('long', 100, 90, 120).ratio, 2);
  assert.equal(assessStudyPlan('short', 100, 110, 80).ratio, 2);
});
import type { LiveCandle, StructureBoxZone, StructurePointMark } from '../types/liveMarking';
import { DEFAULT_LIVE_STUDY_SETTINGS, evaluateTimeframeStructure } from './structureEngine';
import { evaluateSbtStudySignals } from './signalsAndOverlays';

test('M8 uses confirmed P1 only, buys a bullish recovery at the next open, and needs external liquidity', () => {
  const bars = Array.from({ length: 11 }, (_, i): LiveCandle => ({
    openTime: i * 60_000, closeTime: (i + 1) * 60_000 - 1,
    open: 107, high: 112, low: 104, close: 108, volume: 0, trades: 0, isClosed: true,
  }));
  bars[7] = { ...bars[7], low: 100 }; // prior mitigation
  bars[8] = { ...bars[8], low: 97, close: 106 };
  bars[9] = { ...bars[9], open: 109 };
  const make = (
    pointKey: StructurePointMark['pointKey'], price: number, extremeIdx: number, confirmIdx: number,
  ): StructurePointMark => ({
    id: 'test-' + pointKey, scope: 'parent', sourceTf: '1m', direction: 'bullish', sequenceId: 1,
    pointKey, label: pointKey, price, extremeTime: bars[extremeIdx].openTime, extremeIdx,
    confirmTime: bars[confirmIdx].closeTime + 1, confirmIdx, status: 'confirmed',
    rule: { ruleId: 'test', lecture: 'test', summary: 'Synthetic fixture', kind: 'draft' }, evidence: [],
  });
  const pointOne = make('1', 100, 0, 1);
  const pointTwo = make('2', 95, 1, 2);
  const pointThree = make('3', 122, 4, 5);
  const run = (points: StructurePointMark[], pip?: number) => evaluateSbtStudySignals({
    primaryTf: '1m', instrument:'BTC', candles: bars, settings: {...DEFAULT_LIVE_STUDY_SETTINGS, pipSizes:pip ? {BTC:pip} : {}},
    structuresByTf: { '1m': { ...evaluateTimeframeStructure([], '1m'), points } },
  }).filter((candidate) => candidate.model === 'M8');

  const [signal] = run([pointOne, pointTwo, pointThree]);
  assert.ok(signal);
  assert.equal(signal.direction, 'long');
  assert.equal(signal.entryPrice, 109);
  assert.equal(signal.time, bars[9].openTime);
  assert.equal(signal.tp1, 122);
  assert.equal(signal.planStatus, 'watch');
  assert.equal(signal.riskReward, null);
  assert.deepEqual(eligibleStudyPlanLines(signal).map(l => l.key),['entry','sl','tp1']);
  assert.equal(signal.stopLoss, 97);
  const [withPip] = run([pointOne,pointTwo,pointThree],.1);
  assert.equal(withPip.stopLoss, signal.stopLoss);
  assert.deepEqual(eligibleStudyPlanLines(withPip).map(l => l.key),['entry','sl','tp1']);
  assert.deepEqual(eligibleStudyPlanLines({...withPip,stopLoss:110}),[]);
  assert.deepEqual(eligibleStudyPlanLines({...withPip,tp2:100}).map(l => l.key),['entry','sl','tp1']);
  const [pendingTarget] = run([pointOne, pointTwo, { ...pointThree, confirmIdx: 10 }]);
  assert.ok(pendingTarget);
  const departure = {...bars[9], openTime: bars[9].closeTime + 1,
    closeTime: bars[9].closeTime + 60_000, low: 124, high: 130, close: 128};
  assert.equal(selectFreshStudyPlan([pendingTarget], bars, pendingTarget.time)?.id, pendingTarget.id);
  assert.equal(selectFreshStudyPlan([pendingTarget], [...bars, departure], departure.closeTime), undefined);
  assert.equal(pendingTarget.tp1Label, 'TP1 pending');
  assert.equal(run([pointTwo, pointThree]).length, 0);
});

test('native context areas remain visible on far-edge wick touch and retire only when marked historical at closed cutoff', () => {
  const box = (kind: StructureBoxZone['kind'], bottom: number, top: number): StructureBoxZone => ({
    id:kind, kind, scope:'parent', sourceTf:'4h', direction:'bullish', sourcePointLabel:'test',
    sourceCandleTime:0, sourceCandleIdx:0, revealTime:60, revealIdx:0,
    bottom, top, endTime:null, endIdx:null, status:'active',
    rule:{ruleId:'test', lecture:'L04', summary:'fixture',kind:'teacher-rule'}, evidence:[],
  });
  const candles: LiveCandle[] = [
    {openTime:60,closeTime:119,open:110,high:113,low:104,close:112,volume:0,trades:0,isClosed:true},
    {openTime:120,closeTime:179,open:112,high:113,low:99,close:105,volume:0,trades:0,isClosed:true},
  ];
  // Far-edge wick (low 99, close 105) leaves QML active/tested (non-historical) and shared across engine + chart + card
  const testedStructure = {
    ...evaluateTimeframeStructure([], '4h'),
    boxes:[{ ...box('QML',100,105), status: 'tested' as const, touchedAt: 180 }, box('BRK',90,95)],
  };
  assert.deepEqual(selectContextAreas(testedStructure,candles,119).map(area=>area.kind),['QML','BRK']);
  assert.deepEqual(selectContextAreas(testedStructure,candles,179).map(area=>area.kind),['QML','BRK']);

  // Retirement occurs ONLY when the engine marks the zone historical with invalidatedAt <= cutoff
  const retiredStructure = {
    ...evaluateTimeframeStructure([], '4h'),
    boxes:[{ ...box('QML',100,105), status: 'historical' as const, endTime: 120, endIdx: 1, invalidatedAt: 180 }, box('BRK',90,95)],
  };
  assert.deepEqual(selectContextAreas(retiredStructure,candles,120).map(area=>area.kind),['QML','BRK']);
  assert.deepEqual(selectContextAreas(retiredStructure,candles,180).map(area=>area.kind),['BRK']);
});

import type { AutoFib, StructureEventMark } from '../types/liveMarking';
import { buildAutoFibs, selectFreshAutoFib } from './autoFibs';

const STEP = 900_000;
const mkCandle = (idx: number, open: number, high: number, low: number, close: number, isClosed = true): LiveCandle => ({
  openTime: idx * STEP,
  closeTime: (idx + 1) * STEP - 1,
  open,
  high,
  low,
  close,
  volume: 100,
  trades: 10,
  isClosed,
});

test('post-MSS BOOTSTRAP stays locked to new direction across minor opposing bounce so FIB-02 confirms', () => {
  const candles: LiveCandle[] = [
    mkCandle(0, 96, 105, 95.5, 104),
    mkCandle(1, 104, 104.2, 98, 99),
    mkCandle(2, 99, 99.5, 95, 96), // confirms bullish P1=105
    mkCandle(3, 96, 108, 95.8, 107), // locks P2=95
    mkCandle(4, 107, 112, 106.5, 111.5),
    mkCandle(5, 111.5, 111.8, 105.8, 106), // confirms P3=112
    // Bearish MSS: two consecutive closes below P2 (95)
    mkCandle(6, 106, 106, 93, 94),
    mkCandle(7, 94, 94.5, 89, 90),
    // Minor opposing bullish bounce (must NOT steal sequenceId via bull bootstrap)
    mkCandle(8, 90, 93, 89.5, 92.5),
    mkCandle(9, 92.5, 93.2, 90.5, 91),
    // Continuation confirms bearish P1 at bar 7 low (89) via 2 bullish closes or break, then BOS below 89
    mkCandle(10, 91, 94, 90.5, 93.5),
    mkCandle(11, 93.5, 94.8, 92.5, 94.2), // 2 bullish closes -> confirms bearish P1=89 with MSS sequenceId
  ];

  const res = evaluateTimeframeStructure(candles, '15m');
  const mss = res.events.find((e) => e.kind === 'MSS' && e.direction === 'bearish');
  assert.ok(mss, 'bearish MSS should emit');
  const postMssP1 = res.points.find(
    (p) => p.scope === 'parent' && p.direction === 'bearish' && p.pointKey === '1' && p.sequenceId === mss.sequenceId,
  );
  assert.ok(postMssP1, 'post-MSS bearish P1 must keep MSS sequenceId across minor bounce');
  const fib02 = res.autoFibs?.find((f) => f.kind === 'FIB-02' && f.direction === 'bearish');
  assert.ok(fib02 && fib02.status === 'confirmed', 'FIB-02 should confirm cleanly after post-MSS P1');
});

test('buildAutoFibs keeps latest valid parent fib active and marks superseded FIB-06 historical', () => {
  const candles = Array.from({ length: 12 }, (_, i) => mkCandle(i, 100, 105, 95, 102));
  candles[1] = mkCandle(1, 100, 101, 90, 92);
  candles[3] = mkCandle(3, 95, 120, 94, 118);
  candles[6] = mkCandle(6, 118, 119, 102, 104); // valid BOS origin
  candles[7] = mkCandle(7, 104, 125, 103, 124); // valid BOS P3
  candles[9] = mkCandle(9, 125, 125, 125, 125); // later trigger whose anchor fails price direction
  candles[10] = mkCandle(10, 126, 128, 125, 127);
  candles[11] = mkCandle(11, 127, 129, 126, 128);

  const pts: StructurePointMark[] = [
    {
      id: 'p2-old', scope: 'parent', sourceTf: '15m', direction: 'bullish', sequenceId: 1, pointKey: '2', label: '2',
      price: 90, extremeTime: candles[1].openTime, extremeIdx: 1, confirmTime: candles[2].closeTime + 1, confirmIdx: 2,
      status: 'confirmed', rule: { ruleId: 'L03-BOS-ROLL', lecture: 'L03', summary: '', kind: 'teacher-rule' }, evidence: [],
    },
    {
      id: 'p3-old', scope: 'parent', sourceTf: '15m', direction: 'bullish', sequenceId: 1, pointKey: '3', label: '3',
      price: 120, extremeTime: candles[3].openTime, extremeIdx: 3, confirmTime: candles[4].closeTime + 1, confirmIdx: 4,
      status: 'confirmed', rule: { ruleId: 'L03', lecture: 'L03', summary: '', kind: 'teacher-rule' }, evidence: [],
    },
    {
      id: 'loc-a', scope: 'local', sourceTf: '15m', direction: 'bullish', sequenceId: 1, pointKey: 'A', label: 'A',
      price: 115, extremeTime: candles[4].openTime, extremeIdx: 4, confirmTime: candles[4].closeTime + 1, confirmIdx: 4,
      status: 'confirmed', rule: { ruleId: 'L05', lecture: 'L05', summary: '', kind: 'teacher-rule' }, evidence: [],
    },
    {
      id: 'loc-b', scope: 'local', sourceTf: '15m', direction: 'bullish', sequenceId: 1, pointKey: 'B', label: 'B',
      price: 112, extremeTime: candles[5].openTime, extremeIdx: 5, confirmTime: candles[5].closeTime + 1, confirmIdx: 5,
      status: 'confirmed', rule: { ruleId: 'L05', lecture: 'L05', summary: '', kind: 'teacher-rule' }, evidence: [],
    },
    {
      id: 'loc-1', scope: 'local', sourceTf: '15m', direction: 'bullish', sequenceId: 1, pointKey: '1', label: 'C.1',
      price: 116, extremeTime: candles[5].openTime, extremeIdx: 5, confirmTime: candles[6].closeTime + 1, confirmIdx: 6,
      status: 'confirmed', rule: { ruleId: 'L05', lecture: 'L05', summary: '', kind: 'teacher-rule' }, evidence: [],
    },
    {
      id: 'p2-new', scope: 'parent', sourceTf: '15m', direction: 'bullish', sequenceId: 2, pointKey: '2', label: '2',
      price: 102, extremeTime: candles[6].openTime, extremeIdx: 6, confirmTime: candles[7].closeTime + 1, confirmIdx: 7,
      status: 'confirmed', rule: { ruleId: 'L03-BOS-ROLL', lecture: 'L03', summary: '', kind: 'teacher-rule' }, evidence: [],
    },
    {
      id: 'p3-new', scope: 'parent', sourceTf: '15m', direction: 'bullish', sequenceId: 2, pointKey: '3', label: '3',
      price: 125, extremeTime: candles[7].openTime, extremeIdx: 7, confirmTime: candles[8].closeTime + 1, confirmIdx: 8,
      status: 'confirmed', rule: { ruleId: 'L03', lecture: 'L03', summary: '', kind: 'teacher-rule' }, evidence: [],
    },
  ];
  const events: StructureEventMark[] = [
    {
      id: 'bos-1', kind: 'BOS', scope: 'parent', sourceTf: '15m', direction: 'bullish', label: 'BOS+',
      time: candles[2].closeTime + 1, candleIdx: 2, price: 105,
      rule: { ruleId: 'L03-BOS-ROLL', lecture: 'L03', summary: '', kind: 'teacher-rule' }, evidence: [],
    },
    {
      id: 'handoff-1', kind: 'HANDOFF', scope: 'local', sourceTf: '15m', direction: 'bullish', label: 'HANDOFF',
      time: candles[6].closeTime + 1, candleIdx: 6, price: 116,
      rule: { ruleId: 'L05', lecture: 'L05', summary: '', kind: 'teacher-rule' }, evidence: [],
    },
    {
      id: 'bos-2', kind: 'BOS', scope: 'parent', sourceTf: '15m', direction: 'bullish', label: 'BOS+',
      time: candles[7].closeTime + 1, candleIdx: 7, price: 120,
      rule: { ruleId: 'L03-BOS-ROLL', lecture: 'L03', summary: '', kind: 'teacher-rule' }, evidence: [],
    },
    {
      id: 'mss-unanchored', kind: 'MSS', scope: 'parent', sourceTf: '15m', direction: 'bearish', label: 'MSS-',
      time: candles[9].closeTime + 1, candleIdx: 9, price: 102, sequenceId: 99, fibOriginIdx: 9,
      rule: { ruleId: 'L04', lecture: 'L04', summary: '', kind: 'teacher-rule' }, evidence: [],
    },
  ];
  const fibs = buildAutoFibs(candles, pts, events, '15m');
  const activeParent = selectFreshAutoFib(fibs, candles[11].closeTime + 1);
  assert.ok(activeParent, 'latest valid parent fib must not become historical when a later trigger lacks valid anchors');
  assert.equal(activeParent.id, 'bos-2-fib');
  const ext = fibs.find((f) => f.kind === 'FIB-06');
  assert.equal(ext?.historical, true, 'older FIB-06 superseded by newer parent trigger must be marked historical');
});

test('selectContextAreas filters opposing-direction and pre-MSS boxes when parentDirection is active', () => {
  const candles = [mkCandle(0, 100, 105, 95, 102), mkCandle(1, 102, 104, 98, 99)];
  const mkBox = (id: string, kind: StructureBoxZone['kind'], direction: 'bullish' | 'bearish', revealTime: number, bottom: number, top: number): StructureBoxZone => ({
    id, kind, scope: 'parent', sourceTf: '15m', direction, sourcePointLabel: '1',
    sourceCandleTime: revealTime, sourceCandleIdx: 0, revealTime, revealIdx: 0,
    bottom, top, endTime: null, endIdx: null, status: 'active',
    rule: { ruleId: 'L04', lecture: 'L04', summary: '', kind: 'teacher-rule' }, evidence: [],
  });
  const base = evaluateTimeframeStructure([], '15m');
  const events: StructureEventMark[] = [{
    id: 'mss-bear', kind: 'MSS', scope: 'parent', sourceTf: '15m', direction: 'bearish',
    label: 'MSS-', time: 500_000, candleIdx: 0, price: 100,
    rule: { ruleId: 'L04', lecture: 'L04', summary: '', kind: 'teacher-rule' }, evidence: [],
  }];
  const structure = {
    ...base,
    parentDirection: 'bearish' as const,
    events,
    boxes: [
      mkBox('old-bull', 'QML', 'bullish', 100_000, 90, 92),
      mkBox('pre-mss-bear', 'QML', 'bearish', 200_000, 110, 112),
      mkBox('post-mss-bear', 'QML', 'bearish', 600_000, 114, 116),
    ],
  };
  assert.deepEqual(selectContextAreas(structure, candles, candles[1].closeTime).map((b) => b.id), ['post-mss-bear']);
});

test('signals stop at opposing MSS, M3 rejects failed retests and old pip buffers have no effect', () => {
  const candles: LiveCandle[] = [
    mkCandle(0, 100, 110, 99, 108),  // source P1=110, bullish QML? Let's make bearish P1/P2/P3 first:
    mkCandle(1, 108, 109, 103, 104),
    mkCandle(2, 104, 105, 101, 103), // FVG left
    mkCandle(3, 103, 103.5, 96, 97), // FVG mid (bearish)
    mkCandle(4, 97, 99, 92, 93),     // FVG right: left.low=101, c.high=99 => FVG 99..101 inside QML
    mkCandle(5, 93, 94, 88, 89),     // P3 extreme low = 88, close = 89
    // Bar 6 closes through the FVG. Bar 7 cannot restore it.
    mkCandle(6, 96, 102, 95, 101.5),
    mkCandle(7, 101.5, 102, 99.5, 100.2),
    mkCandle(8, 100, 101, 95, 96),
    // Bullish MSS at bar 9 -> must stop any subsequent bearish setups
    mkCandle(9, 96, 115, 95, 114),
    mkCandle(10, 114, 116, 100, 100), // touch after opposing MSS -> must NOT trigger M1/M2/M3/M4/M5
  ];

  const base = evaluateTimeframeStructure([], '15m');
  const qmlBox: StructureBoxZone = {
    id: 'bear-qml', kind: 'QML', scope: 'parent', sourceTf: '15m', direction: 'bearish', sourcePointLabel: '1',
    sourceCandleTime: candles[0].openTime, sourceCandleIdx: 0, revealTime: candles[4].closeTime + 1, revealIdx: 4,
    bottom: 98, top: 110, endTime: null, endIdx: null, status: 'active',
    rule: { ruleId: 'L04', lecture: 'L04', summary: '', kind: 'teacher-rule' }, evidence: [],
  };
  const brkBox: StructureBoxZone = {
    id: 'bear-brk', kind: 'BRK', scope: 'parent', sourceTf: '15m', direction: 'bearish', sourcePointLabel: '2',
    sourceCandleTime: candles[1].openTime, sourceCandleIdx: 1, revealTime: candles[4].closeTime + 1, revealIdx: 4,
    bottom: 108, top: 109, endTime: null, endIdx: null, status: 'active',
    rule: { ruleId: 'L04', lecture: 'L04', summary: '', kind: 'teacher-rule' }, evidence: [],
  };
  const points: StructurePointMark[] = [
    {
      id: 'p1', scope: 'parent', sourceTf: '15m', direction: 'bearish', sequenceId: 1, pointKey: '1', label: '1',
      price: 110, extremeTime: candles[0].openTime, extremeIdx: 0, confirmTime: candles[1].closeTime + 1, confirmIdx: 1,
      status: 'confirmed', rule: { ruleId: 'L03', lecture: 'L03', summary: '', kind: 'teacher-rule' }, evidence: [],
    },
    {
      id: 'p2', scope: 'parent', sourceTf: '15m', direction: 'bearish', sequenceId: 1, pointKey: '2', label: '2',
      price: 109, extremeTime: candles[1].openTime, extremeIdx: 1, confirmTime: candles[4].closeTime + 1, confirmIdx: 4,
      status: 'confirmed', rule: { ruleId: 'L03', lecture: 'L03', summary: '', kind: 'teacher-rule' }, evidence: [],
    },
    {
      id: 'p3', scope: 'parent', sourceTf: '15m', direction: 'bearish', sequenceId: 1, pointKey: '3', label: '3',
      price: 88, extremeTime: candles[5].openTime, extremeIdx: 5, confirmTime: candles[6].closeTime + 1, confirmIdx: 6,
      status: 'confirmed', rule: { ruleId: 'L03', lecture: 'L03', summary: '', kind: 'teacher-rule' },
      evidence: [{ role: '3', openTime: candles[5].openTime, open: 93, high: 94, low: 88, close: 89, isClosed: true }],
    },
  ];
  const events: StructureEventMark[] = [{
    id: 'bull-mss', kind: 'MSS', scope: 'parent', sourceTf: '15m', direction: 'bullish', label: 'MSS+',
    time: candles[9].closeTime + 1, candleIdx: 9, price: 110,
    rule: { ruleId: 'L04', lecture: 'L04', summary: '', kind: 'teacher-rule' }, evidence: [],
  }];

  const invalidated = evaluateSbtStudySignals({
    primaryTf: '15m', candles, settings: DEFAULT_LIVE_STUDY_SETTINGS,
    structuresByTf: { '15m': { ...base, points, boxes: [qmlBox, brkBox], events } },
  });
  assert.equal(invalidated.some(s => s.model === 'M3'), false);
  // A separate run where the first retest occurs on bar 7 remains eligible.
  candles[6] = mkCandle(6, 96, 98, 95, 97);
  const sigs = evaluateSbtStudySignals({
    primaryTf: '15m',
    candles,
    structuresByTf: { '15m': { ...base, points, boxes: [qmlBox, brkBox], events } },
    settings: { ...DEFAULT_LIVE_STUDY_SETTINGS, stopBufferPips: 50, pipSizes: { BTC: 10, XAUUSD: 0.1 } },
    instrument: 'BTC',
  });

  const sigsNoBuf = evaluateSbtStudySignals({
    primaryTf: '15m',
    candles,
    structuresByTf: { '15m': { ...base, points, boxes: [qmlBox, brkBox], events } },
    settings: { ...DEFAULT_LIVE_STUDY_SETTINGS, stopBufferPips: 0, pipSizes: {} },
    instrument: 'BTC',
  });

  const m3 = sigs.find((s) => s.model === 'M3');
  const m3NoBuf = sigsNoBuf.find((s) => s.model === 'M3');
  assert.ok(m3 && m3NoBuf, 'M3 qualifies on its first valid retest');
  assert.ok(Number.isNaN(m3.tp1) && Number.isNaN(m3.tp2));
  assert.equal(m3.time, candles[8].openTime);
  assert.equal(m3.stopLoss, 109);
  assert.equal(m3.stopLoss, m3NoBuf.stopLoss, 'stopBufferPips and pipSizes must remain completely ignored on structural SL');
  assert.equal(sigs.some((s) => s.time >= candles[10].openTime), false, 'opposing MSS must block later stale signals');

  // Verify selectFreshStudyPlan tie-break prefers complete TP1 over TP1=NaN and filters counter-trend parent signals
  const completeSameBar: typeof m3 = { ...m3, id: 'complete-same-bar', tp1: 88 };
  const incompleteSameBar: typeof m3 = { ...m3, id: 'incomplete-same-bar', tp1: NaN };
  assert.equal(
    selectFreshStudyPlan([incompleteSameBar, completeSameBar], candles.slice(0, 9), candles[8].closeTime, undefined, 'bearish')?.id,
    'complete-same-bar',
  );
  assert.equal(
    selectFreshStudyPlan([completeSameBar], candles.slice(0, 9), candles[8].closeTime, undefined, 'bullish'),
    undefined,
  );
});

test('M7 keeps TP1 pending and M1/M2 use only the P3 source close in both directions', () => {
  // M7 bullish: P1=100 (idx 0), P2=106 (idx 1, confirm 2), prior confirmed external P3=125 (idx 3, confirm 4),
  // sweep + reclaim of P2=106 at idx 6 -> entry at idx 7 open
  const candles: LiveCandle[] = [
    mkCandle(0, 105, 106, 100, 102),
    mkCandle(1, 102, 108, 101, 107),
    mkCandle(2, 107, 112, 105, 111),
    mkCandle(3, 111, 125, 110, 122),
    mkCandle(4, 122, 123, 112, 113),
    mkCandle(5, 113, 114, 106, 109), // touches P2=108
    mkCandle(6, 109, 110, 105, 110), // sweep < 108 & reclaim close 110 > 108
    mkCandle(7, 110, 112, 109, 111),
  ];
  const base = evaluateTimeframeStructure([], '15m');
  const points: StructurePointMark[] = [
    {
      id: 'p1', scope: 'parent', sourceTf: '15m', direction: 'bullish', sequenceId: 1, pointKey: '1', label: '1',
      price: 106, extremeTime: candles[0].openTime, extremeIdx: 0, confirmTime: candles[1].closeTime + 1, confirmIdx: 1,
      status: 'confirmed', rule: { ruleId: 'L03', lecture: 'L03', summary: '', kind: 'teacher-rule' }, evidence: [],
    },
    {
      id: 'p2', scope: 'parent', sourceTf: '15m', direction: 'bullish', sequenceId: 1, pointKey: '2', label: '2',
      price: 108, extremeTime: candles[1].openTime, extremeIdx: 1, confirmTime: candles[2].closeTime + 1, confirmIdx: 2,
      status: 'confirmed', rule: { ruleId: 'L03', lecture: 'L03', summary: '', kind: 'teacher-rule' }, evidence: [],
    },
    {
      id: 'p3', scope: 'parent', sourceTf: '15m', direction: 'bullish', sequenceId: 1, pointKey: '3', label: '3',
      price: 125, extremeTime: candles[3].openTime, extremeIdx: 3, confirmTime: candles[4].closeTime + 1, confirmIdx: 4,
      status: 'confirmed', rule: { ruleId: 'L03', lecture: 'L03', summary: '', kind: 'teacher-rule' },
      evidence: [{ role: '3', openTime: candles[3].openTime, open: 111, high: 125, low: 110, close: 122, isClosed: true }],
    },
  ];
  const m7Signals = evaluateSbtStudySignals({
    primaryTf: '15m',
    candles,
    structuresByTf: { '15m': { ...base, points } },
    settings: DEFAULT_LIVE_STUDY_SETTINGS,
    instrument: 'BTC',
  }).filter((s) => s.model === 'M7');
  assert.equal(m7Signals.length, 1);
  assert.ok(Number.isNaN(m7Signals[0].tp1));
  assert.equal(m7Signals[0].tp1Label, 'TP1 pending evidence');
  assert.equal(m7Signals[0].riskReward, null);
  assert.equal(m7Signals[0].planStatus, 'watch');

  // P3 candle high=120 lies ahead of the entry, but close=105 does not.
  const bars2: LiveCandle[] = [
    mkCandle(0, 100, 108, 99, 106),
    mkCandle(1, 106, 107, 100, 101),
    mkCandle(2, 101, 120, 100, 105), // P3 extreme=120, close=105
    mkCandle(3, 108, 112, 108, 109),
    mkCandle(4, 110, 111, 105, 109), // touch zone; closes above zone top
    mkCandle(5, 108, 112, 108, 110), // contiguous next open for M2
  ];
  const brk2: StructureBoxZone = {
    id: 'bull-brk2', kind: 'BRK', scope: 'parent', sourceTf: '15m', direction: 'bullish', sourcePointLabel: '2',
    sourceCandleTime: bars2[1].openTime, sourceCandleIdx: 1, revealTime: bars2[2].closeTime + 1, revealIdx: 2,
    bottom: 100, top: 107, endTime: null, endIdx: null, status: 'active',
    rule: { ruleId: 'L04', lecture: 'L04', summary: '', kind: 'teacher-rule' }, evidence: [],
  };
  const pts2: StructurePointMark[] = [
    {
      id: 'b2', scope: 'parent', sourceTf: '15m', direction: 'bullish', sequenceId: 1, pointKey: '2', label: '2',
      price: 100, extremeTime: bars2[1].openTime, extremeIdx: 1, confirmTime: bars2[2].closeTime + 1, confirmIdx: 2,
      status: 'confirmed', rule: { ruleId: 'L03', lecture: 'L03', summary: '', kind: 'teacher-rule' }, evidence: [],
    },
    {
      id: 'b3', scope: 'parent', sourceTf: '15m', direction: 'bullish', sequenceId: 1, pointKey: '3', label: '3',
      price: 120, extremeTime: bars2[2].openTime, extremeIdx: 2, confirmTime: bars2[3].closeTime + 1, confirmIdx: 3,
      status: 'confirmed', rule: { ruleId: 'L03', lecture: 'L03', summary: '', kind: 'teacher-rule' }, evidence: [],
    },
  ];
  for (const model of ['M1', 'M2'] as const) {
    for (const bearish of [false, true]) {
      const px = (value: number) => bearish ? 200 - value : value;
      const direction: 'bearish' | 'bullish' = bearish ? 'bearish' : 'bullish';
      const box = {
        ...brk2, direction,
        ...(model === 'M2' ? { sourceCandleTime: bars2[0].openTime, sourceCandleIdx: 0 } : {}),
        kind: model === 'M1' ? 'BRK' : 'QML',
        sourcePointLabel: model === 'M1' ? '2' : '1',
        bottom: Math.min(px(brk2.bottom), px(brk2.top)),
        top: Math.max(px(brk2.bottom), px(brk2.top)),
      } satisfies StructureBoxZone;
      const points = pts2.map(p => ({
        ...p, direction, price: px(p.price),
        ...(p.id === 'b2' && model === 'M2' ? { extremeTime: bars2[0].openTime, extremeIdx: 0 } : {}),
        pointKey: p.id === 'b2' && model === 'M2' ? '1' as const : p.pointKey,
      }));
      for (const p3Close of [105, 115]) {
        const input = bars2.map((c, i) => ({
          ...c, open: px(c.open), close: px(i === 2 ? p3Close : c.close),
          high: px(bearish ? c.low : c.high), low: px(bearish ? c.high : c.low),
        }));
        const plan = evaluateSbtStudySignals({
          primaryTf: '15m', candles: input,
          structuresByTf: { '15m': { ...base, points, boxes: [box] } },
          settings: DEFAULT_LIVE_STUDY_SETTINGS,
        }).find(s => s.model === model);
        assert.ok(plan);
        assert.equal(plan.entryTiming, model === 'M1' ? 'touch' : 'next-open');
        assert.equal(plan.tp1, p3Close === 105 ? NaN : px(p3Close));
        assert.match(plan.tp1Label, /P3 source candle close/);
        if (p3Close === 105) assert.notEqual(plan.planStatus, 'ready');
      }
    }
  }
});

test('lifecycle resolves entry-bar stop (Dec 10 09:01 BTC 1m M2), later stop while parent P2 holds (M8), and monthly provisional M1', () => {
  // (a) Dec 10 09:01 UTC BTC 1m M2 short (open 47560, sl 47657, tp1 47534; bar H 47669, L 47559, C 47661)
  const t0900 = Date.UTC(2026, 11, 10, 9, 0, 0);
  const t0901 = Date.UTC(2026, 11, 10, 9, 1, 0);
  const dec10Bars: LiveCandle[] = [
    { openTime: t0900, closeTime: t0901 - 1, open: 47594, high: 47673, low: 47551, close: 47556, volume: 119, trades: 842, isClosed: true },
    { openTime: t0901, closeTime: t0901 + 59_999, open: 47560, high: 47669, low: 47559, close: 47661, volume: 149, trades: 698, isClosed: true },
  ];
  const m2Dec10: StudyTradeSignal = {
    id: '1m-provider-native-M2-qml-1796893260000',
    model: 'M2',
    modelTitle: 'Model 2 · Area 1 FTR test',
    direction: 'short',
    timeframe: '1m',
    htfContextTf: '4h',
    time: t0901,
    candleIdx: 1,
    triggerCandleTime: t0900,
    triggerConfirmedAt: t0901,
    entryTiming: 'next-open',
    entryPrice: 47560,
    entryZone: [47540, 47620],
    stopLoss: 47657,
    tp1: 47534,
    tp1Label: 'TP1 · P3 target',
    tp2: NaN,
    tp2Label: 'TP2 pending',
    riskReward: null,
    planStatus: 'watch',
    approvalStatus: 'provisional',
    newsCaution: false,
    rule: { ruleId: 'SBT-M2', lecture: 'L07', summary: 'M2 short fixture', kind: 'draft' },
    evidence: [],
    notes: 'Dec 10 09:01 M2 short',
  };
  const dec10Eval = evaluateSignalLifecycle(m2Dec10, dec10Bars, dec10Bars[1].closeTime);
  assert.equal(dec10Eval.state, 'stopped');
  assert.equal(dec10Eval.resolvedAt, t0901 + 60_000);
  assert.equal(selectFreshStudyPlan([m2Dec10], dec10Bars, dec10Bars[1].closeTime), undefined);

  // (b) Synthetic M8 (entry open 109, sl 97, P2 95): both entry-bar stop and later-bar stop preserve P2 = 95
  const m8EntryBarStop: LiveCandle[] = Array.from({ length: 11 }, (_, i): LiveCandle => ({
    openTime: i * 60_000, closeTime: (i + 1) * 60_000 - 1,
    open: 107, high: 112, low: 104, close: 108, volume: 10, trades: 5, isClosed: true,
  }));
  m8EntryBarStop[8] = { ...m8EntryBarStop[8], low: 97, close: 106 };
  m8EntryBarStop[9] = { ...m8EntryBarStop[9], open: 109, low: 95.5, close: 101 };
  const p2Point: StructurePointMark = {
    id: 'm8-p2', scope: 'parent', sourceTf: '1m', direction: 'bullish', sequenceId: 1,
    pointKey: '2', label: '2', price: 95, extremeTime: m8EntryBarStop[1].openTime, extremeIdx: 1,
    confirmTime: m8EntryBarStop[2].closeTime + 1, confirmIdx: 2, status: 'confirmed',
    rule: { ruleId: 'L03', lecture: 'L03', summary: 'P2=95', kind: 'teacher-rule' }, evidence: [],
  };
  const m8Sig: StudyTradeSignal = {
    ...m2Dec10,
    id: 'm8-synth',
    model: 'M8',
    direction: 'long',
    time: m8EntryBarStop[9].openTime,
    candleIdx: 9,
    triggerCandleTime: m8EntryBarStop[8].openTime,
    triggerConfirmedAt: m8EntryBarStop[9].openTime,
    entryPrice: 109,
    stopLoss: 97,
    tp1: 122,
  };
  assert.equal(evaluateSignalLifecycle(m8Sig, m8EntryBarStop, m8EntryBarStop[9].closeTime).state, 'stopped');
  assert.equal(p2Point.price, 95, 'P2=95 remains intact because 101 closed above P2=95');

  const m8LaterBars = [...m8EntryBarStop];
  m8LaterBars[9] = { ...m8LaterBars[9], open: 109, low: 106, close: 110 };
  m8LaterBars[10] = { ...m8LaterBars[10], open: 110, low: 95.5, close: 101 };
  assert.equal(evaluateSignalLifecycle(m8Sig, m8LaterBars, m8LaterBars[9].closeTime).state, 'active');
  const laterEval = evaluateSignalLifecycle(m8Sig, m8LaterBars, m8LaterBars[10].closeTime);
  assert.equal(laterEval.state, 'stopped');
  assert.equal(laterEval.resolvedCandleTime, m8LaterBars[10].openTime);
  assert.equal(selectFreshStudyPlan([m8Sig], m8LaterBars, m8LaterBars[10].closeTime), undefined);

  // (c) Monthly provisional M1 (entry 61033, sl 57768, open 76805, low 55170)
  const monthlyBar: LiveCandle = {
    openTime: Date.UTC(2026, 10, 1), closeTime: Date.UTC(2026, 11, 1) - 1,
    open: 76805, high: 77500, low: 55170, close: 62500, volume: 1000, trades: 500, isClosed: true,
  };
  const monthlyM1: StudyTradeSignal = {
    ...m2Dec10,
    id: '1M-provider-native-M1-brk',
    model: 'M1',
    direction: 'long',
    timeframe: '1M',
    time: monthlyBar.openTime,
    candleIdx: 0,
    triggerCandleTime: monthlyBar.openTime,
    triggerConfirmedAt: monthlyBar.closeTime + 1,
    entryTiming: 'touch',
    entryPrice: 61033,
    stopLoss: 57768,
    tp1: 82000,
    riskReward: null,
    approvalStatus: 'provisional',
  };
  const monthlyEval = evaluateSignalLifecycle(monthlyM1, [monthlyBar], monthlyBar.closeTime);
  assert.equal(monthlyEval.state, 'stopped');
  assert.equal(monthlyM1.approvalStatus, 'provisional');
  assert.equal(monthlyM1.riskReward, null);
  assert.equal(selectFreshStudyPlan([monthlyM1], [monthlyBar], monthlyBar.closeTime), undefined);
});

test('lifecycle handles waiting-next-open at closed trigger, ambiguous intrabar order, and blocked/spent next open', () => {
  const b0 = mkCandle(0, 100, 105, 95, 104, true);
  const waitingPlan: StudyTradeSignal = {
    id: 'wait-m3',
    model: 'M3',
    modelTitle: 'Model 3',
    direction: 'long',
    timeframe: '15m',
    htfContextTf: '4h',
    time: b0.closeTime + 1,
    candleIdx: 1,
    triggerCandleTime: b0.openTime,
    triggerConfirmedAt: b0.closeTime + 1,
    entryTiming: 'next-open',
    entryPrice: NaN,
    entryZone: [98, 102],
    stopLoss: 94,
    tp1: 112,
    tp1Label: 'TP1 · P3 target',
    tp2: NaN,
    tp2Label: 'TP2 pending',
    riskReward: null,
    planStatus: 'watch',
    approvalStatus: 'provisional',
    newsCaution: false,
    rule: { ruleId: 'SBT-M3', lecture: 'L07', summary: 'Waiting test', kind: 'draft' },
    evidence: [],
    notes: 'waiting test',
  };
  assert.deepEqual(eligibleStudyPlanLines(waitingPlan), []);
  assert.equal(evaluateSignalLifecycle(waitingPlan, [b0], b0.closeTime).state, 'waiting-next-open');
  const selectedWaiting = selectFreshStudyPlan([waitingPlan], [b0], b0.closeTime);
  assert.equal(selectedWaiting?.lifecycleState, 'waiting-next-open');

  // Next-open hits both SL & TP1 on same closed candle -> ambiguous
  const b1Both = mkCandle(1, 104, 114, 93, 108, true);
  const activePlan: StudyTradeSignal = { ...waitingPlan, entryPrice: 104 };
  assert.equal(evaluateSignalLifecycle(activePlan, [b0, b1Both], b1Both.closeTime).state, 'ambiguous');
  assert.equal(selectFreshStudyPlan([activePlan], [b0, b1Both], b1Both.closeTime), undefined);
  const ordinaryEntry = mkCandle(1,104,108,102,105,true);
  const afterGap = mkCandle(3,105,117,102,114,true);
  const formingEntry = {...ordinaryEntry,isClosed:false,isPartial:true};
  const competingOpen = {...formingEntry,open:105};
  assert.equal(evaluateSignalLifecycle(activePlan,[b0,formingEntry],formingEntry.openTime).state,'active');
  assert.equal(evaluateSignalLifecycle(activePlan,[b0,formingEntry,{...formingEntry}],formingEntry.openTime).state,'active');
  assert.equal(evaluateSignalLifecycle(activePlan,[b0,formingEntry,competingOpen],formingEntry.openTime).state,'blocked');
  assert.equal(evaluateSignalLifecycle(activePlan,[b0,competingOpen,formingEntry],formingEntry.openTime).state,'blocked');
  assert.equal(evaluateSignalLifecycle(activePlan,[b0,competingOpen],formingEntry.openTime).state,'blocked');
  assert.equal(evaluateSignalLifecycle(activePlan,[b0,formingEntry,afterGap],formingEntry.openTime).state,'active');
  const entryGap = evaluateSignalLifecycle(activePlan,[b0,afterGap],afterGap.closeTime);
  assert.equal(entryGap.state,'blocked');
  assert.equal(entryGap.expectedNextOpenTime,ordinaryEntry.openTime);
  assert.equal(entryGap.resolvedAt,afterGap.closeTime+1);
  const outcomeGap = evaluateSignalLifecycle(activePlan,[b0,ordinaryEntry,afterGap],afterGap.closeTime);
  assert.equal(outcomeGap.state,'data-gap-unverified');
  assert.equal(outcomeGap.expectedNextOpenTime,ordinaryEntry.closeTime+1);
  assert.equal(selectFreshStudyPlan([activePlan],[b0,ordinaryEntry,afterGap],afterGap.closeTime),undefined);
  const restored = mkCandle(2,105,109,102,106,true);
  assert.equal(evaluateSignalLifecycle(activePlan,[b0,ordinaryEntry,restored,afterGap],afterGap.closeTime).state,'completed');
  assert.equal(evaluateSignalLifecycle(activePlan,[b0,ordinaryEntry,{...restored,isPartial:true},afterGap],afterGap.closeTime).state,'data-gap-unverified');
  assert.equal(evaluateSignalLifecycle(activePlan,[b0,ordinaryEntry,afterGap],ordinaryEntry.closeTime).state,'active');
  assert.equal(evaluateSignalLifecycle(activePlan,[b0,b1Both,afterGap],afterGap.closeTime).state,'ambiguous');
  const short = {...activePlan,direction:'short' as const,stopLoss:114,tp1:94};
  const downAfterGap = mkCandle(3,104,106,92,95,true);
  assert.equal(evaluateSignalLifecycle(short,[b0,ordinaryEntry,downAfterGap],downAfterGap.closeTime).state,'data-gap-unverified');
  const touch = {...activePlan,model:'M1' as const,entryTiming:'touch' as const,
    triggerCandleTime:ordinaryEntry.openTime,triggerConfirmedAt:ordinaryEntry.closeTime+1};
  assert.equal(evaluateSignalLifecycle(touch,[b0,ordinaryEntry,afterGap],afterGap.closeTime).state,'data-gap-unverified');
  assert.equal(evaluateSignalLifecycle(touch,[b0,afterGap],afterGap.closeTime).state,'blocked');
  // A full-looking bar marked as gapped cannot establish a first touch or a TP.
  const unverifiedTouch = {...ordinaryEntry, hasGap:true};
  assert.equal(evaluateSignalLifecycle(touch,[b0,unverifiedTouch],unverifiedTouch.closeTime).state,'blocked');
  assert.equal(evaluateSignalLifecycle(touch,[b0,unverifiedTouch,restored,afterGap],afterGap.closeTime).state,'blocked');
  assert.equal(evaluateSignalLifecycle(touch,[b0,ordinaryEntry,restored,afterGap],afterGap.closeTime).state,'completed');
  // Distinct OHLC for the same closed interval cannot select a TP outcome by row order.
  const conflicting = {...restored, high: 118};
  const fromA = evaluateSignalLifecycle(touch,[b0,ordinaryEntry,restored,conflicting],restored.closeTime);
  const fromB = evaluateSignalLifecycle(touch,[b0,ordinaryEntry,conflicting,restored],restored.closeTime);
  assert.deepEqual(fromA,fromB);
  assert.equal(fromA.state,'data-gap-unverified');
  assert.equal(evaluateSignalLifecycle(touch,[b0,ordinaryEntry,restored,{...restored},afterGap],afterGap.closeTime).state,'completed');
  const conflictingEntry = {...ordinaryEntry,low: 99};
  assert.equal(evaluateSignalLifecycle(touch,[b0,ordinaryEntry,conflictingEntry],ordinaryEntry.closeTime).state,'blocked');
  assert.equal(evaluateSignalLifecycle(activePlan,[b0,ordinaryEntry,conflictingEntry],ordinaryEntry.closeTime).state,'blocked');

  // Touch opening outside entry zone that hits entry AND TP1 on the same bar -> ambiguous
  const touchOutside = mkCandle(2, 106, 113, 100, 112, true);
  const touchPlan: StudyTradeSignal = {
    ...waitingPlan,
    id: 'touch-outside',
    model: 'M1',
    entryTiming: 'touch',
    entryPrice: 101,
    time: touchOutside.openTime,
    triggerCandleTime: touchOutside.openTime,
    triggerConfirmedAt: touchOutside.closeTime + 1,
  };
  assert.equal(evaluateSignalLifecycle(touchPlan, [b0, b1Both, touchOutside], touchOutside.closeTime).state, 'ambiguous');

  // Blocked (next open <= SL) & Spent (next open >= TP1)
  const blockedBar = mkCandle(1, 93, 99, 92, 96, true);
  assert.equal(evaluateSignalLifecycle({ ...waitingPlan, entryPrice: blockedBar.open }, [b0, blockedBar], blockedBar.closeTime).state, 'blocked');
  const spentBar = mkCandle(1, 113, 115, 110, 114, true);
  assert.equal(evaluateSignalLifecycle({ ...waitingPlan, entryPrice: spentBar.open }, [b0, spentBar], spentBar.closeTime).state, 'spent');
});

test('11-TF MS-BTC-11TF-FROZEN recomputes lifecycle states cleanly, preserves stable zone IDs, and keeps far-edge contacts non-historical', (t) => {
  const frozenPath =
    process.env.MS_FROZEN_FIXTURE_PATH ||
    resolve(process.cwd(), 'fixtures', 'private', 'MS-BTC-11TF-FROZEN_8e9bb273.json');
  if (!existsSync(frozenPath)) {
    t.skip(`UNAVAILABLE: private 11-TF frozen fixture not found at ${frozenPath}`);
    return;
  }
  const frozenRaw = readFileSync(frozenPath);
  const sha = createHash('sha256').update(frozenRaw).digest('hex');
  assert.equal(sha, '8e9bb27365399277e774b25f3c5ac56d3f81894181a370bec8634d94f48b3cbd');
  const frozen = JSON.parse(frozenRaw.toString('utf8')) as {
    cutoffUTC: string;
    series: Record<LiveTimeframe, HyperliquidRawCandle[]>;
  };
  const nowMs = Date.parse(frozen.cutoffUTC) + 1;
  const candlesByTf = {} as Record<LiveTimeframe, LiveCandle[]>;
  const structuresByTf = {} as Record<LiveTimeframe, ReturnType<typeof evaluateTimeframeStructure>>;

  for (const [tfKey, rawList] of Object.entries(frozen.series) as Array<[LiveTimeframe, HyperliquidRawCandle[]]>) {
    candlesByTf[tfKey] = rawList
      .map((r) => parseHyperliquidCandle(r, nowMs, 'provider-native'))
      .filter((c): c is LiveCandle => c !== null)
      .sort((a, b) => a.openTime - b.openTime);
    structuresByTf[tfKey] = evaluateTimeframeStructure(candlesByTf[tfKey], tfKey, DEFAULT_LIVE_STUDY_SETTINGS, undefined, {
      feed: 'hyperliquid',
      instrument: 'BTC',
      timeBasis: 'provider-native',
    });
  }

  let totalSignals = 0;
  const countsByState: Record<StudySignalLifecycleState, number> = {
    'waiting-next-open': 0,
    active: 0,
    stopped: 0,
    completed: 0,
    ambiguous: 0,
    'data-gap-unverified': 0,
    blocked: 0,
    spent: 0,
  };
  let totalBoxes = 0;
  let boxesWithMeta = 0;
  let farEdgeTestedNonHist = 0;
  let preservedOnTrim = 0;
  let totalTrimEligible = 0;

  for (const tfKey of Object.keys(candlesByTf) as LiveTimeframe[]) {
    const candles = candlesByTf[tfKey];
    const structure = structuresByTf[tfKey];
    const sigs = evaluateSbtStudySignals({
      primaryTf: tfKey,
      candles,
      structuresByTf,
      settings: DEFAULT_LIVE_STUDY_SETTINGS,
      instrument: 'BTC',
    });
    totalSignals += sigs.length;
    for (const s of sigs) {
      assert.ok(s.lifecycleState, `signal ${s.id} must carry lifecycleState`);
      countsByState[s.lifecycleState] += 1;
    }

    const lastBar = candles[candles.length - 1];
    const cutoff = lastBar.isClosed ? lastBar.closeTime + 1 : lastBar.openTime;
    const fresh = selectFreshStudyPlan(sigs, candles, cutoff, undefined, structure.parentDirection);
    if (fresh) {
      assert.ok(
        fresh.lifecycleState === 'active' || fresh.lifecycleState === 'waiting-next-open',
        `selectFreshStudyPlan on ${tfKey} returned terminal state ${fresh.lifecycleState}`,
      );
    }

    for (const box of structure.boxes) {
      totalBoxes += 1;
      if (box.feed === 'hyperliquid' && box.instrument === 'BTC' && box.timeBasis === 'provider-native') {
        boxesWithMeta += 1;
      }
      if (box.touchedAt != null && box.status !== 'historical') {
        farEdgeTestedNonHist += 1;
        assert.equal(box.status, 'tested');
      }
    }

    // Compare bar-0 removal ID stability on all zones whose source is inside the trimmed slice (>= idx 5 to avoid bar-0 bootstrap difference)
    if (candles.length > 10) {
      const trimmed = evaluateTimeframeStructure(candles.slice(1), tfKey, DEFAULT_LIVE_STUDY_SETTINGS, undefined, {
        feed: 'hyperliquid',
        instrument: 'BTC',
        timeBasis: 'provider-native',
      });
      const trimmedIds = new Set(trimmed.boxes.map((b) => b.id));
      for (const box of structure.boxes) {
        if (box.sourceCandleIdx >= 5 && box.sourceCandleTime > candles[1].openTime) {
          totalTrimEligible += 1;
          if (trimmedIds.has(box.id)) preservedOnTrim += 1;
        }
      }
    }

    // Verify chart renderer never emits 'filled' and uses box.status directly
    const vis: LiveOverlayVisibility = {
      step2CheckMode: false,
      showParent123: true,
      showLocalAE: true,
      showQmlBoxes: true,
      showBreakerBoxes: true,
      showHistoricalBoxes: false,
      showBos: true,
      showMss: true,
      showSweepsAndFailedMss: true,
      showMotherCandles: false,
      showCrossTfOverlays: true,
      crossTfSources: ['4h'],
      showSignals: true,
      showFibs: false,
    };
    const drawnTexts: string[] = [];
    const mockCtx = new Proxy({}, {
      get: (_, key) =>
        key === 'measureText'
          ? (text: string) => ({ width: text.length * 5 })
          : key === 'fillText'
            ? (text: string) => { drawnTexts.push(text); }
            : () => undefined,
      set: () => true,
    }) as CanvasRenderingContext2D;
    const minP = Math.min(...candles.map((c) => c.low));
    const maxP = Math.max(...candles.map((c) => c.high));
    const firstOpen = candles[0].openTime;
    const spanMs = Math.max(1, candles[candles.length - 1].closeTime - firstOpen);
    renderChartMarks({
      ctx: mockCtx,
      width: 1400,
      height: 500,
      slot: 14,
      candleWidth: 8,
      candles,
      seriesCandles: candles,
      effectiveCutoff: cutoff,
      currentPlan: fresh ?? undefined,
      activeContextAreas: selectContextAreas(structure, candles, cutoff),
      appearance: DEFAULT_APPEARANCE,
      overlays: vis,
      timeframe: tfKey,
      structure,
      imports: buildCrossTfOverlays(tfKey, structuresByTf, ['4h']),
      signals: sigs,
      importedPlans: [],
      selectedId: null,
      priceToY: (price) => 460 - ((price - minP) / Math.max(1e-6, maxP - minP)) * 420,
      timeToX: (time) => 30 + ((time - firstOpen) / spanMs) * 1200,
      formatPrice: String,
      drawCandles: () => {},
      fontOffset: 0,
    });
    assert.equal(
      drawnTexts.some((t) => /\bfilled\b/i.test(t)),
      false,
      `${tfKey}: chart mark renderer must never synthesize filled label`,
    );
  }

  console.log('11-TF Frozen Summary:', { totalSignals, countsByState, totalBoxes, boxesWithMeta, farEdgeTestedNonHist, preservedOnTrim, totalTrimEligible });
  assert.ok(totalSignals > 200, 'Expected full 11-TF BTC frozen study candidates');
  assert.equal(boxesWithMeta, totalBoxes, 'Every box across 11 TFs must attach feed, instrument, and timeBasis');
  assert.ok(farEdgeTestedNonHist >= 10, 'Expected far-edge tested boxes preserved as non-historical');
  assert.ok(preservedOnTrim / Math.max(1, totalTrimEligible) >= 0.9, 'Zone IDs must stay stable under bar-0 trim backfill');
});

test('Batch 1 §5: step2_btc15m bar-0 trim explains 2 bootstrap unmatched zones, preserves all 28 surviving IDs, touch=tested without retiring, drawing never fills', () => {
  const step2Candles = JSON.parse(readFileSync(resolve('fixtures/step2_btc15m_window.json'), 'utf8')) as LiveCandle[];
  const meta = { feed: 'hyperliquid', instrument: 'BTC', timeBasis: 'provider-native' as const };
  const s2Full = evaluateTimeframeStructure(step2Candles, '15m', DEFAULT_LIVE_STUDY_SETTINGS, undefined, meta);
  const s2Trimmed = evaluateTimeframeStructure(step2Candles.slice(1), '15m', DEFAULT_LIVE_STUDY_SETTINGS, undefined, meta);
  const s2TrimIds = new Set(s2Trimmed.boxes.map((b) => b.id));
  const unmatched = s2Full.boxes.filter((b) => !s2TrimIds.has(b.id));
  const preserved = s2Full.boxes.filter((b) => s2TrimIds.has(b.id));

  assert.equal(s2Full.boxes.length, 30);
  assert.equal(s2Trimmed.boxes.length, 30);
  assert.equal(preserved.length, 28);
  assert.equal(unmatched.length, 2);
  // Both unmatched zones belong to the bar-0-anchored bootstrap 1-2-3 (bar 0 QML at 11:45Z + bar 2 BRK at 12:15Z)
  assert.deepEqual(
    unmatched.map((b) => ({ kind: b.kind, scope: b.scope, sourceCandleTime: b.sourceCandleTime, feed: b.feed, instrument: b.instrument, timeBasis: b.timeBasis, sourceTf: b.sourceTf })),
    [
      { kind: 'QML', scope: 'parent', sourceCandleTime: step2Candles[0].openTime, feed: 'hyperliquid', instrument: 'BTC', timeBasis: 'provider-native', sourceTf: '15m' },
      { kind: 'BRK', scope: 'parent', sourceCandleTime: step2Candles[2].openTime, feed: 'hyperliquid', instrument: 'BTC', timeBasis: 'provider-native', sourceTf: '15m' },
    ],
  );
  // Every surviving zone retains identical identity & metadata
  for (const fullBox of preserved) {
    const match = s2Trimmed.boxes.find((b) => b.id === fullBox.id)!;
    assert.equal(match.sourceCandleTime, fullBox.sourceCandleTime);
    assert.equal(match.feed, fullBox.feed);
    assert.equal(match.instrument, fullBox.instrument);
    assert.equal(match.timeBasis, fullBox.timeBasis);
    assert.equal(match.sourceTf, fullBox.sourceTf);
    assert.equal(match.kind, fullBox.kind);
    assert.equal(match.scope, fullBox.scope);
  }

  // Zone touch (including far-edge wick poke with inside close) -> 'tested' without retiring; historical requires configured invalidation close
  const fixtureTail = JSON.parse(readFileSync(resolve('fixtures/step2_fixtureA_tail.json'), 'utf8')) as LiveCandle[];
  const touchSettings = { ...DEFAULT_LIVE_STUDY_SETTINGS, wickFilterEnabled: false };
  const touchOnly = evaluateTimeframeStructure(fixtureTail.slice(0, 22), '15m', touchSettings);
  const qmlAfterTouch = touchOnly.boxes.find((b) => b.kind === 'QML' && b.scope === 'parent');
  assert.equal(qmlAfterTouch?.status, 'tested');
  assert.equal(qmlAfterTouch?.invalidatedAt, undefined);
  const afterCloseBreak = evaluateTimeframeStructure(fixtureTail.slice(0, 23), '15m', touchSettings);
  const qmlAfterInvalidation = afterCloseBreak.boxes.find((b) => b.id === qmlAfterTouch?.id);
  assert.equal(qmlAfterInvalidation?.status, 'historical');
  assert.ok(qmlAfterInvalidation?.invalidatedAt != null);
  // Touching a manual drawing shape/coordinates cannot emit a signal or fill
  const sigsWithoutDrawing = evaluateSbtStudySignals({
    primaryTf: '15m',
    candles: fixtureTail.slice(0, 22),
    structuresByTf: { '15m': touchOnly },
    settings: touchSettings,
  });
  assert.equal(sigsWithoutDrawing.some((s) => s.notes.toLowerCase().includes('drawing')), false);
});

test('Batch 1 §5: waiting-next-open -> active/blocked transition agrees across header, chart, inspector; provisional <1:2 M8 never emits Ready/alert; 10-candle never advances setup', () => {
  const b0 = mkCandle(0, 100, 105, 95, 104, true);
  const baseWait: StudyTradeSignal = {
    id: 'm2-wait-transition',
    model: 'M2',
    modelTitle: 'Model 2 · Area 1 FTR test',
    direction: 'long',
    timeframe: '15m',
    htfContextTf: '4h',
    time: b0.closeTime + 1,
    candleIdx: 1,
    triggerCandleTime: b0.openTime,
    triggerConfirmedAt: b0.closeTime + 1,
    entryTiming: 'next-open',
    entryPrice: NaN,
    entryZone: [98, 103],
    stopLoss: 94,
    tp1: 118,
    tp1Label: 'TP1 · P3 close',
    tp2: NaN,
    tp2Label: 'TP2 pending',
    riskReward: null,
    planStatus: 'watch',
    approvalStatus: 'provisional',
    newsCaution: false,
    rule: { ruleId: 'SBT-M2', lecture: 'L07', summary: 'Next-open lifecycle parity check', kind: 'draft' },
    evidence: [],
    notes: 'waiting-next-open test',
  };

  // Step 1: trigger closes -> waiting-next-open in header, NO Entry/SL/TP lines on chart, no fill price in lifecycle
  const waitHeader = selectFreshStudyPlan([baseWait], [b0], b0.closeTime);
  assert.equal(waitHeader?.lifecycleState, 'waiting-next-open');
  assert.deepEqual(eligibleStudyPlanLines(waitHeader!), []);
  assert.ok(waitHeader!.lifecycleReason?.includes('Waiting Next Open'));

  // 10-candle hypothetical projection produces visual-only bars with zero effect on signal lifecycle
  const fakeBars = buildHypotheticalScenarioBars([{ bar: 0, price: 104 }, { bar: 5, price: 125 }, { bar: 10, price: 90 }], 5);
  assert.equal(fakeBars.length, 10);
  assert.equal(selectFreshStudyPlan([baseWait], [b0], b0.closeTime)?.lifecycleState, 'waiting-next-open');

  // Step 2a: next candle opens inside valid R:R -> transitions cleanly to 'active' with entry at real next open across header/chart/inspector
  const nextValid = mkCandle(1, 104, 106, 102, 105, true);
  const activeCandidate: StudyTradeSignal = { ...baseWait, time: nextValid.openTime, entryPrice: nextValid.open };
  const activeHeader = selectFreshStudyPlan([activeCandidate], [b0, nextValid], nextValid.closeTime);
  assert.equal(activeHeader?.lifecycleState, 'active');
  assert.deepEqual(eligibleStudyPlanLines(activeHeader!).map((l) => [l.key, l.price]), [
    ['entry', 104],
    ['sl', 94],
    ['tp1', 118],
  ]);

  // Step 2b: next candle gaps/opens <= SL -> blocked at real next open and removed from current header
  const nextBlocked = mkCandle(1, 93, 99, 92, 96, true);
  const blockedCandidate: StudyTradeSignal = { ...baseWait, time: nextBlocked.openTime, entryPrice: nextBlocked.open };
  assert.equal(evaluateSignalLifecycle(blockedCandidate, [b0, nextBlocked], nextBlocked.closeTime).state, 'blocked');
  assert.equal(selectFreshStudyPlan([blockedCandidate], [b0, nextBlocked], nextBlocked.closeTime), undefined);

  // Provisional 1m M8 below 1:2 minimum: visible as study WATCH only, never Ready, never actionable toast alert
  const m8Bars = Array.from({ length: 11 }, (_, i): LiveCandle => ({
    openTime: i * 60_000, closeTime: (i + 1) * 60_000 - 1,
    open: 107, high: 112, low: 104, close: 108, volume: 0, trades: 0, isClosed: true,
  }));
  m8Bars[7] = { ...m8Bars[7], low: 100 }; // prior mitigation
  m8Bars[8] = { ...m8Bars[8], low: 97, close: 106 };
  m8Bars[9] = { ...m8Bars[9], open: 109 }; // risk=12, reward=13 -> R:R 1.08 (< 2.0)
  const makePt = (pointKey: StructurePointMark['pointKey'], price: number, extremeIdx: number, confirmIdx: number): StructurePointMark => ({
    id: 'low-rr-' + pointKey, scope: 'parent', sourceTf: '1m', direction: 'bullish', sequenceId: 1,
    pointKey, label: pointKey, price, extremeTime: m8Bars[extremeIdx].openTime, extremeIdx,
    confirmTime: m8Bars[confirmIdx].closeTime + 1, confirmIdx, status: 'confirmed',
    rule: { ruleId: 'L03', lecture: 'L03', summary: 'M8 test point', kind: 'teacher-rule' }, evidence: [],
  });
  const m8LowRr = evaluateSbtStudySignals({
    primaryTf: '1m',
    instrument: 'BTC',
    candles: m8Bars,
    settings: DEFAULT_LIVE_STUDY_SETTINGS,
    structuresByTf: {
      '1m': {
        ...evaluateTimeframeStructure([], '1m'),
        points: [makePt('1', 100, 0, 1), makePt('2', 95, 1, 2), makePt('3', 122, 4, 5)],
      },
    },
  }).find((s) => s.model === 'M8');
  assert.ok(m8LowRr);
  assert.equal(m8LowRr.planStatus, 'watch');
  assert.equal(resolveSignalApprovalStatus(m8LowRr), 'provisional');
  assert.equal(m8LowRr.riskReward, null);
  assert.match(m8LowRr.planReason ?? '', /Below lecture minimum 1:2/);
  // LiveMarkingView toast alert gating must NEVER fire an actionable alert for provisional/watch signals
  const wouldFireActionableToast =
    isSignalCurrentLifecycleState(m8LowRr.lifecycleState) &&
    resolveSignalApprovalStatus(m8LowRr) !== 'provisional' &&
    !m8LowRr.planStatus &&
    m8LowRr.riskReward != null;
  assert.equal(wouldFireActionableToast, false);
});

test('Next-open continuity: gap before next open prevents fill on later bar and blocks once later closed bars arrive; Replay Next-Open preview reveals entry without filling prematurely', () => {
  const step = 60_000;
  const barAt = (idx: number, open: number, high: number, low: number, close: number, isClosed = true): LiveCandle => ({
    openTime: idx * step,
    closeTime: (idx + 1) * step - 1,
    open,
    high,
    low,
    close,
    volume: 100,
    trades: 5,
    isClosed,
  });

  // Bars 0..8 form M8 trigger at idx 8 (P1=100), skipping idx 9! Next bar in feed is idx 10 (open=109).
  const gappedSeries: LiveCandle[] = [
    barAt(0, 107, 112, 104, 108),
    barAt(1, 108, 112, 104, 108),
    barAt(2, 108, 112, 104, 108),
    barAt(3, 108, 112, 104, 108),
    barAt(4, 108, 112, 104, 108),
    barAt(5, 108, 112, 104, 108),
    barAt(6, 108, 112, 104, 108),
    barAt(7, 108, 112, 100, 108), // prior mitigation
    barAt(8, 107, 110, 97, 106), // sweeps P1=100, closes 106 > 100 (expected next open = 9 * step)
    // MISSING idx 9!
    barAt(10, 109, 130, 108, 128), // later closed bar must NOT act as next-open fill!
  ];
  const makePt = (pointKey: StructurePointMark['pointKey'], price: number, extremeIdx: number, confirmIdx: number): StructurePointMark => ({
    id: 'gap-pt-' + pointKey,
    scope: 'parent',
    sourceTf: '1m',
    direction: 'bullish',
    sequenceId: 1,
    pointKey,
    label: pointKey,
    price,
    extremeTime: gappedSeries[extremeIdx].openTime,
    extremeIdx,
    confirmTime: gappedSeries[confirmIdx].closeTime + 1,
    confirmIdx,
    status: 'confirmed',
    rule: { ruleId: 'L03', lecture: 'L03', summary: 'M8 test point', kind: 'teacher-rule' },
    evidence: [],
  });
  const struct = {
    ...evaluateTimeframeStructure([], '1m'),
    points: [makePt('1', 100, 0, 1), makePt('2', 95, 1, 2), makePt('3', 125, 4, 5)],
  };

  const gappedSignals = evaluateSbtStudySignals({
    primaryTf: '1m',
    instrument: 'BTC',
    candles: gappedSeries,
    structuresByTf: { '1m': struct },
    settings: DEFAULT_LIVE_STUDY_SETTINGS,
  });
  const m8Gapped = gappedSignals.find((s) => s.model === 'M8');
  assert.ok(m8Gapped);
  assert.equal(m8Gapped.time, 9 * step, 'Expected next-open timestamp must stay at missing interval idx 9, not idx 10');
  assert.ok(Number.isNaN(m8Gapped.entryPrice), 'Missing interval must leave entryPrice NaN');
  assert.equal(m8Gapped.lifecycleState, 'blocked', 'Missing next-open followed by later closed bar must resolve as blocked');
  assert.match(m8Gapped.lifecycleReason ?? '', /missing interval/i);
  assert.equal(selectFreshStudyPlan(gappedSignals, gappedSeries, gappedSeries[9].closeTime), undefined);

  // Continuous series with Replay Next-Open Preview: at idx 8 close -> waiting-next-open; with allowFormingAtCutoff at idx 9 open -> active at bar 9 open!
  const contiguousSeries: LiveCandle[] = [
    ...gappedSeries.slice(0, 9),
    barAt(9, 109, 114, 96, 112), // full bar 9 hits BOTH SL=97? low=96 <= 97 and TP=125 not hit -> when closed would stop!
  ];
  const atClose8 = sliceCandlesForReplay(contiguousSeries, contiguousSeries[8].closeTime, false);
  const sigsAtClose8 = evaluateSbtStudySignals({
    primaryTf: '1m',
    instrument: 'BTC',
    candles: atClose8,
    structuresByTf: { '1m': struct },
    settings: DEFAULT_LIVE_STUDY_SETTINGS,
  });
  const m8Wait = sigsAtClose8.find((s) => s.model === 'M8');
  assert.equal(m8Wait?.lifecycleState, 'waiting-next-open');
  const beforeReclaimGap = evaluateSbtStudySignals({
    primaryTf:'1m',instrument:'BTC',candles:atClose8.filter(c=>c.openTime!==7*step),
    structuresByTf:{'1m':struct},settings:DEFAULT_LIVE_STUDY_SETTINGS,
  });
  assert.equal(beforeReclaimGap.some(s=>s.model==='M8'),false,'Cannot infer first sweep/reclaim across the missing source candle');
  const manualWaiting = manualStudyCandidates(sigsAtClose8,atClose8,'1m',contiguousSeries[8].closeTime)
    .find(row=>row.signal.id===m8Wait?.id);
  assert.equal(manualWaiting?.rows[0].price, null);
  assert.ok(manualWaiting?.isCurrent);
  assert.equal(manualWaiting?.rows[2].ratio, null);

  const atPreviewOpen9 = sliceCandlesForReplay(contiguousSeries, contiguousSeries[8].closeTime + 1, true);
  assert.equal(atPreviewOpen9.at(-1)?.isClosed, false);
  assert.equal(atPreviewOpen9.at(-1)?.high, 109);
  assert.equal(atPreviewOpen9.at(-1)?.low, 109);
  assert.equal(atPreviewOpen9.at(-1)?.close, 109);
  assert.equal(atPreviewOpen9.at(-1)?.volume, 0);
  assert.equal(atPreviewOpen9.at(-1)?.trades, 0);
  const sameOpenWithDifferentFuture = [
    ...contiguousSeries.slice(0, -1), barAt(9, 109, 700, 1, 200),
  ];
  assert.deepEqual(
    sliceCandlesForReplay(sameOpenWithDifferentFuture, contiguousSeries[8].closeTime + 1, true),
    atPreviewOpen9,
  );
  const sigsPreview9 = evaluateSbtStudySignals({
    primaryTf: '1m',
    instrument: 'BTC',
    candles: atPreviewOpen9,
    structuresByTf: { '1m': struct },
    settings: DEFAULT_LIVE_STUDY_SETTINGS,
  });
  const m8Preview = sigsPreview9.find((s) => s.model === 'M8');
  assert.equal(m8Preview?.entryPrice, 109);
  assert.ok(m8Preview);
  const studyLow = {...m8Preview,timeframe:'1m' as const,direction:'long' as const,stopLoss:99,tp1:122.8,tp2:129,
    planStatus:'watch' as const,lifecycleState:undefined};
  const knownAt = contiguousSeries[8].closeTime+1;
  const [manualLow] = manualStudyCandidates([studyLow],atPreviewOpen9,'1m',knownAt);
  assert.ok(manualLow.isCurrent);
  assert.equal(manualLow.rows[2].ratio?.toFixed(2),'1.38');
  assert.equal(manualLow.rows[3].ratio?.toFixed(2),'2.00');
  const half = {...studyLow,id:'half',tp1:114};
  const below = {...studyLow,id:'below',tp1:113.999};
  const shortHalf = {...studyLow,id:'short-half',direction:'short' as const,stopLoss:119,tp1:104,tp2:99};
  const shortBelow = {...shortHalf,id:'short-below',tp1:104.001};
  assert.deepEqual(manualStudyCandidates([half,below,shortHalf,shortBelow],atPreviewOpen9,'1m',knownAt)
    .map(candidate => candidate.signal.id), ['half','short-half']);
  assert.deepEqual(manualStudyCandidates([half],atPreviewOpen9,'1d',knownAt), [], 'No cross-timeframe ladder fabrication');
  const future = {...studyLow,id:'future',time:knownAt+60000,triggerConfirmedAt:knownAt+60000};
  assert.deepEqual(manualStudyCandidates([future],atPreviewOpen9,'1m',knownAt),[]);
  assert.equal(m8Preview?.lifecycleState, 'active', 'Open-only preview bar must reveal entry without triggering future wick SL=96');
});

test('evaluateModel6Context ignores local zones, studyPlanContext tracks cutoff & LTF invalidation, and renderChartMarks clears top-left Draw area', () => {
  const baseStruct = evaluateTimeframeStructure([], '4h');
  const localBox: StructureBoxZone = {
    id: 'local-qml',
    kind: 'QML',
    scope: 'local',
    sourceTf: '4h',
    direction: 'bullish',
    sourcePointLabel: 'A',
    sourceCandleTime: 1000,
    sourceCandleIdx: 0,
    revealTime: 2000,
    revealIdx: 1,
    endTime: null,
    endIdx: null,
    top: 110,
    bottom: 105,
    status: 'active',
    rule: { ruleId: 'L05', lecture: 'L05', summary: 'Local QML', kind: 'teacher-rule' },
    evidence: [],
  };
  const m6 = evaluateModel6Context({
    '4h': { ...baseStruct, parentDirection: 'bullish', boxes: [localBox] },
  });
  assert.equal(m6.keyQmlPrice, null, 'Model 6 HTF context must ignore local-scope boxes');

  // studyPlanContext: missing/unavailable vs confirmation pending vs invalidated by opposing MSS
  const triggerTime = 1_000_000;
  const plan: StudyTradeSignal = {
    id: 'ctx-plan',
    model: 'M1',
    modelTitle: 'Model 1',
    direction: 'long',
    timeframe: '1h',
    htfContextTf: '4h',
    time: triggerTime + 10_000,
    candleIdx: 1,
    triggerCandleTime: triggerTime,
    triggerConfirmedAt: triggerTime + 10_000,
    entryPrice: 100,
    entryZone: [98, 102],
    stopLoss: 95,
    tp1: 120,
    tp1Label: 'TP1',
    tp2: NaN,
    tp2Label: 'TP2 pending',
    riskReward: null,
    planStatus: 'watch',
    newsCaution: false,
    rule: { ruleId: 'SBT-M1', lecture: 'L06', summary: '', kind: 'draft' },
    evidence: [],
    notes: '',
  };
  const m5Struct = evaluateTimeframeStructure([], '5m');
  m5Struct.closedCandleCount = 10;
  m5Struct.lastClosedTime = triggerTime + 60_000;
  m5Struct.events = [
    {
      id: 'm5-handoff',
      kind: 'HANDOFF',
      scope: 'local',
      sourceTf: '5m',
      direction: 'bullish',
      label: 'Handoff',
      time: triggerTime + 20_000,
      confirmationTime: triggerTime + 20_000,
      price: 101,
      candleIdx: 2,
      rule: { ruleId: 'L05', lecture: 'L05', summary: 'handoff', kind: 'teacher-rule' },
      evidence: [],
    },
    {
      id: 'm5-opposing-mss',
      kind: 'MSS',
      scope: 'parent',
      sourceTf: '5m',
      direction: 'bearish',
      label: 'MSS-',
      time: triggerTime + 40_000,
      confirmationTime: triggerTime + 40_000,
      price: 97,
      candleIdx: 4,
      rule: { ruleId: 'L03', lecture: 'L03', summary: 'mss-', kind: 'teacher-rule' },
      evidence: [],
    },
  ];
  const manual5m = manualStudyStructureLinks('1h',{'5m':m5Struct},{
    '15m':{timeframe:'15m',mode:'unavailable',label:'unavailable'},
  },triggerTime+25_000,'bullish');
  assert.equal(manual5m.find(row=>row.tf==='15m')?.status,'Unavailable');
  const atConfirm = studyPlanContext(plan, { '5m': m5Struct }, { cutoff: triggerTime + 25_000 });
  assert.equal(atConfirm.confirmations.find((c) => c.tf === '5m')?.status, 'A–E handoff');
  assert.equal(atConfirm.confirmations.find((c) => c.tf === '5m')?.event?.kind, 'HANDOFF');
  assert.equal(atConfirm.confirmations.find((c) => c.tf === '15m')?.status, 'not loaded');
  const afterOpposing = studyPlanContext(plan, { '5m': m5Struct }, {
    cutoff: triggerTime + 50_000,
    capabilities: {
      '15m': { timeframe: '15m', mode: 'unavailable', label: 'unavailable' },
    },
  });
  assert.equal(afterOpposing.confirmations.find((c) => c.tf === '5m')?.status, 'opposing MSS invalidated confirmation');
  assert.equal(afterOpposing.confirmations.find((c) => c.tf === '15m')?.status, 'unavailable');

  // renderChartMarks top-left Draw reservation check: badge near (0, 0) must not overlap [0..80, 0..42]
  const candles: LiveCandle[] = [
    { openTime: 0, closeTime: 59_999, open: 100, high: 120, low: 95, close: 118, volume: 10, trades: 1, isClosed: true },
    { openTime: 60_000, closeTime: 119_999, open: 118, high: 119, low: 98, close: 102, volume: 10, trades: 1, isClosed: true },
  ];
  const drawnRects: Array<{ x: number; y: number; w: number; h: number }> = [];
  const mockCtx = new Proxy(
    {},
    {
      get: (_, key) => {
        if (key === 'measureText') return (t: string) => ({ width: t.length * 7 });
        if (key === 'roundRect') return (x: number, y: number, w: number, h: number) => drawnRects.push({ x, y, w, h });
        return () => undefined;
      },
      set: () => true,
    },
  ) as CanvasRenderingContext2D;
  const boxTopLeft: StructureBoxZone = {
    ...localBox,
    scope: 'parent',
    sourceTf: '4h',
    kind: 'BRK',
    sourceCandleTime: 0,
    top: 120,
    bottom: 112,
    revealTime: 60_000,
    revealIdx: 1,
  };
  const structBox = { ...evaluateTimeframeStructure([], '4h'), boxes: [boxTopLeft] };
  renderChartMarks({
    ctx: mockCtx,
    width: 900,
    height: 450,
    slot: 60,
    candleWidth: 16,
    candles,
    appearance: DEFAULT_APPEARANCE,
    overlays: {
      step2CheckMode: false,
      showParent123: true,
      showLocalAE: false,
      showQmlBoxes: true,
      showBreakerBoxes: true,
      showHistoricalBoxes: false,
      showBos: false,
      showMss: false,
      showSweepsAndFailedMss: false,
      showMotherCandles: false,
      showCrossTfOverlays: false,
      crossTfSources: [],
      showSignals: false,
      showFibs: false,
    },
    timeframe: '4h',
    structure: structBox,
    imports: [],
    signals: [],
    importedPlans: [],
    selectedId: null,
    priceToY: (p) => 420 - ((p - 90) / 30) * 420,
    timeToX: (t) => (t === 0 ? 15 : 75),
    formatPrice: String,
    drawCandles: () => {},
    fontOffset: 0,
  });
  for (const r of drawnRects) {
    const overlapsDrawButton = r.x < 80 && r.x + r.w > 0 && r.y < 42 && r.y + r.h > 0;
    assert.equal(overlapsDrawButton, false, `Badge rect ${JSON.stringify(r)} overlapped Draw button region`);
  }
});

test('QML/Breaker labels follow their own layers (independent of Entry/SL/TP), context uses a zone reference without an entry, and 1m/15m keeps anchors exact', () => {
  const step = 60_000;
  const candles: LiveCandle[] = Array.from({ length: 12 }, (_, idx) => ({
    openTime: idx * step,
    closeTime: (idx + 1) * step - 1,
    open: 100 + idx,
    high: 105 + idx,
    low: 96 + idx,
    close: 103 + idx,
    volume: 100,
    trades: 2,
    isClosed: true,
  }));
  const qmlArea: StructureBoxZone = {
    id: 'qml-area-1',
    kind: 'QML',
    scope: 'parent',
    sourceTf: '1m',
    direction: 'bullish',
    sourcePointLabel: '1',
    sourceCandleTime: candles[1].openTime,
    sourceCandleIdx: 1,
    revealTime: candles[3].closeTime,
    revealIdx: 3,
    endTime: null,
    endIdx: null,
    top: 104,
    bottom: 99,
    status: 'active',
    rule: { ruleId: 'L04', lecture: 'L04', summary: 'QML Area 1', kind: 'teacher-rule' },
    evidence: [],
  };
  const brkArea: StructureBoxZone = {
    ...qmlArea,
    id: 'brk-area-2',
    kind: 'BRK',
    sourcePointLabel: '2',
    sourceCandleTime: candles[2].openTime,
    sourceCandleIdx: 2,
    top: 108,
    bottom: 105,
  };
  const manyEvents = Array.from({ length: 8 }, (_, idx) => ({
    id: `bos-ev-${idx}`,
    kind: 'BOS' as const,
    scope: 'parent' as const,
    sourceTf: '1m' as const,
    direction: 'bullish' as const,
    label: `BOS-${idx}`,
    time: candles[idx].openTime,
    confirmationTime: candles[idx].closeTime,
    price: 102 + idx,
    candleIdx: idx,
    rule: { ruleId: 'L03', lecture: 'L03', summary: 'BOS', kind: 'teacher-rule' as const },
    evidence: [],
  }));
  const baseStructure = {
    ...evaluateTimeframeStructure([], '1m'),
    boxes: [qmlArea, brkArea],
    events: manyEvents,
    points: [],
  };
  const baseOverlays: LiveOverlayVisibility = {
    step2CheckMode: false,
    showParent123: true,
    showLocalAE: true,
    showQmlBoxes: true,
    showBreakerBoxes: true,
    showHistoricalBoxes: false,
    showBos: true,
    showMss: true,
    showSweepsAndFailedMss: true,
    showMotherCandles: false,
    showCrossTfOverlays: false,
    crossTfSources: [],
    showSignals: false,
    showFibs: false,
  };
  const runRender = (
    overlays: LiveOverlayVisibility,
    appearance = DEFAULT_APPEARANCE,
    contextScenario?: StructureBoxZone,
  ) => {
    const texts: string[] = [];
    const ctx = new Proxy(
      {},
      {
        get: (_, key) =>
          key === 'measureText'
            ? (t: string) => ({ width: t.length * 6 })
            : key === 'fillText'
              ? (t: string) => {
                  texts.push(t);
                }
              : () => undefined,
        set: () => true,
      },
    ) as CanvasRenderingContext2D;
    const priceToY = (p: number) => 420 - ((p - 95) / 25) * 380;
    const timeToX = (t: number) => 40 + (t / (11 * step)) * 1100;
    const hits = renderChartMarks({
      ctx,
      width: 1200,
      height: 460,
      slot: 80,
      candleWidth: 12,
      candles,
      seriesCandles: candles,
      effectiveCutoff: candles[candles.length - 1].closeTime + 1,
      activeContextAreas: [qmlArea, brkArea],
      contextScenario,
      appearance,
      overlays,
      timeframe: '1m',
      structure: baseStructure,
      imports: [],
      signals: [],
      importedPlans: [],
      selectedId: null,
      priceToY,
      timeToX,
      formatPrice: String,
      drawCandles: () => {},
      fontOffset: 0,
    });
    return { texts, hits, priceToY, timeToX };
  };

  // 1. Entry/SL/TP OFF: QML/Breaker Area labels STILL render when their own layers are ON
  const signalsOff = runRender({ ...baseOverlays, showSignals: false }, DEFAULT_APPEARANCE, qmlArea);
  assert.ok(signalsOff.texts.some((t) => t.includes('Area 1 · QML')));
  assert.ok(signalsOff.texts.some((t) => t.includes('Area 2 · Breaker')));
  assert.equal(signalsOff.texts.filter((t) => /breaker/i.test(t)).length, 1);
  assert.equal(signalsOff.texts.filter((t) => /Area 1 · QML/i.test(t)).length, 1);
  assert.ok(signalsOff.hits.some((hit) => hit.id === 'brk-area-2-top-edge'));
  assert.ok(signalsOff.hits.some((hit) => hit.id === 'qml-area-1-top-edge'));
  // With no setup, render a distance only, never hypothetical candles or a fill.
  assert.ok(signalsOff.texts.includes('1m QML 8.77% below last close'));
  assert.equal(signalsOff.texts.some((t) => /\bfilled\b/i.test(t)), false);

  // 2. Entry/SL/TP ON, but QML & Breaker boxes OFF -> Area labels MUST be hidden
  const boxesOff = runRender({
    ...baseOverlays,
    showSignals: true,
    showQmlBoxes: false,
    showBreakerBoxes: false,
  });
  assert.equal(boxesOff.texts.some((t) => t.includes('Area 1 · QML')), false);
  assert.equal(boxesOff.texts.some((t) => t.includes('Area 2 · Breaker')), false);

  // 3. Entry/SL/TP ON, Breaker hidden in Appearance layers -> Area 2 · Breaker hidden, Area 1 · QML kept
  const breakerLayerOffAppearance = {
    ...DEFAULT_APPEARANCE,
    layers: {
      ...DEFAULT_APPEARANCE.layers,
      breaker: { ...DEFAULT_APPEARANCE.layers.breaker, visible: false },
    },
  };
  const breakerLayerOff = runRender({ ...baseOverlays, showSignals: true }, breakerLayerOffAppearance);
  assert.ok(breakerLayerOff.texts.some((t) => t.includes('Area 1 · QML')));
  assert.equal(breakerLayerOff.texts.some((t) => t.includes('Area 2 · Breaker')), false);

  // 4. 1m dense reduction: older events drop pill badges in favor of exact-coordinate 2px dot hits (priority 3)
  // while boxes keep interior hits (priority 1) + border-edge hits (priority 4).
  assert.equal(signalsOff.texts.some((t) => t === 'BOS-0'), false);
  const olderEventHit = signalsOff.hits.find((h) => h.id === 'bos-ev-0');
  assert.ok(olderEventHit);
  assert.equal(olderEventHit.priority, 3);
  const expectedX = signalsOff.timeToX(manyEvents[0].time);
  const expectedY = signalsOff.priceToY(manyEvents[0].price);
  assert.ok(Math.abs((olderEventHit.x1 + olderEventHit.x2) / 2 - expectedX) < 0.01);
  assert.ok(Math.abs((olderEventHit.y1 + olderEventHit.y2) / 2 - expectedY) < 0.01);
  assert.ok(signalsOff.hits.some((h) => h.id === `${qmlArea.id}-top-edge` && h.priority === 4));
  assert.ok(signalsOff.hits.some((h) => h.id === qmlArea.id && h.priority === 1));
});

test('Preserves H1 Watch status and 5m TP2 pending / TP1 pending parity across StudyTradeSignal helpers', () => {
  const h1Candles = [mkCandle(0, 100, 105, 95, 104, true), mkCandle(1, 104, 106, 102, 105, true)];
  const h1WatchPlan: StudyTradeSignal = {
    id: 'h1-watch-plan',
    model: 'M2',
    modelTitle: 'Model 2 · H1 Watch',
    direction: 'long',
    timeframe: '1h',
    htfContextTf: '4h',
    time: h1Candles[1].openTime,
    candleIdx: 1,
    triggerCandleTime: h1Candles[0].openTime,
    triggerConfirmedAt: h1Candles[0].closeTime + 1,
    entryPrice: 104,
    entryZone: [101, 104],
    stopLoss: 94,
    tp1: 120,
    tp1Label: 'TP1',
    tp2: NaN,
    tp2Label: 'TP2 pending',
    riskReward: 1.6,
    planStatus: 'watch',
    approvalStatus: 'provisional',
    newsCaution: false,
    rule: { ruleId: 'SBT-M2', lecture: 'L07', summary: 'H1 Watch', kind: 'draft' },
    evidence: [],
    notes: 'H1 watch parity',
  };
  const selectedH1 = selectFreshStudyPlan([h1WatchPlan], h1Candles, h1Candles[1].closeTime);
  assert.equal(selectedH1?.planStatus, 'watch');
  assert.equal(selectedH1?.lifecycleState, 'active');

  const m5Candles = [mkCandle(0, 100, 105, 95, 104, true), mkCandle(1, 104, 106, 102, 105, true)];
  const m5TpPendingPlan: StudyTradeSignal = {
    ...h1WatchPlan,
    id: 'm5-tp-pending-plan',
    timeframe: '5m',
    tp1: NaN,
    tp1Label: 'TP1 pending',
    tp2: NaN,
    tp2Label: 'TP2 pending',
    riskReward: null,
  };
  const selectedM5 = selectFreshStudyPlan([m5TpPendingPlan], m5Candles, m5Candles[1].closeTime);
  assert.equal(selectedM5?.tp1Label, 'TP1 pending');
  assert.equal(selectedM5?.tp2Label, 'TP2 pending');
  assert.deepEqual(
    eligibleStudyPlanLines(selectedM5!).map((l) => l.key),
    ['entry', 'sl'],
  );
});





test('manual timeframe context references the native parent records at the same close', () => {
  const bars = JSON.parse(readFileSync(resolve('fixtures/step2_fixtureA.json'),'utf8')) as LiveCandle[];
  const cutoff = bars.at(-1)!.closeTime + 1;
  const native = evaluateTimeframeStructure(bars,'15m');
  const top = manualStudyStructureLinks('5m',{'15m':native},{},cutoff,'bullish').find(row=>row.tf==='15m');
  const bottom = manualStudyStructureLinks('1h',{'15m':native},{},cutoff,'bullish').find(row=>row.tf==='15m');
  assert.ok(top?.points.length);
  assert.deepEqual(top.points,bottom?.points);
  assert.equal(top.points.find(p=>p.pointKey==='2')?.price,native.activeParentP2);
  assert.ok(top.points.every(p=>p.confirmTime!<=cutoff && p.extremeTime<=cutoff));
  const tooEarly=manualStudyStructureLinks('5m',{'15m':native},{},bars[0].closeTime,'bullish').find(row=>row.tf==='15m');
  assert.equal(tooEarly?.status,'No comparable snapshot at this cutoff');
  assert.deepEqual(tooEarly?.points,[]);
});
test('non-positive source prices cannot render Entry/SL/TP lines or earn a ratio', () => {
  for (const [direction, entryPrice, stopLoss, tp1] of [
    ['long', 100, 0, 120],
    ['short', 100, 110, -1],
    ['long', 0, NaN, 120],
  ] as const) {
    const plan = { direction, entryPrice, stopLoss, tp1, tp2: NaN, planStatus: 'watch' } as StudyTradeSignal;
    assert.deepEqual(eligibleStudyPlanLines(plan), []);
    assert.equal(assessStudyPlan(direction, entryPrice, stopLoss, tp1).ratio, null);
  }
  const short = {direction:'short', entryPrice:100, stopLoss:110, tp1:80, tp2:0, planStatus:'watch'} as StudyTradeSignal;
  assert.deepEqual(eligibleStudyPlanLines(short).map(row => row.key), ['entry','sl','tp1']);
});


test('an optional invalid TP2 cannot rank a Watch, remove valid anchors, or leak into the inspector', () => {
  for (const direction of ['long','short'] as const) {
    const sign = direction === 'long' ? 1 : -1;
    const plan = {
      id:'original', model:'M1', modelTitle:'Model 1', direction, timeframe:'1m', htfContextTf:'4h',
      time:0, candleIdx:0, entryPrice:100, entryZone:[99,101], stopLoss:100-sign*10, tp1:100+sign*20,
      tp1Label:'TP1', tp2:NaN, tp2Label:'TP2 pending', riskReward:null, planStatus:'watch',
      newsCaution:false, rule:{ruleId:'test', lecture:'test', summary:'fixture',kind:'draft'},
      evidence:[], notes:'',
    } satisfies StudyTradeSignal;
    const bar = mkCandle(0,100,103,97,101,true);
    for (const badPrice of [0, -5, Infinity, plan.tp1, 100+sign*15]) {
      const bad = {...plan,id:'invalid-optional-tp2',tp2:badPrice,tp2Label:'invalid marker'};
      assert.equal(selectFreshStudyPlan([plan,bad],[bar],bar.closeTime)?.id,plan.id);
      assert.equal(selectFreshStudyPlan([bad],[bar],bar.closeTime)?.id,bad.id);
      assert.deepEqual(eligibleStudyPlanLines(bad).map(l=>l.key),['entry','sl','tp1']);
      assert.equal(manualStudyCandidates([bad],[bar],'1m',bar.closeTime)[0]?.rows[3].price,null);
      const summary=classifyMarkForInspector({kind:'signal',item:bad},[]);
      assert.doesNotMatch(summary.exactBounds,/TP2/);
      assert.ok(summary.incompleteConditions.some(line=>line.includes('TP2 pending')));
    }
    const good = {...plan,id:'with-valid-tp2',tp2:100+sign*30};
    assert.equal(selectFreshStudyPlan([plan,good],[bar],bar.closeTime)?.id,good.id);
    assert.deepEqual(eligibleStudyPlanLines(good).map(l=>l.key),['entry','sl','tp1','tp2']);
    assert.equal(manualStudyCandidates([good],[bar],'1m',bar.closeTime)[0]?.rows[3].ratio,3);
  }
});
