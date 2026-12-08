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
