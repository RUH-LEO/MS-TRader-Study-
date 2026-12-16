import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { LiveCandle, LiveTimeframe, TimeframeStructureResult } from '../types/liveMarking';
import { buildTimeframeCapabilities, TIMEFRAME_APPROX_MS } from './timeframeAggregator';
import { manualStudyStructureLinks } from './manualStudyDisplay';
import { evaluateTimeframeStructure } from './structureEngine';
import { evaluateDeskStructure, studyWindow } from './studyHistory';
import {
  hasCurrentAuxiliaryHistory, linkedHistoryIssue, linkedHistoryRequest, linkedSeriesKey,
  linkedStudyHistory, linkedStudyWindow, type LinkedInput,
} from './linkedHistory';

const cutoff = Date.UTC(2026, 11, 16);
const caps = buildTimeframeCapabilities(new Set(['1m','5m','15m','1h','4h','1d','1w','1M']));
const fixture = JSON.parse(readFileSync('fixtures/step2_fixtureA.json', 'utf8')) as LiveCandle[];
const source = evaluateTimeframeStructure(fixture,'15m');
const last = source.lastClosedTime!;
const link = (structure:TimeframeStructureResult, time:number, primary?:TimeframeStructureResult) =>
  manualStudyStructureLinks('1d',{'1d':primary,'15m':structure},caps,time,structure.parentDirection)
    .find(row=>row.tf==='15m')!;

function bars(tf:LiveTimeframe, count:number, end=cutoff): LiveCandle[] {
  const step = TIMEFRAME_APPROX_MS[tf];
  return Array.from({length:count}, (_, index) => {
    const openTime = end - (count-index)*step;
    const open = 200 + 10*Math.sin(index/8) + 15*Math.cos(index/25);
    return { openTime, closeTime:openTime+step-1, open, high:open+3, low:open-4, close:open+Math.sin(index)*2,
      volume:100, trades:3, isClosed:true, firstKnownTime:openTime+step };
  });
}

test('links reject an old confirmed parent exactly when the next source close is due', () => {
  assert.equal(link(source,last).status,'Aligned structure');
  assert.equal(link(source,last+899_999).status,'Aligned structure');
  for (const time of [last+900_000, last+1700*60_000]) {
    const row = link(source,time);
    assert.match(row.status,/Stale/);
    assert.equal(row.lastClosed,last);
    assert.deepEqual(row.points,[]);
  }
  const early = link(source,last-1);
  assert.deepEqual(early.points,[]);
  assert.equal(early.lastClosed,null);
  const withoutP3 = link({...source,activeParentP3:null},last);
  assert.equal(withoutP3.pendingP3,true);
  assert.ok(withoutP3.points.every(point=>point.pointKey!=='3'));
  const limited = evaluateDeskStructure(bars('1d',10,last),'1d');
  assert.doesNotMatch(link(source,last,limited).status,/Aligned|Conflicting/);
});

test('native Thursday closes and rolling 30-day months are distinct from UTC calendar months', () => {
  const week = Date.UTC(2026,11,10), month = Date.UTC(2027,0,1);
  const weekly = {...source,timeframe:'1w' as const,lastClosedTime:week};
  const monthly = {...source,timeframe:'1M' as const,lastClosedTime:month};
  assert.equal(linkedHistoryIssue('1w',weekly,caps['1w'],Date.UTC(2026,11,16)), null);
  assert.match(linkedHistoryIssue('1w',weekly,caps['1w'],Date.UTC(2026,11,17))!, /Stale/);
  assert.equal(linkedHistoryIssue('1M',monthly,caps['1M'],Date.UTC(2027,0,31)-1), null);
  assert.match(linkedHistoryIssue('1M',monthly,caps['1M'],Date.UTC(2027,0,31))!, /Stale/);
  const calendar = buildTimeframeCapabilities(new Set(['1d']))['1M'];
  assert.equal(linkedHistoryIssue('1M',monthly,calendar,Date.UTC(2027,0,31)), null);
  assert.match(linkedHistoryIssue('1M',monthly,calendar,Date.UTC(2027,1,1))!, /Stale/);
});

function inputs(tf:LiveTimeframe, series:LiveCandle[], time=cutoff):LinkedInput {
  const key = linkedSeriesKey('BTC',tf,caps[tf]);
  const window = studyWindow(series,tf,key);
  const structure = evaluateDeskStructure(window,tf,undefined,undefined,{instrument:'BTC',timeBasis:'provider-native'});
  return { coin:'BTC', primary:'1d', sources:[tf,tf], capabilities:caps, cutoff:time, reload:0,
    series:{[key]:series}, windows:{[tf]:window}, structures:{[tf]:structure}, settings:undefined, rules:undefined };
}

test('a stale early page plus a later live page cannot confirm a daily link or overwrite live history', () => {
  const early = bars('1m',480,Date.UTC(2026,11,14,19,40));
  const latest = bars('1m',480,Date.UTC(2026,11,16,21,34));
  const input = inputs('1m',[...early,...latest]);
  const before = structuredClone(input.series);
  const cold = linkedStudyHistory(input,{});
  assert.equal(cold.verified['1m'],undefined);
  assert.match(linkedHistoryIssue('1m',cold.snapshots['1m'],caps['1m'],cutoff)!, /Stale/);
  assert.equal(cold.requests.length,1);
  const [{id,params}] = cold.requests;
  assert.equal(params.endTimeMs,cutoff-1);
  assert.ok(params.targetBars>=431);
  const page = bars('1m',480);
  const fixed = linkedStudyHistory(input,{'1m':{id,candles:[...page,...latest],failed:false}});
  assert.deepEqual(fixed.windows['1m'],studyWindow(page,'1m'));
  assert.equal(fixed.verified['1m']?.lastClosedTime,cutoff);
  assert.equal(fixed.requests.length,0);
  assert.deepEqual(input.series,before);
  assert.equal(hasCurrentAuxiliaryHistory(early,linkedSeriesKey('BTC','1m',caps['1m']),'1m',cutoff),false);
  assert.equal(hasCurrentAuxiliaryHistory(page,linkedSeriesKey('BTC','1m',caps['1m']),'1m',cutoff),true);
});

test('limited, gapped and conflicting H1/H4 histories cannot feed linked overlays or parent areas', () => {
  for (const tf of ['1h','4h'] as const) {
    const series = bars(tf,480);
    for (const incomplete of [series.slice(-120),series.filter((_,i)=>i!==215)]) {
      const input = inputs(tf,incomplete);
      const limited = linkedStudyHistory(input,{});
      assert.match(linkedHistoryIssue(tf,limited.snapshots[tf],caps[tf],cutoff)!,/Limited history/);
      assert.equal(limited.verified[tf],undefined);
      assert.equal(limited.windows[tf],undefined);
      const [{id}] = limited.requests;
      const conflict = series.map((bar,i)=>i===410 ? {...bar, high:bar.high+1} : bar);
      const contested = linkedStudyHistory(input,{[tf]:{id,candles:conflict,failed:false}});
      assert.equal(contested.verified[tf],undefined);
      assert.equal(contested.requests.length,0);
      const filled = linkedStudyHistory(input,{[tf]:{id,candles:series,failed:false}});
      assert.equal(filled.verified[tf]?.lastClosedTime,cutoff);
      assert.equal(filled.windows[tf]?.at(-1)?.closeTime,cutoff-1);
    }
  }
});

test('empty or failed source responses do not loop and source changes invalidate private pages', () => {
  const input = inputs('1m',[]);
  const [{id}] = linkedStudyHistory(input,{}).requests;
  for (const failed of [true,false]) {
    const result = linkedStudyHistory(input,{'1m':{id,candles:[],failed}});
    assert.equal(result.requests.length,0);
    assert.equal(result.verified['1m'],undefined);
    assert.equal(result.failures['1m'], failed ? 'History request failed' : 'No source candles returned');
  }
  const pages = {'1m':{id,candles:bars('1m',480),failed:false}};
  for (const changed of [{coin:'ETH'}, {cutoff:cutoff-60_000}, {reload:1}]) {
    const result = linkedStudyHistory({...input,...changed},pages);
    assert.equal(result.requests.length,1);
    assert.equal(result.verified['1m'],undefined);
  }
  const request = (time:number) => linkedHistoryRequest('BTC','1w',caps['1w'],time,Date.UTC(2026,11,10),1);
  assert.equal(request(cutoff).id,request(cutoff+60_000).id);
  assert.notEqual(request(cutoff).id,request(cutoff+86_400_000).id);
});

test('an aggregated interval cannot borrow a different source or a later candle', () => {
  const h1 = buildTimeframeCapabilities(new Set(['15m']))['1h'];
  const key = linkedSeriesKey('BTC','1h',h1);
  const source = bars('1h',3,cutoff+3_600_000);
  const mixed = source.map((bar,i) => ({...bar,aggregatedFrom:i===0?'5m' as const:'15m' as const}));
  assert.deepEqual(linkedStudyWindow(key,'1h',h1,cutoff,[...source,...mixed]),[mixed[1]]);
});
