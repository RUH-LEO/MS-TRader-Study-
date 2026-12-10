import assert from 'node:assert/strict';
import test from 'node:test';
import { assessStudyPlan, eligibleStudyPlanLines, selectContextAreas, selectFreshStudyPlan } from './signalsAndOverlays';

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
  assert.deepEqual(eligibleStudyPlanLines({...withPip,tp2:100}),[]);
  const [pendingTarget] = run([pointOne, pointTwo, { ...pointThree, confirmIdx: 10 }]);
  assert.ok(pendingTarget);
  const departure = {...bars[9], openTime: bars[9].closeTime + 1,
    closeTime: bars[9].closeTime + 60_000, low: 124, high: 130, close: 128};
  assert.equal(selectFreshStudyPlan([pendingTarget], bars, pendingTarget.time)?.id, pendingTarget.id);
  assert.equal(selectFreshStudyPlan([pendingTarget], [...bars, departure], departure.closeTime), undefined);
  assert.equal(pendingTarget.tp1Label, 'TP1 pending');
  assert.equal(run([pointTwo, pointThree]).length, 0);
});

test('native context areas remain visible while waiting and retire on a full fill only at the closed replay cutoff', () => {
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
  const structure = {...evaluateTimeframeStructure([], '4h'), boxes:[box('QML',100,105),box('BRK',90,95)]};
  assert.deepEqual(selectContextAreas(structure,candles,119).map(area=>area.kind),['QML','BRK']);
  assert.deepEqual(selectContextAreas(structure,candles,179).map(area=>area.kind),['BRK']);
  assert.deepEqual(selectContextAreas(structure,[candles[0],{...candles[1],isClosed:false}],179).map(area=>area.kind),['QML','BRK']);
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

test('signals stop at opposing MSS, M7 resolves TP1, M3 preserves retries, P3 extreme fallback works, and stopBufferPips stays ignored', () => {
  const candles: LiveCandle[] = [
    mkCandle(0, 100, 110, 99, 108),  // source P1=110, bullish QML? Let's make bearish P1/P2/P3 first:
    mkCandle(1, 108, 109, 103, 104),
    mkCandle(2, 104, 105, 101, 103), // FVG left
    mkCandle(3, 103, 103.5, 96, 97), // FVG mid (bearish)
    mkCandle(4, 97, 99, 92, 93),     // FVG right: left.low=101, c.high=99 => FVG 99..101 inside QML
    mkCandle(5, 93, 94, 88, 89),     // P3 extreme low = 88, close = 89
    // Bar 6 touches FVG 99..101 but closes above overlap top (101.5) -> must NOT lock M3 done!
    mkCandle(6, 96, 102, 95, 101.5),
    // Bar 7 touches FVG 99..101 and closes <= overlap top (100.2) -> triggers M3 for next open (bar 8)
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
  assert.ok(m3 && m3NoBuf, 'M3 should fire on bar 7 qualifying close after bar 6 non-qualifying touch');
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

test('M7 resolves external confirmed P3 wick for TP1 and P3 extreme fallback avoids false invalid TP1', () => {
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
  assert.equal(m7Signals[0].tp1, 125, 'M7 should resolve external confirmed swing high wick as TP1');
  assert.equal(m7Signals[0].planStatus, 'watch');

  // P3 extreme fallback test: P3 candle has high=120 but close=105 (below entry=110) -> must use 120, not emit invalid
  const bars2: LiveCandle[] = [
    mkCandle(0, 100, 108, 99, 106),
    mkCandle(1, 106, 107, 100, 101),
    mkCandle(2, 101, 120, 100, 105), // P3 extreme=120, close=105
    mkCandle(3, 105, 106, 101, 102),
    mkCandle(4, 110, 111, 105, 109), // touch BRK at open=110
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
  const m1Fallback = evaluateSbtStudySignals({
    primaryTf: '15m',
    candles: bars2,
    structuresByTf: { '15m': { ...base, points: pts2, boxes: [brk2] } },
    settings: DEFAULT_LIVE_STUDY_SETTINGS,
  }).find((s) => s.model === 'M1');
  assert.ok(m1Fallback);
  assert.equal(m1Fallback.tp1, 120, 'M1 should fall back to P3 extreme price when P3 close is behind entry');
  assert.notEqual(m1Fallback.planStatus, 'invalid');
});
