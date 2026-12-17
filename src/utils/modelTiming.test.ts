import test from 'node:test';
import assert from 'node:assert/strict';
import type { AutoFib, LiveCandle, StructureBoxZone, StructurePointMark, TimeframeStructureResult } from '../types/liveMarking';
import { DEFAULT_LIVE_STUDY_SETTINGS, evaluateTimeframeStructure } from './structureEngine';
import { eligibleStudyPlanLines, evaluateModel6Context, evaluateSbtStudySignals, selectFreshStudyPlan } from './signalsAndOverlays';
import { manualStudyCandidates } from './manualStudyDisplay';

const tf = '1m';
const step = 60_000;
const rule = { ruleId: 'fixture', lecture: 'test', summary: 'Synthetic example', kind: 'draft' } as const;
function bar(i: number, open: number, high: number, low: number, close: number): LiveCandle {
  return { openTime: i * step, closeTime: (i + 1) * step - 1, open, high, low, close,
    isClosed: true, trades: 1, volume: 10 };
}
function generate(candles: LiveCandle[], structure = evaluateTimeframeStructure(candles, tf)) {
  return evaluateSbtStudySignals({ primaryTf: tf, candles, structuresByTf: { [tf]: structure },
    settings: DEFAULT_LIVE_STUDY_SETTINGS });
}
function point(key: '1' | '2' | '3', price: number, extremeIdx: number, confirmIdx: number,
  direction: 'bullish' | 'bearish' = 'bullish'): StructurePointMark {
  return { id: 'p' + key, scope: 'parent', sourceTf: tf, direction, sequenceId: 1, pointKey: key, label: key,
    price, extremeTime: extremeIdx * step, extremeIdx, confirmIdx,
    confirmTime: (confirmIdx + 1) * step, status: 'confirmed', rule, evidence: [] };
}

test('rewinding a later M8 snapshot cannot disclose the next open or its effect on risk in either display', () => {
  const prefix = [
    bar(0, 96, 105, 95.5, 104), bar(1, 104, 104.2, 98, 99), bar(2, 99, 99.5, 95, 96),
    bar(3, 96, 108, 95.8, 107), bar(4, 107, 112, 106.5, 111.5), bar(5, 111.5, 111.8, 105, 105),
    bar(6, 106, 109, 103, 107),
  ];
  const cutoff = prefix.at(-1)!.closeTime;
  const expected = generate(prefix).find(s => s.model === 'M8')!;
  assert.equal(expected.lifecycleState, 'waiting-next-open');
  for (const open of [108, 112, 101]) {
    const full = [...prefix, bar(7, open, open + 1, open - 1, open)];
    const later = generate(full).find(s => s.id === expected.id)!;
    assert.equal(later.entryPrice, open);
    for (const [bars, at] of [[full, cutoff], [prefix, cutoff + 1]] as const) {
      const rewind = selectFreshStudyPlan([later], bars, at)!;
      const [manual] = manualStudyCandidates([later], bars, tf, at);
      for (const result of [rewind, manual.signal]) {
        assert.equal(result.lifecycleState, 'waiting-next-open');
        assert.deepEqual(eligibleStudyPlanLines(result), []);
        assert.equal(result.entryPrice, NaN);
        assert.equal(result.planStatus, expected.planStatus);
        assert.deepEqual(result.entryZone, expected.entryZone);
        assert.equal(result.stopEvidence?.distance, null);
        assert.equal(result.riskReward, null);
        assert.equal(result.notes, expected.notes);
        assert.equal(result.planReason, expected.planReason);
      }
    }
    assert.equal(later.entryPrice, open, 'preserve the actual later record');
  }
});

test('M1 uses extension and overlap evidence available at touch start, before closing confirmation or invalidation', () => {
  const candles = [
    bar(0, 99, 100, 95, 98), bar(1, 98, 108, 97, 107), bar(2, 107, 116, 105, 115),
    bar(3, 115, 115, 106, 107), bar(4, 107, 123, 99, 122),
  ];
  const box: StructureBoxZone = { id: 'brk', kind: 'BRK', scope: 'parent', sourceTf: tf, direction: 'bullish',
    sourcePointLabel: '2', sourceCandleTime: 0, sourceCandleIdx: 0, revealTime: 2 * step, revealIdx: 1,
    top: 100, bottom: 95, status: 'active', endTime: null, endIdx: null, rule, evidence: [] };
  const overlap: StructureBoxZone = { ...box, id: 'qml', kind: 'QML', direction: 'bearish',
    sourcePointLabel: '1', top: 121, bottom: 119 };
  const extension: AutoFib = { id: 'ext', kind: 'FIB-06', sourceTf: tf, scope: 'local', direction: 'bullish',
    status: 'confirmed', triggerTime: 3 * step, confirmedTime: 4 * step, historical: false,
    levels: [{ price: 120, ratio: 1 }], anchors: [] };
  const target = (fib: AutoFib, zone = overlap) => {
    const structure: TimeframeStructureResult = { ...evaluateTimeframeStructure([], tf),
      points: [point('2', 95, 0, 1), point('3', 116, 2, 3)], boxes: [box, zone], autoFibs: [fib] };
    return generate(candles, structure).find(s => s.model === 'M1')!.tp2;
  };
  assert.equal(target(extension), 120);
  assert.equal(target({ ...extension, confirmedTime: 5 * step }), NaN);
  assert.equal(target(extension, { ...overlap, status: 'historical', endIdx: 4, invalidatedAt: 5 * step }), 120);
});

test('M7 and M8 require a sweep even when the reclaim comes one bar later', () => {
  for (const bearish of [false, true]) for (const model of ['M7', 'M8'] as const) {
    const direction = bearish ? 'bearish' : 'bullish';
    const level = model === 'M7' ? 90 : 100;
    const px = (value: number) => bearish ? 200 - value : value;
    const structure: TimeframeStructureResult = { ...evaluateTimeframeStructure([], tf), parentDirection: direction,
      points: [point('1', px(100), 0, 2, direction), point('2', px(90), 1, 2, direction)] };
    const signal = (first: LiveCandle) => {
      const candles = [
        bar(0, 98, 100, 95, 98), bar(1, 98, 99, 90, 94), bar(2, 94, 106, 94, 105),
        bar(3, 105, 110, level, 108), first, bar(5, level - 1, 105, level - 2, 104),
      ].map(c => bearish ? { ...c, open: px(c.open), close: px(c.close), low: px(c.high), high: px(c.low) } : c);
      return generate(candles, structure).find(s => s.model === model);
    };
    assert.ok(signal(bar(4, 108, 109, level - 4, level - 1)));
    assert.equal(signal(bar(4, level - 2, level - 1, level - 4, level - 1)), undefined);
  }
});

test('M6 separates current parent areas from opposing references and drops stale higher-timeframe evidence', () => {
  const hour = step * 60, day = hour * 24;
  const timed = (idx: number, duration: number, open: number, high: number, low: number, close: number) =>
    ({ ...bar(idx, open, high, low, close), openTime: idx * duration, closeTime: (idx + 1) * duration - 1 });
  const days = [timed(0, day, 105, 110, 98, 100), timed(1, day, 100, 121, 99, 120), timed(2, day, 120, 125, 115, 123)];
  const hours = [timed(72, hour, 123, 124, 111, 113)];
  const h4 = evaluateTimeframeStructure([timed(17, 4 * hour, 121, 125, 115, 123)], '4h');
  const opposite: StructureBoxZone = { id: 'opp', kind: 'BRK', scope: 'parent', sourceTf: '4h', direction: 'bearish',
    sourcePointLabel: '2', sourceCandleTime: 0, sourceCandleIdx: 0, revealTime: 68 * hour, revealIdx: 0,
    top: 130, bottom: 128, status: 'active', endTime: null, endIdx: null, rule, evidence: [] };
  const owner: StructureBoxZone = { ...opposite, id: 'own', direction: 'bullish', top: 111, bottom: 109 };
  const context = (lastClosedTime: number) => evaluateModel6Context({
    '1d': evaluateTimeframeStructure(days, '1d'), '1h': evaluateTimeframeStructure(hours, '1h'),
    '4h': { ...h4, lastClosedTime, parentDirection: 'bullish', boxes: [owner, opposite] },
  }, { '1d': days, '1h': hours }, 73 * hour);
  const current = context(72 * hour);
  assert.equal(current.keyBreakerPrice, 110);
  assert.match(current.blocks!.watches[0].opposing!, /4h BRK 128–130/);
  const stale = context(68 * hour);
  assert.equal(stale.keyBreakerPrice, null);
  assert.equal(stale.blocks!.watches[0].opposing, undefined);
});
