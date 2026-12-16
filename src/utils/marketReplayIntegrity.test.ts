import assert from 'node:assert/strict';
import test from 'node:test';
import { applyTeachingLayout, initialPanelSelections } from './chartPanelSelections';
import { fetchCandleHistoryRange, fetchNativeCandleSnapshot, parseHyperliquidCandle } from './hyperliquidClient';
import { buildTimeframeCapabilities, mergeCandlesByOpenTime, scheduleCloseRefill } from './timeframeAggregator';

const minute = 60_000;
const row = (t: number, span = minute) => ({
  t, T: t + span - 1, s: 'BTC', i: '1m', o: 100, h: 103, l: 96, c: 101, v: 1,
});

test('Teaching preset expands linked replay to hidden panes, preserving independent cursors when unlinked', () => {
  const panels = initialPanelSelections();
  const position = { active: true, cutoff: 119_999 };
  panels[0].replay = panels[1].replay = position;
  const linked = applyTeachingLayout(panels, 'BTC', panels[1].replay);
  assert.deepEqual(linked.map(p => p.replay), Array(4).fill(position));
  const independent = applyTeachingLayout(panels, 'BTC');
  assert.deepEqual(independent.map(p => p.replay), panels.map(p => p.replay));
  assert.equal(independent[3].replay.active, false);
});

test('Snapshot excludes wrong symbols, durations, intervals and bars outside the request', async () => {
  const hour = 60 * minute;
  const params = { coin: 'BTC', interval: '1h' as const, startTime: hour, endTime: 3 * hour - 1 };
  const valid = { ...row(hour, hour), i: '1h' };
  const rows = await fetchNativeCandleSnapshot(params, async () => [
    { ...valid, s: 'ETH' }, { ...valid, i: '1m' }, { ...row(hour), i: '1h' },
    { ...row(0, hour), i: '1h' }, { ...row(3 * hour, hour), i: '1h' }, null, valid,
  ], 4 * hour);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].openTime, hour);
  const rejected = await fetchCandleHistoryRange({
    coin: 'BTC', targetTimeframe: '1h', capability: buildTimeframeCapabilities(new Set(['1h']))['1h'],
    endTimeMs: hour, targetBars: 3,
  }, async () => [0, minute, minute * 2].map(t => ({ ...row(t), s: 'ETH' })), hour);
  assert.equal(rejected.continuity.closedBarCount, 0);
});

test('Native month checks allow 30-day provider candles and exact calendar months', async () => {
  const first = Date.UTC(2026, 1, 1);
  const second = Date.UTC(2026, 2, 1);
  const day = minute * 1440;
  const rows = await fetchNativeCandleSnapshot({
    coin: 'BTC', interval: '1M', startTime: first, endTime: second + 60 * day,
  }, async () => [
    { ...row(first, second - first), i: '1M' },
    { ...row(second, 30 * day), i: '1M' },
    { ...row(second + 30 * day, day), i: '1M' },
  ], second + 60 * day);
  assert.deepEqual(rows.map(b => b.openTime), [first, second]);
});

test('Paging a 15m view backed by 5m preserves all source candles across the join', async () => {
  const now = Date.UTC(2026, 1, 1, 12, 8);
  const raw = Array.from({ length: 2500 }, (_, i) => ({
    ...row(Date.UTC(2026, 1, 1, 12, 5) - i * 5 * minute, 5 * minute), i: '5m',
  }));
  const fetchPage = (endTimeMs: number, targetBars: number) => fetchCandleHistoryRange({
    coin: 'BTC', targetTimeframe: '15m', capability: buildTimeframeCapabilities(new Set(['5m']))['15m'],
    endTimeMs, targetBars,
  }, async ({ req }) => {
    const { startTime, endTime } = req as { startTime: number; endTime: number };
    return raw.filter(c => c.t >= startTime && c.t <= endTime);
  }, now);
  const recent = await fetchPage(now, 320);
  const older = await fetchPage(recent.candles[0].openTime - 1, 240);
  const paged = mergeCandlesByOpenTime(older.candles, recent.candles, now);
  const onePass = await fetchPage(now, 560);
  assert.deepEqual(paged.filter(c => c.isClosed), onePass.candles.filter(c =>
    c.openTime >= paged[0].openTime && c.isClosed));
  const edge = paged.find(c => c.openTime === Date.UTC(2026, 0, 29, 4))!;
  assert.equal(edge.volume, 3);
  assert.equal(edge.isClosed, true);
  assert.equal(paged.at(-1)?.isClosed, false);
});

test('Delayed snapshots preserve newer stream updates and can still supply an observed close', () => {
  const stream = parseHyperliquidCandle({ ...row(minute), c: 102 }, minute + 45_000)!;
  const delayed = parseHyperliquidCandle(row(minute), minute + 5_000)!;
  const previous = parseHyperliquidCandle(row(0), minute + 5_000)!;
  const merged = mergeCandlesByOpenTime([stream], [previous, delayed], 2 * minute);
  assert.equal(merged.length, 2);
  assert.equal(merged[1].close, 102);
  assert.equal(merged[1].isClosed, false);
  const observed = parseHyperliquidCandle({ ...row(minute), c: 103 }, 2 * minute)!;
  assert.equal(mergeCandlesByOpenTime(merged, [observed], 2 * minute)[1].close, 103);
});

test('Close refill is one-shot even when overdue and handles monthly timer limits and cleanup', (t) => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  let now = 100_000;
  t.mock.method(Date, 'now', () => now);
  let pending: { callback: () => void; delay: number } | null = null;
  const clock = {
    setTimeout(callback: () => void, delay: number) {
      pending = { callback, delay };
      return 1;
    },
    clearTimeout() { pending = null; },
  };
  const advance = () => {
    assert.ok(pending);
    const { callback, delay } = pending;
    pending = null;
    now += delay;
    callback();
    return delay;
  };
  let calls = 0;
  Object.defineProperty(globalThis, 'window', { value: clock, configurable: true });
  try {
    scheduleCloseRefill(now - 1, () => calls++);
    assert.equal(advance(), 0);
    assert.equal(calls, 1);
    assert.equal(pending, null);
    const month = 30 * 1440 * minute;
    scheduleCloseRefill(now + month - 1, () => calls++);
    assert.equal(advance(), 2_147_483_647);
    assert.equal(calls, 1);
    assert.equal(advance(), month - 2_147_483_647);
    assert.equal(calls, 2);
    assert.equal(pending, null);
    scheduleCloseRefill(now + minute, () => calls++)();
    assert.equal(pending, null);
  } finally {
    if (original) Object.defineProperty(globalThis, 'window', original);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});
