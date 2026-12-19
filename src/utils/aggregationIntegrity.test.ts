import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregateCandlesUtc, isCompleteStudyEvidenceBar, mergeCandlesByOpenTime } from './timeframeAggregator';
import { parseHyperliquidCandle } from './hyperliquidClient';
import { candleCacheSeriesKey } from './candleCacheDb';
import { replayEntrySeries } from './manualStudyDisplay';
import { evaluateSignalLifecycle } from './signalsAndOverlays';
import type { StudyTradeSignal } from '../types/liveMarking';
const minute = 60_000;
const t = Date.UTC(2026, 10, 4);
const bars = Array.from({length: 5}, (_, i) => ({
  openTime: t + i * minute, closeTime: t + (i + 1) * minute - 1,
  open: 100, high: 102, low: 99, close: 101, volume: 1, trades: 1, isClosed: true,
}));

const flat = (idx: number, price: number) => ({
  ...bars[0], openTime: t + idx * minute, closeTime: t + (idx + 1) * minute - 1,
  open: price, high: price, low: price, close: price, volume: 0, trades: 0,
});

test('Empty minutes cover time without setting OHLC in a traded window', () => {
  const input = [
    flat(0, 3641), flat(1, 3641), flat(2, 3641),
    { ...flat(3, 3639.9), volume: 0.009, trades: 1 },
    { ...flat(4, 3639.1), high: 3639.2, low: 3638.4, volume: 0.085, trades: 5 },
  ];
  const [bar] = aggregateCandlesUtc(input, '5m', '1m', t + 5 * minute);
  assert.deepEqual([bar.open, bar.high, bar.low, bar.close], [3639.9, 3639.9, 3638.4, 3639.1]);
  assert.deepEqual([bar.openTime, bar.closeTime, bar.firstKnownTime], [t, t + 5 * minute - 1, t + 5 * minute]);
  assert.equal(bar.trades, 6);
  assert.equal(bar.volume, 0.094);
  assert.equal(bar.isClosed, true);
  for (const invalid of [
    input.slice(1), input.filter((_, i) => i !== 1),
    [{ ...input[0], isClosed: false }, ...input.slice(1)],
    [{ ...input[0], isPartial: true }, ...input.slice(1)],
    [{ ...input[0], hasConflict: true }, ...input.slice(1)],
  ]) {
    assert.equal(aggregateCandlesUtc(invalid, '5m', '1m', t + 5 * minute)[0].isClosed, false);
  }
});

test('Interior and trailing placeholders do not distort traded range or close, and all-empty windows survive', () => {
  const mixed = [flat(0, 120), bars[1], flat(2, 80), bars[3], flat(4, 125)];
  const [bar] = aggregateCandlesUtc(mixed, '5m', '1m', t + 5 * minute);
  assert.deepEqual([bar.open, bar.high, bar.low, bar.close], [100, 102, 99, 101]);
  const [empty] = aggregateCandlesUtc(bars.map((_, i) => flat(i, 123)), '5m', '1m', t + 5 * minute);
  assert.deepEqual([empty.open, empty.high, empty.low, empty.close, empty.trades, empty.volume],
    [123, 123, 123, 123, 0, 0]);
  assert.equal(empty.isClosed, true);
  const [nonFlat] = aggregateCandlesUtc([{ ...flat(0, 130), low: 90 }, ...bars.slice(1)], '5m', '1m', t + 5 * minute);
  assert.equal(nonFlat.open, 130);
  assert.equal(nonFlat.low, 90);
});

test('Missing or invalid activity is not a zero-trade observation, including after a second aggregation', () => {
  const now = t + 15 * minute;
  const raw = { t, T: t + minute - 1, o: 121, h: 121, l: 121, c: 121, v: '0.0', n: 0 };
  const source = Array.from({ length: 15 }, (_, i) =>
    i === 6 ? { ...flat(i, 100), volume: 1, trades: 1 } : flat(i, i < 5 ? 121 : 100));
  for (const fields of [{ v: 'invalid' }, { v: '' }, { v: -1 }, { v: undefined }, { n: undefined }, { n: -1 }]) {
    const unknown = parseHyperliquidCandle({ ...raw, ...fields } as typeof raw, now)!;
    assert.equal(unknown.activityUnknown, true);
    const minutes = [unknown, ...source.slice(1)];
    const groups = aggregateCandlesUtc(minutes, '5m', '1m', now);
    assert.equal(groups[0].activityUnknown, true);
    const [nested] = aggregateCandlesUtc(groups, '15m', '5m', now);
    assert.equal(nested.open, 121);
    assert.equal(nested.activityUnknown, true);
    assert.equal(aggregateCandlesUtc(minutes, '15m', '1m', now)[0].open, nested.open);
  }
  const legitimate = parseHyperliquidCandle(raw, now)!;
  const groups = aggregateCandlesUtc([legitimate, ...source.slice(1)], '5m', '1m', now);
  assert.equal(groups[0].scheduledOpenObserved,false);
  assert.equal(groups[1].scheduledOpenObserved,false);
  const [nested] = aggregateCandlesUtc(groups, '15m', '5m', now);
  assert.equal(nested.open,100);
  assert.equal(nested.scheduledOpenObserved,false);
});

test('Only resampled cache keys move to a new version', () => {
  const prefix = 'hyperliquid::PAXG::5m::';
  assert.equal(candleCacheSeriesKey('PAXG', '5m'), prefix + 'provider-native');
  assert.equal(candleCacheSeriesKey('PAXG', '5m', 'calendar-resampled'), prefix + 'calendar-resampled::v3');
});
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

test('a later update is not evidence that a previous forming candle closed', () => {
  const b0 = {...bars[0],isClosed:false};
  const b1 = {...bars[1],isClosed:false};
  const now = bars[1].openTime;
  const [unconfirmed] = mergeCandlesByOpenTime([b0],[b1],now);
  assert.equal(unconfirmed.isClosed,false);
  assert.equal(isCompleteStudyEvidenceBar(unconfirmed),false);
  const closed = {...bars[0],close:102};
  assert.equal(mergeCandlesByOpenTime([b0],[closed],now)[0].close,102);
  const [kept] = mergeCandlesByOpenTime([closed],[b0],now);
  assert.equal(kept.isClosed,true);
  assert.equal(kept.close,102,'a delayed forming update cannot replace the observed close');
});

test('backfilling the preceding gap restores the covered candle as evidence', () => {
  const now=t + 5*minute;
  const gapped=mergeCandlesByOpenTime([bars[0],bars[2]],[],now);
  assert.equal(gapped[1].gapBeforeMs,minute);
  const restored=mergeCandlesByOpenTime(gapped,[bars[1]],now);
  assert.equal(Boolean(restored[2].hasGap),false);
  assert.equal(isCompleteStudyEvidenceBar(restored[2]),true);
});

test('aggregation distinguishes a documented earlier gap from an incomplete constituent', () => {
  const now=t + 6*minute;
  const postGap=aggregateCandlesUtc([{...bars[0],hasGap:true,gapBeforeMs:minute},...bars.slice(1)],'5m','1m',now)[0];
  assert.equal(postGap.gapBeforeMs,minute);
  assert.equal(isCompleteStudyEvidenceBar(postGap),true);
  const disputed=aggregateCandlesUtc(bars.map((bar,i)=>i===2?{...bar,hasGap:true}:bar),'5m','1m',now)[0];
  assert.equal(disputed.isClosed,false);
  assert.equal(isCompleteStudyEvidenceBar(disputed),false);
  const conflicts=[...bars,{...bars[2],close:102}];
  for (const input of [conflicts,[...conflicts].reverse()]) {
    const contested=aggregateCandlesUtc(input,'5m','1m',now)[0];
    assert.equal(contested.isClosed,false);
    assert.equal(isCompleteStudyEvidenceBar(contested),false);
  }
  assert.equal(aggregateCandlesUtc([...bars,bars[2]],'5m','1m',now)[0].isClosed,true);
});

test('A later traded constituent cannot supply the scheduled aggregate next open', () => {
  const prior = bars.map(c => ({...c,openTime:c.openTime-5*minute,closeTime:c.closeTime-5*minute}));
  const delayed = [...prior, flat(0, 100), {...flat(1,105),volume:1,trades:1}, ...bars.slice(2)];
  const immediate = delayed.map(c => c.openTime === t ? {...c,open:104,high:104,low:104,close:104,volume:1,trades:1} : c);
  const aggregated = (rows: typeof delayed) => aggregateCandlesUtc(rows, '5m', '1m', t + 5*minute);
  const late = aggregated(delayed);
  const clean = aggregated(immediate);
  assert.equal(late[1].open,105,'visual OHLC still uses the first traded constituent');
  assert.equal(late[1].isClosed,true,'the full bucket remains closed structural evidence');
  assert.equal(replayEntrySeries(late,late.slice(0,1),t-1,true).length,1);
  assert.equal(replayEntrySeries(clean,clean.slice(0,1),t-1,true).at(-1)?.open,104);
  const signal = {id:'aggregate-open', model:'M2', entryTiming:'next-open', direction:'long', time:t,
    triggerConfirmedAt:t,entryPrice:late[1].open,stopLoss:90,tp1:130,tp2:NaN, planStatus:'watch'} as StudyTradeSignal;
  assert.equal(evaluateSignalLifecycle(signal,late,t).state,'waiting-next-open');
  const resolved = evaluateSignalLifecycle(signal,late,t+5*minute-1);
  assert.equal(resolved.state,'blocked');
  assert.equal(resolved.resolvedAt,t+5*minute);
  assert.match(resolved.reason,/aggregate boundary/);
  assert.equal(evaluateSignalLifecycle({...signal,entryPrice:104},clean,t).state,'active');
});


test('conflicting open provenance stays blocked in either row order without losing closed OHLC', () => {
  const prior = bars.map(c => ({...c,openTime:c.openTime-5*minute,closeTime:c.closeTime-5*minute}));
  const sources = [...prior,{...flat(0,104),volume:1,trades:1},...bars.slice(1)];
  const [before,clean] = aggregateCandlesUtc(sources,'5m','1m',t+5*minute);
  assert.equal(clean.scheduledOpenObserved,true);
  const unobserved = {...clean,scheduledOpenObserved:false};
  const signal = {id:'disputed-boundary', model:'M2', entryTiming:'next-open', direction:'long', time:t,
    triggerConfirmedAt:t,entryPrice:clean.open,stopLoss:90,tp1:130,tp2:NaN, planStatus:'watch'} as StudyTradeSignal;
  for (const duplicates of [[clean,unobserved],[unobserved,clean]]) {
    assert.equal(evaluateSignalLifecycle(signal,duplicates,t).state,'waiting-next-open');
    const result = evaluateSignalLifecycle(signal,duplicates,clean.closeTime);
    assert.equal(result.state,'blocked');
    assert.equal(result.resolvedAt,clean.closeTime+1);
    const merged = mergeCandlesByOpenTime([before],duplicates,clean.closeTime+1);
    assert.equal(merged[1].scheduledOpenObserved,false);
    assert.equal(isCompleteStudyEvidenceBar(merged[1]),true);
    assert.deepEqual(evaluateSignalLifecycle(signal,merged,clean.closeTime),result);
    assert.equal(replayEntrySeries([before,...duplicates],[before],t-1,true).length,1);
    const following = {...clean,openTime:clean.closeTime+1,closeTime:clean.closeTime+5*minute};
    const nested = aggregateCandlesUtc([...duplicates,following],'15m','5m',following.closeTime+1)
      .find(row=>row.openTime===clean.openTime);
    assert.equal(nested?.scheduledOpenObserved,false);
  }
  assert.equal(evaluateSignalLifecycle(signal,[clean,clean],t).state,'active');
});
