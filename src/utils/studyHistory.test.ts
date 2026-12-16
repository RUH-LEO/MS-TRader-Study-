import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { LiveCandle, LiveTimeframe } from '../types/liveMarking';
import { DEFAULT_LIVE_STUDY_SETTINGS } from './structureEngine';
import { evaluateDeskStructure, historyLines, historyRevision, initialStudyBars, referenceStart, studyWindow, rememberStudyOrigin } from './studyHistory';
import { TIMEFRAME_APPROX_MS } from './timeframeAggregator';
import { replayHistoryWindow, replayTimeline } from './manualStudyDisplay';

const options = {...DEFAULT_LIVE_STUDY_SETTINGS, wickFilterEnabled:false};
function candles(tf:LiveTimeframe, count:number, end = Date.UTC(2026,11,16,20)): LiveCandle[] {
  const step = TIMEFRAME_APPROX_MS[tf];
  return Array.from({length:count}, (_,i) => {
    const openTime = end - step*(count-i);
    const open = 200 + 10*Math.sin(i/8) + Math.cos(i/25)*15;
    return {openTime, closeTime:openTime+step-1, open, high:open+3, low:open-4, close:open+Math.sin(i)*2,
      volume:100, trades:3, isClosed:true};
  });
}
const mark = (bars:LiveCandle[],tf:LiveTimeframe) => evaluateDeskStructure(studyWindow(bars,tf),tf,options,undefined,
  {feed:'hyperliquid',instrument:'BTC',timeBasis:'provider-native'});

test('one cutoff keeps identical points, boxes, events, returns and Fib across page lengths', () => {
  for (const tf of ['4h','1d','5m','1h'] as const) {
    const all = candles(tf,850);
    const latest = mark(all,tf);
    assert.equal(latest.history?.limited,false);
    for(const n of [479,480,490,540,650]) assert.deepEqual(mark(all.slice(-n),tf),latest);
    assert.equal(studyWindow([...all,{...all.at(-1)!,isClosed:false}],tf)[0].openTime,latest.history?.start);
    assert.equal(mark(all.slice(0,-1),tf).history?.start,latest.history?.start);
    assert.equal(historyLines(latest).join(' ').includes('wick off'),true);
  }
});

test('H4 keeps the quarter through the first warmup month and reconstructs the November shift from October', () => {
  for(const stamp of [Date.UTC(2026,10,9),Date.UTC(2026,10,11),Date.UTC(2026,11,16),Date.UTC(2027,0,31)]) {
    assert.equal(referenceStart(stamp,'4h'),Date.UTC(2026,9,1));
    assert.ok(initialStudyBars('4h',stamp+14400000) >= (stamp-Date.UTC(2026,9,1))/14400000+1);
  }
  assert.equal(referenceStart(Date.UTC(2027,1,1),'4h'),Date.UTC(2027,0,1));
  assert.equal(referenceStart(Date.UTC(2026,11,1),'1M'),Date.UTC(2022,0,1));
});

test('incomplete daily seed or missing bar withholds Fib, corrected evidence gets a new revision', () => {
  const bars = candles('1d',500,Date.UTC(2026,11,16));
  for (const shortened of [bars.slice(-380),bars.filter((_,i)=>i !== 240)]) {
    const view = mark(shortened,'1d');
    assert.equal(view.history?.limited,true);
    assert.deepEqual(view.autoFibs,[]);
  }
  const corrected = bars.map((c,i) => i===240 ? {...c, high:c.high+1} : c);
  assert.equal(historyRevision(bars,corrected),bars[240].openTime);
  assert.equal(historyRevision(bars.slice(0,-1),bars),undefined);
  assert.notEqual(mark(bars,'1d').history?.edition,mark(corrected,'1d').history?.edition);
  assert.equal(mark(bars,'1d').history?.limited,false);
});

test('native 30-day candles must cover the UTC start even if their opens do not fall on Jan 1', () => {
  const bars = candles('1M',88,Date.UTC(2026,11,3));
  const x = mark(bars,'1M');
  assert.equal(x.history?.referenceStart,Date.UTC(2022,0,1));
  assert.equal(x.history?.start,Date.UTC(2021,11,29));
  assert.equal(x.history?.limited,false);
  for (const gap of [Date.UTC(2021,11,29),Date.UTC(2022,0,28)]) {
    const incomplete = mark(bars.filter(b=>b.openTime!==gap),'1M');
    assert.equal(incomplete.history?.limited,true);
    assert.deepEqual(incomplete.autoFibs,[]);
  }
});

test('a pinned native monthly series keeps the covering candle at New Year and uses real 30-day closes', () => {
  const tf='1M', key='MONTHLY::1M::provider-native', now=Date.UTC(2026,11,3);
  const step = TIMEFRAME_APPROX_MS[tf];
  const all = candles(tf,90,now + 2*step);
  const read=(rows:LiveCandle[])=>evaluateDeskStructure(studyWindow(rows,tf,key),tf,options,undefined,
    {instrument:'MONTHLY',timeBasis:'provider-native'});
  const before=read(all.slice(0,-2));
  rememberStudyOrigin(key,before,tf,now);
  const after=read(all);
  assert.equal(after.history?.limited,false);
  assert.equal(after.history?.start,Date.UTC(2021,11,29));
  assert.equal(after.history?.count,before.history!.count+2);
  assert.deepEqual(read(all.slice(0,-2)),before);
  // The provider's fixed cadence is three days ahead of the Jan 1 seed.
  // A reload between the estimated rollover and the actual close still
  // needs the complete old window.
  const through = after.history!.start + 4671*step;
  const older = read(candles(tf,4800,through));
  assert.equal(older.history?.version,1);
  assert.equal(older.history?.limited,false);
  const request = initialStudyBars(tf,through + step/2,key);
  assert.ok(request >= older.history!.count && request <= 4800);
  const newer = read(candles(tf,4800,through + step));
  assert.equal(newer.history?.version,2);
  assert.equal(newer.history?.limited,false);
  assert.equal(newer.history?.origin,after.history?.origin);
  const jan1=Date.UTC(2027,0,1);
  const native=candles(tf,1,jan1);
  assert.equal(replayTimeline(native,jan1+step-1,tf).covered,false);
  assert.equal(replayTimeline(native,jan1+step-2,tf).covered,true);
  const calendar=[{...native[0],openTime:Date.UTC(2026,11,1),timeBasis:'calendar-resampled' as const}];
  assert.equal(replayTimeline(calendar,jan1+step-1,tf).covered,true);
  assert.equal(replayTimeline(calendar,Date.UTC(2027,1,1)-1,tf).covered,false);
});

test('a saved live seed extends across a default block edge without losing or renumbering earlier evidence', () => {
  const tf = '1m', key = 'EXTEND::1m::provider-native', boundary = Date.UTC(2026,11,16,20,48);
  const all = candles(tf,920,boundary+96*60_000);
  const pinned = (rows: LiveCandle[]) => evaluateDeskStructure(studyWindow(rows,tf,key),tf,options,undefined,
    {feed:'hyperliquid',instrument:'EXTEND',timeBasis:'provider-native'});
  const before = pinned(all.slice(0,-96));
  assert.equal(before.history?.limited,false);
  rememberStudyOrigin(key,before,tf,boundary);
  const after = pinned(all);
  assert.equal(after.history?.start,before.history?.start);
  assert.equal(after.history?.count,before.history!.count+96);
  const previous = before.points.filter(p=>p.status==='confirmed');
  assert.ok(previous.length);
  for (const p of previous) assert.deepEqual(after.points.find(q=>q.id===p.id),p);
  assert.equal(after.history?.limited,false);
  assert.ok(initialStudyBars(tf,after.history!.through,key)>=after.history!.count);
  const pin = after.history!.through-1;
  const short = all.slice(-480);
  const page = replayHistoryWindow(short,replayTimeline(short,pin,tf),pin,tf,pin+1,tf,key);
  assert.ok(page.requestThrough && page.requestThrough+1-page.targetBars*60_000<=before.history!.start);
  assert.deepEqual(pinned(all.slice(-after.history!.count)),after);
  assert.deepEqual(pinned(all.slice(0,-96)),before);
  const incomplete = pinned(all.slice(-480));
  assert.equal(incomplete.history?.limited,true);
  assert.deepEqual(incomplete.autoFibs,[]);
});

test('reading replay and stale or partial snapshots never writes a seed, and a reload retains the live seed', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis,'window');
  const storage=new Map<string,string>();
  const writes:string[]=[];
  Object.defineProperty(globalThis,'window',{configurable:true,value:{localStorage:{
    getItem:(k:string)=>storage.get(k)??null,
    setItem:(k:string,v:string)=>{writes.push(k);storage.set(k,v);},
  }}});
  try {
    const key='DURABLE::1m::provider-native', now=Date.UTC(2026,11,16,21,34);
    const data=candles('1m',1500,now);
    const read=(rows:LiveCandle[])=>evaluateDeskStructure(studyWindow(rows,'1m',key),'1m',options,undefined,
      {instrument:'DURABLE',timeBasis:'provider-native'});
    const live=read(data);
    rememberStudyOrigin(key,read(data.slice(0,-2)),'1m',now);
    rememberStudyOrigin(key,read(data.slice(-80)),'1m',now);
    assert.equal(writes.length,0);
    rememberStudyOrigin(key,live,'1m',now);
    assert.equal(writes.length,1);
    assert.deepEqual(read(data.slice(-480)),live);
    // Both sides of the old 20:49 UTC rollover use the verified 14:09 seed.
    for (const n of [45,46]) assert.equal(read(data.slice(0,-n)).history?.start,live.history?.start);
    const earlier=read(data.slice(0,-320));
    assert.equal(earlier.history?.limited,false);
    assert.equal(earlier.history?.version,-1);
    assert.deepEqual(read(data),live);
    assert.deepEqual(read(data.slice(0,-320)),earlier);
    assert.equal(writes.length,1);
  } finally {
    if (original) Object.defineProperty(globalThis,'window',original);
    else Reflect.deleteProperty(globalThis,'window');
  }
});

test('provider-budget rollover is bounded, explicit and repeatable on rewind', () => {
  const key='LIMIT::1m::provider-native',now=Date.UTC(2026,11,16,21,34);
  const first=mark(candles('1m',480,now),'1m');
  rememberStudyOrigin(key,first,'1m',now);
  const anchor=first.history!.start, step=TIMEFRAME_APPROX_MS['1m'];
  const boundary=anchor+4670*step;
  const read=(end:number)=>evaluateDeskStructure(studyWindow(candles('1m',4800,end),'1m',key),'1m',options,undefined,
    {instrument:'LIMIT',timeBasis:'provider-native'});
  const a=read(boundary), b=read(boundary+step);
  assert.equal(a.history?.version,1);
  assert.equal(a.history?.count,4670);
  assert.equal(b.history?.version,2);
  assert.equal(b.history?.count,400);
  assert.equal(b.history?.origin,anchor);
  assert.equal(b.history?.limited,false);
  assert.match(historyLines(b).join(' '),/window 2/);
  assert.equal(referenceStart(boundary-step,'1m',key),anchor);
  assert.ok(initialStudyBars('1m',boundary,key)<=4800);
});
