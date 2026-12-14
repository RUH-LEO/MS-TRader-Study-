import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregateCandlesUtc } from './timeframeAggregator';
const minute = 60_000;
const t = Date.UTC(2026, 10, 4);
const bars = Array.from({length: 5}, (_, i) => ({
  openTime: t + i * minute, closeTime: t + (i + 1) * minute - 1,
  open: 100, high: 102, low: 99, close: 101, volume: 1, trades: 1, isClosed: true,
}));
test('overlapping or oversized 1m rows cannot close a 5m structure candle', () => {
  const aggregate = (input: typeof bars) => aggregateCandlesUtc(input, '5m', '1m', t + 6 * minute)[0];
  assert.equal(aggregate(bars).isClosed, true);
  for (const [index, by] of [[2, 1], [4, minute], [0, minute]]) {
    const input = bars.map((bar, i) => i === index ? {...bar, closeTime: bar.closeTime + by} : bar);
    const candidate = aggregate(input);
    assert.equal(candidate.isClosed, false);
    assert.equal(candidate.isPartial, true);
    assert.equal(candidate.hasGap, true);
    assert.equal(candidate.firstKnownTime, undefined);
  }
});
