import assert from 'node:assert/strict';
import test from 'node:test';
import type { LiveCandle } from '../types/liveMarking';
import { updateCourseReturns } from './courseReturns';
import { DEFAULT_LIVE_STUDY_SETTINGS, evaluateTimeframeStructure } from './structureEngine';

const settings = { ...DEFAULT_LIVE_STUDY_SETTINGS, wickFilterEnabled: false };
const bars = (rows: number[][]): LiveCandle[] => rows.map(([open, high, low, close], i) => ({
  open, high, low, close, openTime: (i + 1) * 300000, closeTime: (i + 2) * 300000 - 1,
  isClosed: true, trades: 1, volume: 1,
}));
const shift = [
  [100, 110, 99, 106], [106, 107, 100, 101], [101, 102, 97, 98], [98, 99, 95, 97],
  [97, 112, 96, 111], [111, 122, 110, 118], [118, 119, 112, 113], [113, 114, 108, 109],
  [109, 109, 92, 93], [93, 94, 89, 90],
];
const replacement = [
  [90, 91, 84, 86], [86, 88, 85, 87], [87, 91, 86, 90], [90, 93, 89, 92],
  [92, 92, 82, 83], [83, 84, 79, 80], [80, 84, 80, 82], [82, 86, 81, 85],
];
const run = (rows: LiveCandle[]) => evaluateTimeframeStructure(rows, '5m', settings);
const mirror = (rows: LiveCandle[]) => rows.map(c => ({
  ...c, open: 220 - c.open, high: 220 - c.low, low: 220 - c.high, close: 220 - c.close,
}));

for (const bullish of [true, false]) {
  const rows = bars([...shift, ...replacement]);
  const candles = bullish ? mirror(rows) : rows;
  const side = bullish ? 'bullish' : 'bearish';
  test(side + ' shift reveals three independent areas at the second close only', () => {
    const first = candles.slice(0, 9);
    const one = run(first);
    assert.ok(one.pendingMss);
    const confirmed = run(candles.slice(0, 10));
    const group = confirmed.courseReturnGroups?.[0];
    assert.ok(group);
    assert.equal(group.direction, side);
    assert.equal(group.revealTime, candles[9].closeTime + 1);
    assert.deepEqual(group.areas.map(a => [a.kind, a.bottom, a.top]), bullish
      ? [['BRK', 122, 125], ['QML', 110, 114], ['DBL', 98, 109]]
      : [['BRK', 95, 98], ['QML', 106, 110], ['DBL', 111, 122]]);
    assert.equal(confirmed.courseDoubleReturns?.[0], group.areas[2]);
    assert.deepEqual(confirmed.boxes, one.boxes);
    assert.ok(confirmed.boxes.every(b => b.status === 'historical'));
    for (const [k, area] of group.areas.entries()) {
      assert.equal(area.revealTime, group.revealTime);
      assert.equal(area.sourceCandleTime, candles[[3, 0, 5][k]].openTime);
      assert.equal(area.status, 'active');
      assert.ok(confirmed.points.some(p => p.id === area.sourcePointId));
    }
    assert.deepEqual(run([...first, { ...candles[9], isClosed: false }]).courseReturnGroups, []);
    assert.deepEqual(run(first).courseReturnGroups, []);
  });

  test(side + ' untouched group expires only at confirmed replacement P3', () => {
    const before = run(candles.slice(0, -1));
    assert.ok(before.points.some(p => p.pointKey === '3?'));
    assert.equal(before.courseReturnGroups?.[0].status, 'active');
    const after = run(candles);
    const group = after.courseReturnGroups![0];
    assert.equal(group.firstTouchAt, undefined);
    assert.equal(group.expiredAt, candles[17].closeTime + 1);
    assert.equal(group.status, 'historical');
    assert.equal(group.replacementPointId, after.points.find(p => p.pointKey === '3' && p.sequenceId === 2)?.id);
    for (const area of group.areas) {
      assert.equal(area.status, 'historical');
      assert.equal(area.endTime, candles[17].openTime);
      assert.equal(area.endIdx, 17);
      assert.match(area.invalidationReason!, /untouched/i);
    }
  });
}

test('wick touching the edge protects the whole group, including an ambiguous replacement candle', () => {
  for (const i of [13, 17]) {
    const candles = bars([...shift, ...replacement]);
    candles[i].high = 95;
    const group = run(candles).courseReturnGroups![0];
    assert.equal(group.firstTouchAt, candles[i].closeTime + 1);
    assert.equal(group.ambiguousAt, i === 17 ? group.firstTouchAt : undefined);
    assert.equal(group.expiredAt, undefined);
    assert.deepEqual(group.areas.map(a => a.status), ['tested', 'active', 'active']);
  }
});

test('each area retains its first touch even on a closing violation, double requires two closes', () => {
  const candles = bars([...shift, [90, 100, 89, 99], [99, 109, 98, 108], [108, 124, 107, 123], [123, 125, 120, 124]]);
  const first = run(candles.slice(0, -1)).courseReturnGroups![0];
  assert.deepEqual(first.areas.map(a => a.status), ['historical', 'historical', 'tested']);
  const last = run(candles).courseReturnGroups![0];
  assert.deepEqual(last.areas.map(a => a.touchedAt), [10, 11, 12].map(i => candles[i].closeTime + 1));
  assert.deepEqual(last.areas.map(a => a.endIdx), [10, 12, 13]);
  const off = evaluateTimeframeStructure(candles, '5m', { ...settings, boxInvalidation: false });
  assert.deepEqual(off.courseReturnGroups![0].areas.map(a => a.status), ['tested', 'tested', 'tested']);
});

test('an unfinished rolled sequence cannot borrow the previous P3', () => {
  const x = run(bars([...shift.slice(0, 8), [109, 125, 108, 124], [100, 103, 98, 101], [98, 102, 97, 100]]));
  assert.ok(x.events.some(e => e.kind === 'MSS' && e.fibOriginDeveloping));
  assert.equal(x.courseReturnGroups?.[0].status, 'pending');
  assert.match(x.courseReturnGroups![0].reason!, /P3/);
  assert.deepEqual(x.courseReturnGroups![0].areas, []);
  assert.deepEqual(x.courseDoubleReturns, []);
});

test('a roll supplies its own P1 and P2, and only the later P3 supplies the double', () => {
  const candles = bars([...shift.slice(0, 8), [109, 125, 108, 124], [124, 130, 120, 128],
    [128, 130, 117, 118], [118, 122, 110, 114], [114, 115, 98, 99], [99, 101, 96, 98]]);
  const result = run(candles);
  const group = result.courseReturnGroups![0];
  assert.equal(group.sourceSequenceId, 2);
  assert.deepEqual(group.areas.map(a => a.sourceCandleIdx), [8, 5, 10]);
  assert.equal(group.areas[1].sourcePointId, result.points.find(p => p.pointKey === '3.1')!.id);
  assert.deepEqual(group.areas.slice(0, 2).map(a => a.sourceBoxId), [result.boxes[3].id, result.boxes[2].id]);
});

test('a local, foreign-timeframe or earlier P3 never retires a parent group', () => {
  const candles = bars([...shift, ...replacement]);
  const p3 = run(candles).points.find(p => p.pointKey === '3' && p.sequenceId === 2)!;
  for (const change of [{ scope: 'local' }, { sourceTf: '15m' }, { sequenceId: 1 }] as const) {
    const groups = run(candles.slice(0, 10)).courseReturnGroups!;
    updateCourseReturns(groups, candles, [{ ...p3, ...change }], true);
    assert.equal(groups[0].status, 'active');
    assert.equal(groups[0].replacementPointId, undefined);
  }
});

test('a simultaneous confirmation on another timeframe cannot mask the qualified replacement', () => {
  const candles = bars([...shift, ...replacement]);
  const p3 = run(candles).points.find(p => p.pointKey === '3' && p.sequenceId === 2)!;
  const groups = run(candles.slice(0, 10)).courseReturnGroups!;
  updateCourseReturns(groups, candles, [p3, {...p3, sourceTf:'15m', id:'foreign'}], true);
  assert.equal(groups[0].replacementPointId, p3.id);
  assert.equal(groups[0].expiredAt, p3.confirmTime);
});

test('incomplete evidence cannot prove either a source or a touch-free interval', () => {
  const source = bars(shift);
  source[3].hasConflict = true;
  const pending = run(source).courseReturnGroups![0];
  assert.equal(pending.status, 'pending');
  assert.deepEqual(pending.areas, []);

  const candles = bars([...shift, ...replacement]);
  const p3 = run(candles).points.find(p => p.pointKey === '3' && p.sequenceId === 2)!;
  const groups = run(candles.slice(0, 10)).courseReturnGroups!;
  candles[13] = { ...candles[13], high: 100, hasConflict: true };
  updateCourseReturns(groups, candles, [p3], true);
  assert.equal(groups[0].firstTouchAt, undefined);
  assert.equal(groups[0].expiredAt, undefined);
  assert.match(groups[0].reason!, /missing candles/i);
});

test('only a simultaneous handoff gives C/D priority without introducing model boxes', () => {
  const candles = bars([
    [96, 105, 95.5, 104], [104, 104.2, 98, 99], [99, 99.5, 95, 96], [96, 108, 95.8, 107],
    [107, 120, 106.5, 119], [119, 119.2, 113, 114], [114, 114, 108, 109], [109, 112, 108.5, 111.5],
    [111.5, 113.5, 111, 113], [113, 114.5, 112, 114], [114, 114.2, 109, 109.5], [109.5, 109.8, 92, 103],
    [103, 106, 102.5, 105.5], [105.5, 107.5, 105, 107], [107, 109, 106.5, 108.5], [108.5, 108.6, 103.5, 104],
    [104, 104.2, 92.5, 94], [94, 94.2, 89.5, 90],
  ]);
  for (const rows of [candles, mirror(candles)]) {
    const x = run(rows);
    assert.equal(x.courseReturnGroups?.[0].status, 'handoff');
    assert.deepEqual(x.courseReturnGroups![0].areas.map(a => [a.sourcePointLabel, a.sourceCandleIdx]), [['C', 11], ['D', 14]]);
    assert.deepEqual(x.courseDoubleReturns, []);
    assert.ok(x.boxes.every(b => b.scope === 'parent'));
    const disputed = rows.map((bar,i) => i === 9 ? {...bar, hasConflict:true} : bar);
    const uncertain = run(disputed).courseReturnGroups![0];
    assert.equal(uncertain.status, 'pending', 'an unverified Wave B cannot prove a five-wave handoff');
    assert.deepEqual(uncertain.areas, []);
    assert.match(uncertain.reason!, /incomplete/i);
    const gap = rows.map((bar,i) => i < 16 ? bar :
      {...bar, openTime:bar.openTime + 300000, closeTime:bar.closeTime + 300000});
    assert.equal(run(gap).courseReturnGroups![0].status, 'pending');
  }
  // The break through C already occurred on the first close beyond P2.
  candles[11].low = 102;
  const earlier = run(candles);
  assert.ok(earlier.events.some(e => e.kind === 'HANDOFF' && e.candleIdx === 16));
  assert.equal(earlier.courseReturnGroups?.[0].areas.length, 3);
});
