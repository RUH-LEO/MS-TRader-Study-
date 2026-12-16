import test from 'node:test';
import assert from 'node:assert/strict';
import type { LiveCandle, TimeframeStructureResult } from '../types/liveMarking';
import { evaluateModel6Context } from './signalsAndOverlays';
import { DEFAULT_LIVE_STUDY_SETTINGS, evaluateTimeframeStructure } from './structureEngine';
import { auditRecord } from './studyHistory';
import { model6Evidence, describeBlock } from './model6Evidence';

const hour = 3600000;
const day = 24 * hour;
const base = Date.UTC(2026, 8, 1);
const bar = (openTime:number, duration:number, open:number, high:number, low:number, close:number):LiveCandle =>
  ({openTime, closeTime:openTime+duration-1,open, high,low,close, volume:100,trades:1,isClosed:true});
const higher = (step=day) => [
  bar(base,step,105,110,98,100),
  bar(base+step,step,100,121,99,120),
  bar(base+2*step,step,120,125,115,123),
];
const known=base+3*day;
const source=higher();
const daily=evaluateTimeframeStructure(source,'1d');
test('marking export separates the three gap sources, first knowledge and first return',()=>{
  const candles=[...source,bar(known,day,123,126,104,121)];
  const result=evaluateTimeframeStructure(candles,'1d');
  const record=auditRecord(result,DEFAULT_LIVE_STUDY_SETTINGS);
  assert.deepEqual(record.gaps[0].sources,source.map(c=>c.openTime));
  assert.equal(record.gaps[0].known,known);
  assert.equal(record.gaps[0].tested,known+day);
  assert.equal(record.motherCandles.length,result.motherCandles.length);
});
const hours=[
  bar(known,hour,123,124,111,113),
  bar(known+hour,hour,113,114,106,109),
  ...Array.from({length:5},(_,i)=>bar(known+(2+i)*hour,hour,100,102,91,95)),
];
function observe(n:number, events:TimeframeStructureResult['events']=[], series=hours.slice(0,n)) {
  const hourly={...evaluateTimeframeStructure(series,'1h'), events};
  const context=evaluateModel6Context({'1d':daily,'1h':hourly},{'1d':source,'1h':series},known+n*hour);
  assert.equal('entryPrice' in context,false);
  return context.blocks!.watches[0];
}

test('M6 separates gap mitigation, first block return and later confirmed H1 MSS',()=>{
  const first=observe(1);
  assert.equal(first.gapTest,known+hour);
  assert.equal(first.contact,undefined);
  assert.deepEqual(first.block,{bottom:98,top:110});
  assert.deepEqual(first.gap,{bottom:110,top:115});
  const events=[1,2,4,9].map(n=>({confirmationTime:known+n*hour,sourceTf:'1h',
    scope:'parent',kind:'MSS',direction:'bullish'})) as TimeframeStructureResult['events'];
  assert.equal(observe(2,events).shift,undefined);
  const returned=observe(4,events);
  assert.equal(returned.contact,known+2*hour);
  assert.equal(returned.shift,known+4*hour);
  assert.equal(returned.beyond,1);
  assert.match(describeBlock(returned),/block tested .*H1 shift/);
  const later=observe(6);
  assert.equal(later.beyond,4);
  assert.match(later.explanation,/CHoCH detector off.*review four-close/);
  assert.equal(observe(6,[{...events[2],kind:'CHoCH'}]).beyond,1);
});

test('M6 withholds a claim about a first contact across unverified history or an incomplete close',()=>{
  for (const series of [hours.slice(1,4),[hours[0],hours[2],hours[3]],
    [...hours.slice(0,3),{...hours[3],isClosed:false}]]) {
    const watch=observe(4,[],series);
    assert.equal(watch?.contact,undefined);
    assert.match(watch.explanation,/incomplete/);
  }
  assert.deepEqual(model6Evidence({'1d':daily},{'1d':source},known-1).watches,[]);
  assert.deepEqual(model6Evidence({'1d':daily},{'1d':source},known+day).watches,[]);
});

test('M6 weekly bearish block uses the weekly source candle and does not infer a bullish shift',()=>{
  const weekly=higher(7*day).map(c=>({...c,open:220-c.open,close:220-c.close,high:220-c.low,low:220-c.high}));
  const last=weekly.at(-1)!.closeTime+1;
  const h=[bar(last,hour,97,102,96,98),bar(last+hour,hour,98,112,97,111)];
  const structures={'1w':evaluateTimeframeStructure(weekly,'1w'),'1h':evaluateTimeframeStructure(h,'1h')};
  const series={'1w':weekly,'1h':h};
  const returned=model6Evidence(structures,series,last+2*hour).watches[0];
  assert.equal(returned.tf,'1w');
  assert.equal(returned.direction,'bearish');
  assert.equal(returned.contact,last+2*hour);
  assert.equal(returned.shift,undefined);
  const foreign={...structures,'1h':{...structures['1h'],instrument:'another'}};
  assert.equal(model6Evidence(foreign,series,last+2*hour).watches[0]?.contact,undefined);
});

test('missing history cannot imply neutral direction or absence of previously touched blocks',()=>{
  const bars=[...source,bar(known,day,123,126,104,121)];
  const result=evaluateModel6Context({'1d':evaluateTimeframeStructure(bars,'1d')},{'1d':bars},known+day);
  assert.equal(result.available,false);
  assert.match(result.summary,/unavailable/);
  assert.match(result.blocks!.notes.join(' '),/H1 coverage cannot verify/);
  assert.doesNotMatch(result.blocks!.notes.join(' '),/no qualifying block/);
});
