import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import type { LiveCandle, LiveTimeframe } from '../types/liveMarking';
import { candleCacheSeriesKey } from './candleCacheDb';
import {
  HyperliquidWsClient,
  discoverHyperliquidAssets,
  fetchCandleHistoryRange,
  parseDiscoveredAssets,
  parseHyperliquidCandle,
  probeTimeframeCapabilities,
  resolveDefaultWatchlist,
} from './hyperliquidClient';
import { evaluateTimeframeStructure } from './structureEngine';
import {
  aggregateCandlesUtc,
  buildTimeframeCapabilities,
  detectSeriesDiscontinuities,
  getCloseBoundaryTimeMs,
  getUtcBucketBounds,
  isCandleClosedAt,
  mergeCandlesByOpenTime,
  TIMEFRAME_APPROX_MS,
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
        { t: 1700000000000, T: 1700000000000 + TIMEFRAME_APPROX_MS[req.interval] - 1, o: '100', h: '101', l: '99', c: '100.5', v: '10', n: 5 },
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

test('UTC-aligned OHLC aggregation builds 4h from 1h and 1M calendar months from 1d without leaking forming or mid-period first bucket as closed', () => {
  // 2026-11-30 00:00 UTC + 2026-12-01 00:00 UTC + 2026-12-02 00:00 UTC
  const nov30 = Date.UTC(2026, 10, 30, 0, 0, 0, 0);
  const dec01 = Date.UTC(2026, 11, 1, 0, 0, 0, 0);
  const dec02 = Date.UTC(2026, 11, 2, 0, 0, 0, 0);
  const dayMs = 86_400_000;

  const midPeriodDailyBars: LiveCandle[] = [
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
  const midPeriodMonthly = aggregateCandlesUtc(midPeriodDailyBars, '1M', '1d', nowMs);

  assert.equal(midPeriodMonthly.length, 2);
  // First monthly bucket begins mid-month (Nov 30 only, missing Nov 1..29) -> MUST stay partial/non-closed!
  assert.equal(midPeriodMonthly[0].openTime, Date.UTC(2026, 10, 1));
  assert.equal(midPeriodMonthly[0].isClosed, false);
  assert.equal(midPeriodMonthly[0].isPartial, true);
  assert.equal(midPeriodMonthly[0].hasGap, true);

  // Full 30-day November (Nov 1..30) + Dec 1 + Dec 2 forming -> Nov monthly bar closes cleanly
  const fullNovDailyBars: LiveCandle[] = [
    ...Array.from({ length: 30 }, (_, d): LiveCandle => {
      const openTime = Date.UTC(2026, 10, 1 + d, 0, 0, 0, 0);
      return {
        openTime,
        closeTime: openTime + dayMs - 1,
        open: d === 0 ? 100 : 102 + d,
        high: 112 + d,
        low: 98,
        close: d === 29 ? 109 : 103 + d,
        volume: 10,
        trades: 2,
        isClosed: true,
      };
    }),
    midPeriodDailyBars[1],
    midPeriodDailyBars[2],
  ];
  const monthly = aggregateCandlesUtc(fullNovDailyBars, '1M', '1d', nowMs);

  assert.equal(monthly.length, 2);
  assert.equal(monthly[0].openTime, Date.UTC(2026, 10, 1));
  assert.equal(monthly[0].isClosed, true);
  assert.equal(monthly[0].isPartial, false);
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
  assert.equal(merged[1].hasConflict, true);
  assert.equal(merged[1].isClosed, false);
});

test('Causal clock boundary, incomplete aggregation (:00 + :14), duplicates, gaps, reordered & forming-candle invariance', () => {
  // 1) Causal boundary: 5m candle opening 10:00 has closeTime = 10:04:59.999, confirm = 10:05:00.000
  const open1000 = Date.UTC(2026, 11, 10, 10, 0, 0, 0);
  const close1000 = open1000 + 5 * 60_000 - 1; // 10:04:59.999
  const boundary1005 = getCloseBoundaryTimeMs(close1000); // 10:05:00.000
  const at1001 = open1000 + 60_000;
  assert.equal(isCandleClosedAt(close1000, at1001), false);
  assert.equal(isCandleClosedAt(close1000, close1000), false);
  assert.equal(isCandleClosedAt(close1000, boundary1005), true);

  const raw5m = { t: open1000, T: close1000, o: '100', h: '110', l: '95', c: '109', v: '50', n: 10 };
  const parsedAt1001 = parseHyperliquidCandle(raw5m, at1001);
  assert.ok(parsedAt1001);
  assert.equal(parsedAt1001.isClosed, false); // 5m opening 10:00 cannot confirm a 1m decision at 10:01!
  const parsedAt1005 = parseHyperliquidCandle(raw5m, boundary1005);
  assert.ok(parsedAt1005);
  assert.equal(parsedAt1005.isClosed, true);
  assert.equal(parsedAt1005.firstKnownTime, boundary1005);

  // Rejects corrupt negative/inverted OHLC or T < t
  assert.equal(parseHyperliquidCandle({ t: open1000, T: open1000 - 1, o: '100', h: '101', l: '99', c: '100', v: '1' }), null);
  assert.equal(parseHyperliquidCandle({ t: open1000, T: close1000, o: '0', h: '101', l: '99', c: '100', v: '1' }), null);
  assert.equal(parseHyperliquidCandle({ t: open1000, T: close1000, o: '100', h: '99', l: '98', c: '100', v: '1' }), null);

  // 2) Minutes :00 and :14 alone cannot produce a closed 15m bar (even after 10:15:00)
  const m00: LiveCandle = {
    openTime: open1000, closeTime: open1000 + 59_999,
    open: 100, high: 101, low: 99, close: 100.5, volume: 10, trades: 2, isClosed: true,
  };
  const m14: LiveCandle = {
    openTime: open1000 + 14 * 60_000, closeTime: open1000 + 15 * 60_000 - 1,
    open: 100.5, high: 105, low: 100, close: 104, volume: 12, trades: 3, isClosed: true,
  };
  const aggIncomplete = aggregateCandlesUtc([m00, m14], '15m', '1m', open1000 + 20 * 60_000);
  assert.equal(aggIncomplete.length, 1);
  assert.equal(aggIncomplete[0].isClosed, false);
  assert.equal(aggIncomplete[0].isPartial, true);
  assert.equal(aggIncomplete[0].hasGap, true);
  // Even after mergeCandlesByOpenTime recalculates clock, partial bar stays non-closed!
  assert.equal(mergeCandlesByOpenTime([], aggIncomplete, open1000 + 30 * 60_000)[0].isClosed, false);

  // Minute :00 alone is also partial & non-closed
  const aggOnly00 = aggregateCandlesUtc([m00], '15m', '1m', open1000 + 20 * 60_000);
  assert.equal(aggOnly00[0].isClosed, false);
  assert.equal(aggOnly00[0].isPartial, true);

  // Complete 15 consecutive 1m bars DO produce isClosed: true at >= 10:15:00
  const full15 = Array.from({ length: 15 }, (_, k): LiveCandle => ({
    openTime: open1000 + k * 60_000,
    closeTime: open1000 + (k + 1) * 60_000 - 1,
    open: 100 + k, high: 102 + k, low: 99 + k, close: 101 + k, volume: 5, trades: 1, isClosed: true,
  }));
  const aggComplete = aggregateCandlesUtc(full15, '15m', '1m', open1000 + 15 * 60_000);
  assert.equal(aggComplete[0].isClosed, true);
  assert.equal(aggComplete[0].isPartial, false);
  assert.equal(aggComplete[0].timeBasis, 'calendar-resampled');
  assert.equal(aggComplete[0].firstKnownTime, open1000 + 15 * 60_000);

  // 3) Reordered, duplicated, gapped bars + prefix / extreme forming candle invariance
  const baseBars: LiveCandle[] = Array.from({ length: 10 }, (_, i) => ({
    openTime: open1000 + i * 60_000,
    closeTime: open1000 + (i + 1) * 60_000 - 1,
    open: i % 2 === 0 ? 100 + i : 102 + i,
    high: 105 + i,
    low: 95 + i,
    close: i % 2 === 0 ? 104 + i : 98 + i,
    volume: 10,
    trades: 2,
    isClosed: true,
  }));
  // Shuffle + duplicate bar[3]
  const reordered = [baseBars[5], baseBars[1], baseBars[3], baseBars[0], baseBars[3], baseBars[2], baseBars[4]];
  const cleanPrefix = mergeCandlesByOpenTime([], baseBars.slice(0, 6), open1000 + 10 * 60_000);
  const mergedReordered = mergeCandlesByOpenTime([], reordered, open1000 + 10 * 60_000);
  assert.deepEqual(
    evaluateTimeframeStructure(cleanPrefix, '1m'),
    evaluateTimeframeStructure(mergedReordered, '1m'),
  );

  // Extreme forming candle / modified future bar leaves confirmed structure up to prefix identical
  const prefixStruct = evaluateTimeframeStructure(cleanPrefix, '1m');
  const extremeForming: LiveCandle = {
    openTime: open1000 + 6 * 60_000,
    closeTime: open1000 + 7 * 60_000 - 1,
    open: 104,
    high: 999_999,
    low: 1,
    close: 500_000,
    volume: 9999,
    trades: 500,
    isClosed: false,
  };
  const withExtremeForming = evaluateTimeframeStructure([...cleanPrefix, extremeForming], '1m');
  assert.deepEqual(withExtremeForming.points, prefixStruct.points);
  assert.deepEqual(withExtremeForming.boxes, prefixStruct.boxes);
  assert.deepEqual(withExtremeForming.events, prefixStruct.events);

  // Discontinuity detector catches explicit gap cleanly
  const withGap = mergeCandlesByOpenTime([baseBars[0], baseBars[3]], [], open1000 + 10 * 60_000);
  assert.equal(withGap[1].hasGap, true);
  assert.equal(withGap[1].gapBeforeMs, 2 * 60_000);
  const report = detectSeriesDiscontinuities(withGap, '1m', 'provider-native', 'hyperliquid', 'BTC');
  assert.equal(report.gapCount, 1);
  assert.equal(report.discontinuities[0].gapMs, 2 * 60_000);
});

test('TimeBasis separates cache keys cleanly and preserves 1w/1M native vs calendar opposition & 1M discontinuity', (t) => {
  assert.notEqual(
    candleCacheSeriesKey('BTC', '1w', 'provider-native', 'hyperliquid'),
    candleCacheSeriesKey('BTC', '1w', 'calendar-resampled', 'hyperliquid'),
  );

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
    series: Record<LiveTimeframe, Array<{ t: number; T: number; o: string; h: string; l: string; c: string; v: string; n?: number }>>;
  };
  const cutoffMs = Date.parse(frozen.cutoffUTC);
  const parseTf = (tf: LiveTimeframe) =>
    frozen.series[tf]
      .map((r) => parseHyperliquidCandle(r, cutoffMs, 'provider-native'))
      .filter((c): c is LiveCandle => Boolean(c));

  const native1d = parseTf('1d');
  const native1w = parseTf('1w');
  const native1M = parseTf('1M');
  const calendar1w = aggregateCandlesUtc(native1d, '1w', '1d', cutoffMs);
  const calendar1M = aggregateCandlesUtc(native1d, '1M', '1d', cutoffMs);

  const n1wStruct = evaluateTimeframeStructure(native1w, '1w', undefined, undefined, { feed: 'hyperliquid', instrument: 'BTC', timeBasis: 'provider-native' });
  const c1wStruct = evaluateTimeframeStructure(calendar1w, '1w', undefined, undefined, { feed: 'hyperliquid', instrument: 'BTC', timeBasis: 'calendar-resampled' });
  const n1MStruct = evaluateTimeframeStructure(native1M, '1M', undefined, undefined, { feed: 'hyperliquid', instrument: 'BTC', timeBasis: 'provider-native' });
  const c1MStruct = evaluateTimeframeStructure(calendar1M, '1M', undefined, undefined, { feed: 'hyperliquid', instrument: 'BTC', timeBasis: 'calendar-resampled' });

  // Verified opposing biases preserved without silent splicing
  assert.equal(n1wStruct.parentDirection, 'bearish');
  assert.equal(c1wStruct.parentDirection, 'bullish');
  assert.equal(n1MStruct.parentDirection, 'bullish');
  assert.equal(c1MStruct.parentDirection, 'bearish');

  // Native 1M contains exact 30.00-day discontinuity from 2021-07-02 -> 2021-08-01 UTC
  const report1M = detectSeriesDiscontinuities(native1M, '1M', 'provider-native', 'hyperliquid', 'BTC');
  assert.ok(report1M.gapCount >= 1);
  const julyGap = report1M.discontinuities.find(
    (d) =>
      new Date(d.expectedNextOpenTime).toISOString().startsWith('2021-07-02') &&
      new Date(d.nextOpenTime).toISOString().startsWith('2021-08-01'),
  );
  assert.ok(julyGap, '1M series must surface the 2021-07-02 -> 2021-08-01 30-day discontinuity');
  assert.equal(julyGap.gapDays, 30);
});

test('WebSocket rollover requests one closed-source refill, never a clock-only close', (context) => {
  class Socket {
    static OPEN = 1;
    static current: Socket;
    readyState = 1;
    onmessage?: (event: {data:string}) => void;
    onopen?: () => void;
    constructor() { Socket.current = this; }
    send() {}
    close() { this.readyState = 3; }
  }
  const descriptors = new Map(['WebSocket','window'].map(k => [k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  Object.defineProperty(globalThis,'WebSocket',{value:Socket,configurable:true});
  Object.defineProperty(globalThis,'window',{value:{setInterval:()=>1,clearInterval:()=>undefined},configurable:true});
  const base=Date.UTC(2026,11,16,15);
  const clock=context.mock.method(Date,'now',()=>base+30_000);
  const refills:string[]=[];
  let candles:LiveCandle[]=[];
  const manager=new HyperliquidWsClient({
    onStatusChange:()=>undefined,
    onCandle:candle=>{candles=mergeCandlesByOpenTime(candles,[candle],Date.now());},
    onCandleHistoryRefill:(coin,tf,reason)=>refills.push([coin,tf,reason].join('/')),
  });
  const emit=(offset:number,coin='BTC',close='101')=>Socket.current.onmessage?.({data:JSON.stringify({channel:'candle',data:{
    s:coin,i:'1m',t:base+offset*60_000,T:base+(offset+1)*60_000-1,o:'100',h:'104',l:'99',c:close,v:'1',n:1,
  }})});
  try {
    manager.subscribe('BTC','1m');
    Socket.current.onopen?.();
    emit(0);
    clock.mock.mockImplementation(()=>base+70_000);
    emit(1); emit(1);
    assert.deepEqual(refills,['BTC/1m/rollover']);
    assert.equal(candles[0].isClosed,false);
    emit(0,'BTC','103'); // arrives after the new open
    assert.deepEqual(refills,['BTC/1m/rollover']);
    assert.equal(candles[0].isClosed,true);
    assert.equal(candles[0].close,103);
    manager.subscribe('ETH','1m');
    emit(1,'ETH');
    assert.deepEqual(refills,['BTC/1m/rollover'],'switching instruments must reset the rollover tracker');
  } finally {
    manager.dispose();
    for(const [key,descriptor] of descriptors) {
      if(descriptor) Object.defineProperty(globalThis,key,descriptor);
      else Reflect.deleteProperty(globalThis,key);
    }
  }
});
