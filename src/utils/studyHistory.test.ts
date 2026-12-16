import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { LiveCandle, LiveTimeframe } from '../types/liveMarking';
import { DEFAULT_LIVE_STUDY_SETTINGS } from './structureEngine';
import { evaluateDeskStructure, historyLines, historyRevision, initialStudyBars, referenceStart, studyWindow } from './studyHistory';
import { TIMEFRAME_APPROX_MS } from './timeframeAggregator';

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
