import test from 'node:test';
import assert from 'node:assert/strict';
import type { LiveCandle } from '../types/liveMarking';
import { probeTimeframeCapabilities, refreshMarketMids } from './hyperliquidClient';
import { expectedStudyClose } from './studyHistory';

function bar(openTime: number, end: number, isClosed = true): LiveCandle {
  return { openTime, closeTime: end - 1, open: 100, close: 101, high: 102, low: 99,
    volume: 5, trades: 1, isClosed };
}

test('A quiet feed still owes the next 1m close, even with no forming bar or after a gap', () => {
  const close = Date.UTC(2026, 11, 16, 21, 29);
  const closed = [bar(close - 60000, close)];
  const due = close + 60000;
  for (const tail of [undefined, closed[0], bar(close, due, false), bar(due, due + 60000, false)]) {
    assert.equal(expectedStudyClose('1m', 'provider-native', closed, tail), due);
  }
  assert.equal(expectedStudyClose('1m', 'provider-native', [...closed, bar(close, due)]), due + 60000);
  assert.equal(expectedStudyClose('1m', 'provider-native', []), undefined);
});

test('Calendar months and native rolling months retain their own due dates', () => {
  const feb = Date.UTC(2026, 1, 1);
  const march = Date.UTC(2026, 2, 1);
  const rolling = 30 * 86400000;
  const closed = [bar(feb - rolling, feb)];
  assert.equal(expectedStudyClose('1M', 'calendar-resampled', closed), march);
  assert.equal(expectedStudyClose('1M', 'provider-native', closed), feb + rolling);
  assert.equal(expectedStudyClose('1M', 'provider-native', closed, bar(feb, march, false)), march);
});

test('Refresh quotes once per visible builder and isolate symbols, invalid prices and outages', async () => {
  const calls: unknown[] = [];
  const mids = await refreshMarketMids(['BTC', 'xyz:GOLD', 'xyz:GOLD', 'other:GOLD'],
    ['xyz', 'unused', 'other'], async ({ dex }) => {
      calls.push(dex);
      if (dex === 'other') throw new Error('market offline');
      if (dex === 'xyz') return { GOLD: '3672', 'xyz:SILVER': 50, 'other:GOLD': '100' };
      return { BTC: '45001', GOLD: 30, 'other:GOLD': 3456, bad: null, empty: '', missing: false, zero: 0 };
    });
  assert.deepEqual(calls, [undefined, 'xyz', 'other']);
  assert.deepEqual(mids, { BTC: 45001, GOLD: 30, 'xyz:GOLD': 3672, 'xyz:SILVER': 50 });
  assert.deepEqual(await refreshMarketMids(['BTC', 'xyz:GOLD'], ['xyz'],
    async ({ dex }) => dex ? { 'xyz:GOLD': 'bad' } : []), {});
});

test('A nonempty response from the wrong coin, interval or duration is not native support', async () => {
  const caps = await probeTimeframeCapabilities('BTC', async ({ req }) => {
    const { interval } = req as { interval: string };
    const row = { t: 0, T: 59999, s:'BTC', i:interval, o:10, h:11, l:9, c:10, v:1, n:1 };
    if (interval === '1m') return [{...row, s:'ETH'}, {...row, i:'5m'}, null];
    if (interval === '15m') return [null, {...row, T: 899999}];
    return [row];
  }, 1000000);
  assert.equal(caps['1m'].mode, 'unavailable');
  assert.equal(caps['5m'].mode, 'unavailable');
  assert.equal(caps['15m'].mode, 'native');
});
