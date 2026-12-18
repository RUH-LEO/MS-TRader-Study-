import test from 'node:test';
import assert from 'node:assert/strict';
import type { LiveCandle, StudyTradeSignal, TimeframeStructureResult } from '../types/liveMarking';
import { historicalStudySegment, manualStudyCandidates, manualStudyEvidenceStatus, replayEntrySeries, replayEvidenceBars, replayViewBarIndex } from './manualStudyDisplay';

function bar(openTime: number, closeTime: number, open = 100): LiveCandle {
  return {openTime, closeTime, open, high:open+10, low:open-5, close:open+1, volume:3, trades:2, isClosed:true};
}

test('replay evidence pins the same instant, reports the view close, and separates the open preview from structure', () => {
  const cutoff = 119;
  const m1 = [bar(0,59),bar(60,119),bar(120,179,103),bar(180,239)];
  const h1 = [bar(0,179),bar(180,359)];
  const short = replayEvidenceBars(m1, cutoff);
  const larger = replayEvidenceBars(h1, cutoff);
  const preview = replayEntrySeries(m1, short, cutoff, true);
  assert.deepEqual(short, m1.slice(0,2));
  assert.deepEqual(larger, []);
  assert.equal(preview.at(-1)?.open,103);
  assert.equal(preview.at(-1)?.isClosed,false);
  assert.deepEqual(preview.at(-1), {open:103, openTime:120, closeTime:179, high:103, low:103, close:103,
    isClosed:false, isPartial:true, trades:0,volume:0});
  assert.equal(replayEntrySeries(m1,short,cutoff,false),short);
  assert.equal(replayEntrySeries(m1,short,cutoff+1,true),short);
  assert.equal(replayEntrySeries([m1[0],m1[1],{...m1[2],hasGap:true}],short,cutoff,true),short);
  assert.equal(replayEntrySeries([...m1,{...m1[2],open:110}],short,cutoff,true),short);
  assert.deepEqual(replayEvidenceBars([{...m1[1],hasGap:true,isPartial:true}],cutoff),[]);
  assert.equal(replayViewBarIndex(h1,cutoff),-1);
  assert.equal(replayViewBarIndex(h1,cutoff,1),0,'do not skip first newly closed bar after switching views');
  assert.equal(replayViewBarIndex(m1,cutoff+10,-1),1);
  assert.equal(replayViewBarIndex(m1,cutoff,-1),0);
});

test('explain display floor, missing history or gaps without forcing a model trigger', () => {
  const candle=bar(0,59);
  const base={loading:false,dataAvailable:true,replay:true,closed:[candle],candidates:[]};
  const status=(patch:Partial<Parameters<typeof manualStudyEvidenceStatus>[0]>={}) =>
    manualStudyEvidenceStatus({...base,...patch}).code;
  assert.equal(status(),'no-trigger');
  assert.equal(status({closed:[],loading:true}),'not-loaded');
  assert.equal(status({closed:[]}),'cutoff');
  assert.equal(status({closed:[],dataAvailable:false}),'no-data');
  assert.equal(status({closed:[{...candle,hasGap:true}]}),'gap');
  const point = {status:'developing', scope:'parent', sourceTf:'15m', pointKey:'3?'} as const;
  const structure = {points:[point]} as TimeframeStructureResult;
  assert.equal(status({structure}),'waiting-confirmation');
  assert.match(manualStudyEvidenceStatus({...base,structure}).label,/15m parent 3\?.*closed retracement/);
  assert.equal(status({structure:{points:[{...point,scope:'local'}]} as TimeframeStructureResult}),'no-trigger');
  const signal={time:0,timeframe:'1m',triggerConfirmedAt:0,entryPrice:100,stopLoss:98,tp1:100.5,tp2:NaN,
    direction:'long',entryTiming:'touch'} as StudyTradeSignal;
  const touch={...candle,high:100.1,low:99};
  assert.equal(manualStudyCandidates([signal],[touch],'1m',60).length,0);
  assert.equal(status({candidates:manualStudyCandidates([signal],[touch],'1m',60,true)}),'below-floor');
  const next={...signal,time:60,triggerConfirmedAt:60,entryTiming:'next-open' as const,entryPrice:NaN};
  assert.equal(status({candidates:manualStudyCandidates([next],[touch],'1m',60,true)}),'next-open');
});

test('rejected next opens stay inspectable without displaying an executed entry or R', () => {
  const trigger = bar(0,59);
  for (const [direction,stopLoss,tp1] of [['long',90,110],['short',110,90]] as const) {
    for (const [open,expected] of [[stopLoss,'blocked'],[tp1,'spent']] as const) {
      const opened = bar(60,119,open);
      const signal={time:60,timeframe:'1m',triggerConfirmedAt:60,entryPrice:open,stopLoss,tp1,tp2:NaN,
        direction,entryTiming:'next-open'} as StudyTradeSignal;
      const [row]=manualStudyCandidates([signal],[trigger,opened],'1m',opened.closeTime);
      assert.ok(row,'keep rejected setup in the study history');
      assert.equal(row.isCurrent,false);
      assert.equal(row.signal.lifecycleState,expected);
      assert.equal(row.rows[0].price,null);
      assert.equal(row.rows[2].ratio,null);
      assert.equal(row.rows[0].note,'No entry');
    }
  }
});
test('historical setup geometry requires an observed entry and outcome known by the cutoff', () => {
  const resolved = {time:60,triggerConfirmedAt:60,resolvedAt:120,lifecycleState:'stopped',
    entryPrice:100,entryTiming:'next-open'} as StudyTradeSignal;
  assert.equal(historicalStudySegment(resolved,119),undefined);
  assert.deepEqual(historicalStudySegment(resolved,120),{start:60,end:120});
  assert.equal(historicalStudySegment({...resolved,lifecycleState:'active'},120),undefined);
  assert.equal(historicalStudySegment({...resolved,entryPrice:NaN},120),undefined);
  assert.equal(historicalStudySegment({...resolved,resolvedAt:59},120),undefined);
});