import assert from 'node:assert/strict';
import test from 'node:test';
import type { LiveCandle, LiveTimeframe } from '../types/liveMarking';
import {
  discoverHyperliquidAssets,
  fetchCandleHistoryRange,
  parseDiscoveredAssets,
  probeTimeframeCapabilities,
  resolveDefaultWatchlist,
} from './hyperliquidClient';
import {
  aggregateCandlesUtc,
  buildTimeframeCapabilities,
  getUtcBucketBounds,
  mergeCandlesByOpenTime,
} from './timeframeAggregator';

test('dynamic asset discovery parses perp, spot, and builder-dex markets with no hardcoded symbols', async () => {
  const calls: Array<Record<string, unknown>> = [];
  const mockFetch = async (body: Record<string, unknown>) => {
    calls.push(body);
    if (body.type === 'meta' && !body.dex) {
      return {
        universe: [
          { name: 'BTC', szDecimals: 5 },
          { name: 'ETH', szDecimals: 4 },
          { name: 'SOL', szDecimals: 2 },
        ],
      };
    }
    if (body.type === 'spotMeta') {
      return {
        tokens: [
          { name: 'USDC', index: 0, szDecimals: 2 },
          { name: 'PURR', index: 1, szDecimals: 0 },
        ],
        universe: [
          { name: 'PURR/USDC', tokens: [1, 0], index: 0, isCanonical: true },
        ],
      };
    }
    if (body.type === 'perpDexs') {
      return [null, { name: 'xyz', fullName: 'Builder XYZ' }];
    }
    if (body.type === 'meta' && body.dex === 'xyz') {
      return {
        universe: [{ name: 'GOLD', szDecimals: 2 }],
      };
    }
    if (body.type === 'allMids' && !body.dex) {
      return { BTC: '95000.5', ETH: '3400.25', SOL: '210.1', 'PURR/USDC': '0.32' };
    }
    if (body.type === 'allMids' && body.dex === 'xyz') {
      return { 'xyz:GOLD': '2685.4' };
    }
    return [];
  };

  const result = await discoverHyperliquidAssets(mockFetch);

  assert.equal(result.builderDexNames.length, 1);
  assert.equal(result.builderDexNames[0], 'xyz');
  assert.ok(result.assets.some((a) => a.coin === 'BTC' && a.kind === 'perp'));
  assert.ok(result.assets.some((a) => a.coin === 'PURR/USDC' && a.kind === 'spot'));
  const goldAsset = result.assets.find((a) => a.coin === 'xyz:GOLD');
  assert.ok(goldAsset);
  assert.equal(goldAsset.kind, 'builder-perp');
  assert.equal(goldAsset.midPrice, 2685.4);

  const goldSlot = result.watchlist.find((w) => w.id === 'GOLD')!;
  assert.equal(goldSlot.listed, true);
  assert.equal(goldSlot.asset?.coin, 'xyz:GOLD');
});

test('watchlist marks Gold explicitly as "not listed on this feed" when absent from perp, spot, and builder dex', () => {
  const assets = parseDiscoveredAssets({
    mainMeta: {
      universe: [
        { name: 'BTC', szDecimals: 5 },
        { name: 'ETH', szDecimals: 4 },
        { name: 'SOL', szDecimals: 2 },
      ],
    },
    spotMeta: { tokens: [], universe: [] },
    builderDexMetas: [],
    allMids: { BTC: '95000', ETH: '3400', SOL: '210' },
  });

  const watchlist = resolveDefaultWatchlist(assets);
  const goldSlot = watchlist.find((w) => w.id === 'GOLD')!;
  assert.equal(goldSlot.listed, false);
  assert.equal(goldSlot.asset, undefined);
  assert.equal(goldSlot.statusNote, 'not listed on this feed');
});

test('capability probe marks missing 1M as aggregated from 1d and missing 1m cleanly', async () => {
  const native = new Set<LiveTimeframe>([
    '5m',
    '15m',
    '30m',
    '1h',
    '2h',
    '4h',
    '12h',
    '1d',
    '1w',
  ]);
  const mockFetch = async (body: Record<string, unknown>) => {
    const req = body.req as { interval: LiveTimeframe };
    if (native.has(req.interval)) {
      return [
        { t: 1700000000000, T: 1700000299999, o: '100', h: '101', l: '99', c: '100.5', v: '10', n: 5 },
      ];
    }
    return [];
  };

  const caps = await probeTimeframeCapabilities('BTC', mockFetch, 1700005000000);
  assert.equal(caps['1m'].mode, 'unavailable');
  assert.equal(caps['1m'].label, 'unavailable');
  assert.equal(caps['5m'].mode, 'native');
  assert.equal(caps['1M'].mode, 'aggregated');
  assert.equal(caps['1M'].sourceTimeframe, '1d');
  assert.equal(caps['1M'].label, 'aggregated from 1d');
});

test('UTC-aligned OHLC aggregation builds 4h from 1h and 1M calendar months from 1d without leaking forming bar as closed', () => {
  // 2026-11-30 00:00 UTC + 2026-12-01 00:00 UTC + 2026-12-02 00:00 UTC
  const nov30 = Date.UTC(2026, 10, 30, 0, 0, 0, 0);
  const dec01 = Date.UTC(2026, 11, 1, 0, 0, 0, 0);
  const dec02 = Date.UTC(2026, 11, 2, 0, 0, 0, 0);
  const dayMs = 86_400_000;

  const dailyBars: LiveCandle[] = [
    {
      openTime: nov30,
      closeTime: nov30 + dayMs - 1,
      open: 100,
      high: 112,
      low: 98,
      close: 109,
      volume: 50,
      trades: 10,
      isClosed: true,
    },
    {
      openTime: dec01,
      closeTime: dec01 + dayMs - 1,
      open: 109,
      high: 115,
      low: 107,
      close: 111,
      volume: 40,
      trades: 8,
      isClosed: true,
    },
    {
      openTime: dec02,
      closeTime: dec02 + dayMs - 1,
      open: 111,
      high: 119,
      low: 105,
      close: 118,
      volume: 25,
      trades: 6,
      isClosed: false, // live forming day inside December
    },
  ];

  // Check nowMs inside December (2026-12-02 12:00 UTC)
  const nowMs = dec02 + 12 * 3_600_000;
  const monthly = aggregateCandlesUtc(dailyBars, '1M', '1d', nowMs);

  assert.equal(monthly.length, 2);
  // November monthly bar is strictly closed because Dec 1 has arrived & last source bar closed
  assert.equal(monthly[0].openTime, Date.UTC(2026, 10, 1));
  assert.equal(monthly[0].isClosed, true);
  assert.equal(monthly[0].aggregatedFrom, '1d');
  assert.equal(monthly[0].open, 100);
  assert.equal(monthly[0].close, 109);

  // December monthly bar is forming, combines Dec 1 + Dec 2 correctly
  assert.equal(monthly[1].openTime, Date.UTC(2026, 11, 1));
  assert.equal(monthly[1].isClosed, false);
  assert.equal(monthly[1].open, 109);
  assert.equal(monthly[1].high, 119);
  assert.equal(monthly[1].low, 105);
  assert.equal(monthly[1].close, 118);
  assert.equal(monthly[1].volume, 65);
  assert.equal(monthly[1].trades, 14);

  // Weekly boundary check: 2026-12-07 is a Monday
  const monDec07 = Date.UTC(2026, 11, 7, 15, 0, 0, 0);
  const weekBounds = getUtcBucketBounds(monDec07, '1w');
  assert.equal(weekBounds.start, Date.UTC(2026, 11, 7, 0, 0, 0, 0));
});

test('backward history fetch merges pages cleanly and preserves deduplicated chronological order', async () => {
  const cap = buildTimeframeCapabilities(new Set<LiveTimeframe>(['1h']))['1h'];
  const hourMs = 3_600_000;
  const base = Date.UTC(2026, 11, 1, 0, 0, 0, 0);

  let callIdx = 0;
  const mockFetch = async () => {
    callIdx += 1;
    if (callIdx === 1) {
      return [
        { t: base + 2 * hourMs, T: base + 3 * hourMs - 1, o: '10', h: '12', l: '9', c: '11', v: '1', n: 1 },
        { t: base + 3 * hourMs, T: base + 4 * hourMs - 1, o: '11', h: '13', l: '10', c: '12', v: '2', n: 2 },
      ];
    }
    return [];
  };

  const res = await fetchCandleHistoryRange(
    {
      coin: 'BTC',
      targetTimeframe: '1h',
      capability: cap,
      endTimeMs: base + 4 * hourMs,
      targetBars: 600,
    },
    mockFetch,
    base + 5 * hourMs,
  );

  assert.equal(res.candles.length, 2);
  assert.equal(res.candles[0].openTime, base + 2 * hourMs);
  assert.equal(res.candles[1].isClosed, true);

  const merged = mergeCandlesByOpenTime(res.candles, [
    { ...res.candles[1], close: 12.5 },
  ], base + 5 * hourMs);
  assert.equal(merged.length, 2);
  assert.equal(merged[1].close, 12.5);
});
