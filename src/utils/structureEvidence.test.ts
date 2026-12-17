import assert from 'node:assert/strict';
import test from 'node:test';
import type { LiveCandle } from '../types/liveMarking';
import {
  DEFAULT_LIVE_STUDY_SETTINGS,
  evaluateTimeframeStructure,
  getEffectiveHigh,
  getEffectiveLow,
} from './structureEngine';

const bars = (rows: number[][]): LiveCandle[] => rows.map(([open, high, low, close], i) => ({
  open, high, low, close, openTime: i * 900_000, closeTime: (i + 1) * 900_000 - 1,
  volume: 100, trades: 10, isClosed: true,
}));

test('L17 keeps decimal wicks exactly twice the body and filters only excess', () => {
  const [upper, lower] = bars([[100, 100.3, 100, 100.1], [100, 100, 99.7, 99.9]]);
  assert.equal(getEffectiveHigh(upper), upper.high);
  assert.equal(getEffectiveLow(lower), lower.low);
  assert.equal(getEffectiveHigh({...upper, high: 100.300001}), upper.close);
  assert.equal(getEffectiveLow({...lower, low: 99.699999}), lower.close);
  const [tiny] = bars([[1e-10, 1.300001e-10, 1e-10, 1.1e-10]]);
  assert.equal(getEffectiveHigh(tiny), tiny.close);
});

test('the oversized preset includes an exact decimal 2× body for breakers and double returns', () => {
  const candles = bars([
    ...Array.from({length: 20}, () => [100.1, 100.22, 100.08, 100.2]),
    [100.3, 100.5, 100.25, 100.4], [100.4, 100.45, 100.12, 100.2], // P2 body 0.20 vs mean 0.10
    [100.2, 100.29, 100.18, 100.25], [100.25, 100.74, 100.22, 100.7],
    [100.7, 101.05, 100.66, 100.94], // P3 body 0.24 vs mean 0.12
    [100.94, 101.01, 100.7, 100.72], [100.72, 100.81, 100.58, 100.61],
    [100.6, 100.68, 100, 100.02], [100.02, 100.09, 99.9, 99.95],
  ]);
  const bounds = (rows: LiveCandle[]) => {
    const r = evaluateTimeframeStructure(rows, '15m');
    return [r.boxes.find(b => b.kind === 'BRK')?.top, r.courseDoubleReturns?.[0]?.bottom];
  };
  assert.deepEqual(bounds(candles), [100.2, 100.94]);
  // Increasing one prior body makes both candidates just short of the threshold.
  assert.deepEqual(bounds(candles.map((c, i) => i === 9 ? {...c, close: 100.2001} : c)), [100.4, 100.7]);
  assert.deepEqual(bounds(candles.map((c, i) => i === 9 ? {...c, hasConflict: true} : c)), [100.4, 100.7]);
});

const waves = bars([
  [96, 105, 95.5, 104], [104, 104.2, 98, 99], [99, 99.5, 95, 96], [96, 108, 95.8, 107],
  [107, 120, 106.5, 119], [119, 119.2, 113, 114], [109.2, 110, 105, 109], [109.5, 112, 109.5, 111.5],
  [111.5, 113.5, 111, 113], [113, 118, 112, 114], [113.5, 113.8, 106, 108], [109.5, 109.8, 102, 103],
  [103, 106, 102.5, 105.5], [105.5, 107.5, 105, 107], [107, 109, 106.5, 108.5], [108.5, 108.6, 103.5, 104],
  [104, 104.2, 100.5, 101], [101, 101.2, 96, 99.8], [100, 105, 99.9, 103],
]);

test('local A, B and developing E use the same marking rule as C, D and confirmed E', () => {
  for (const inverted of [false, true]) {
    const price = (p: number) => inverted ? 220 - p : p;
    const rows = inverted ? waves.map(c => ({
      ...c, open: price(c.open), high: price(c.low), low: price(c.high), close: price(c.close),
    })) : waves;
    const run = (n: number, wickFilterEnabled = true) => evaluateTimeframeStructure(
      rows.slice(0, n), '15m', {...DEFAULT_LIVE_STUDY_SETTINGS, wickFilterEnabled},
    ).points;
    // At index 10 the close crosses the marked A, but the actual wick remains unbroken.
    assert.ok(!run(11).some(p => p.pointKey === 'B'));
    const before = run(18);
    const after = run(19);
    for (const [key, marked, raw] of [['A', 109, 105], ['B', 114, 118], ['E?', 99.8, 96], ['E', 99.8, 96]] as const) {
      const point = (key === 'E' ? after : before).find(p => p.pointKey === key)!;
      assert.deepEqual([point.price, point.rawPrice], [price(marked), price(raw)], key);
      assert.equal(run(key === 'E' ? 19 : 18, false).find(p => p.pointKey === key)?.price, price(raw));
    }
    assert.equal(before.find(p => p.pointKey === 'B')?.confirmIdx, 11);
  }
});

test('a disputed close cannot confirm a BOS or a local handoff', () => {
  for (const flags of [{hasConflict: true}, {hasGap: true}]) {
    for (const [idx, kind] of [[3, 'BOS'], [16, 'HANDOFF']] as const) {
      const candles = [...waves.slice(0, idx), {...waves[idx], ...flags}];
      const result = evaluateTimeframeStructure(candles, '15m');
      assert.ok(!result.events.some(e => e.kind === kind && e.candleIdx === idx), kind);
      assert.ok(!result.boxes.some(b => b.revealIdx === idx));
    }
  }
});

const disputedSpike = (c: LiveCandle) => ({...c, open: 190, high: 200, low: 189, close: 199, hasConflict: true});

test('disputed wicks never own a parent or local pivot, even at the start of the search', () => {
  const first = disputedSpike({...waves[0], openTime: -900_000, closeTime: -1});
  const run = (series: LiveCandle[]) => evaluateTimeframeStructure(series, '15m').points;
  for (const inverted of [false, true]) {
    const orient = (c: LiveCandle) => inverted ? {
      ...c, open: 220 - c.open, high: 220 - c.low, low: 220 - c.high, close: 220 - c.close,
    } : c;
    const initial = run([first, ...waves.slice(0, 6)].map(orient));
    assert.equal(initial.find(p => p.pointKey === '1')?.extremeIdx, 1);
    for (const [bad, length, key, valid] of [[5, 7, '3?', 4], [9, 18, 'B', 10], [14, 18, 'D', 15]] as const) {
      const points = run(waves.slice(0, length).map((c, i) => orient(i === bad ? disputedSpike(c) : c)));
      assert.equal(points.find(p => p.pointKey === key)?.extremeIdx, valid);
      assert.ok(points.every(p => p.extremeIdx !== bad));
    }
  }
});

test('no local label can borrow a break candle when all intervening candles were disputed', () => {
  const missingB = waves.slice(0, 13).map((c, i) =>
    i === 7 ? {...c, low: 108.1} : i > 7 && i < 11 ? disputedSpike(c) : c);
  const missingD = waves.slice(0, 18).map((c, i) =>
    i === 13 ? {...c, high: 108, low: 101.9, close: 107.7} : i > 13 && i < 16 ? disputedSpike(c) : c);
  for (const [series, prior, missing] of [[missingB, 'A', 'B'], [missingD, 'C', 'D']] as const) {
    for (const length of [series.length - 2, series.length - 1, series.length]) {
      const result = evaluateTimeframeStructure(series.slice(0, length), '15m');
      assert.ok(result.points.some(p => p.pointKey === prior));
      assert.ok(result.points.every(p => p.pointKey !== missing));
      assert.ok(result.events.every(e => e.kind !== 'HANDOFF'));
    }
  }
});

test('a disputed bar can neither set nor clear the local doji condition', () => {
  const series = waves.slice(0, 16).map((c, i) =>
    i === 12 ? {...c, open: 104, high: 119, low: 103, close: 104} :
    i === 15 ? {...c, open: 108.5, high: 113, low: 108, close: 111} : c);
  const run = (rows: LiveCandle[]) => evaluateTimeframeStructure(rows, '15m').points.find(p => p.pointKey === 'C');
  assert.equal(run(series.map((c, i) => i === 12 ? {...c, hasGap: true} : c))?.confirmIdx, 14);
  assert.equal(run(series.map((c, i) => i === 13 ? disputedSpike(c) : c)), undefined);
});

test('only reliable closed candles can test or retire QML, breaker and FVG areas', () => {
  const base = waves.slice(0, 5);
  const invalidate = {...waves[5], open: 119, high: 120, low: 93, close: 94};
  for (const flags of [{hasConflict: true}, {hasGap: true}]) {
    for (const close of [110, 94]) {
      const disputed = {...invalidate, ...flags, close};
      const before = evaluateTimeframeStructure([...base, disputed], '15m');
      assert.deepEqual([...before.boxes, ...before.fvgs!].map(b => b.status), ['active', 'active', 'active']);
      const reliable = {...invalidate, openTime: waves[7].openTime, closeTime: waves[7].closeTime,
        hasGap: true, gapBeforeMs: 900_000};
      const after = evaluateTimeframeStructure([...base, disputed, reliable], '15m');
      for (const area of [...after.boxes, ...after.fvgs!]) {
        assert.equal(area.status, 'historical');
        assert.equal(area.invalidatedAt, reliable.closeTime + 1);
      }
    }
  }
});
