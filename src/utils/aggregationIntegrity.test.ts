import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregateCandlesUtc, isCompleteStudyEvidenceBar, mergeCandlesByOpenTime } from './timeframeAggregator';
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