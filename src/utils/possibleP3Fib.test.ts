
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_APPEARANCE } from '../components/chartAppearance';
import type { LiveCandle, StructurePointMark, StructureEventMark, StructureBoxZone } from '../types/liveMarking';
import { buildAutoFibs, fibConfluence } from './autoFibs';
import { selectNativeAutoFib } from './chartDisplayModes';

for (const direction of ['bullish', 'bearish'] as const) {
  test('FU01 ' + direction + ' possible P3 requires closed BOS and gives way to shallow at P3 confirmation', () => {
    const up = direction === 'bullish';
    const barSize = 300_000;
    const c = (i: number, low: number, high: number, close: number) => ({
      openTime: i * barSize, closeTime: (i+1) * barSize - 1, open: close, close, high, low,
      volume: 1, trades: 1, isClosed: true,
    } as LiveCandle);
    const m = (n: number) => up ? n : 200-n;
    const b = (i: number, low: number, high: number, close: number) => c(i, up ? low : m(high), up ? high : m(low), m(close));
    const candles = [b(0,104,110,108), b(1,100,107,101), b(2,106,114,112), b(3,110,118,116), b(4,110,116,111)];
    const time = (i: number) => candles[i].closeTime + 1;
    const rule = {ruleId:'L03-R04',lecture:'L03',summary:'Fixture',kind:'teacher-rule' as const};
    const p = (pointKey: StructurePointMark['pointKey'], i: number, confirmIdx: number, price: number): StructurePointMark => ({
      id:pointKey, scope:'parent', sourceTf:'5m', direction, sequenceId:1, pointKey, label:pointKey,
      price:m(price), extremeTime:candles[i].openTime, extremeIdx:i, confirmTime:time(confirmIdx),
      confirmIdx,status:'confirmed',rule,evidence:[],
    });
    const first = [p('1',0,2,110),p('2',1,2,100)];
    const bos: StructureEventMark = {id:'bos', kind:'BOS', scope:'parent',sourceTf:'5m',direction, label:'BOS',
      price:m(110), referenceTime:candles[0].openTime,candleIdx:2,time:time(2),rule,evidence:[]};
    const projection = buildAutoFibs(candles.slice(0,3), first,[bos],'5m')[0];
    assert.equal(projection.kind, 'FIB-P3');
    assert.deepEqual(projection.anchors, [{time:0,price:m(110)},{time:barSize,price:m(100)}]);
    assert.deepEqual(projection.levels.map(l=>[l.ratio,Number(l.price.toFixed(2))]),[[1,m(110)],[1.414,m(114.14)],[1.618,m(116.18)],[2,m(120)]]);
    assert.deepEqual(fibConfluence([projection],{bottom:0,top:200,status:'active'} as StructureBoxZone),[]);
    assert.deepEqual(buildAutoFibs(candles,first,[],'5m'),[]);
    assert.deepEqual(buildAutoFibs(candles.map((bar,i)=>i===2?{...bar,isClosed:false}:bar),first,[bos],'5m'),[]);
    const later = buildAutoFibs(candles,[...first,p('3',3,4,118)],[bos],'5m');
    const select=(at:number,kind=DEFAULT_APPEARANCE.fibSelection,history=false)=>selectNativeAutoFib(
      later,'5m',{...DEFAULT_APPEARANCE,fibSelection:kind},history,at-1,at);
    assert.equal(select(time(2)-1),undefined);
    assert.equal(select(time(2))?.kind,'FIB-P3');
    assert.equal(select(time(2))?.historical,false);
    assert.equal(select(time(4))?.kind,'FIB-03');
    assert.deepEqual(select(time(4))?.anchors,[{time:barSize,price:m(100)},{time:3*barSize,price:m(118)}]);
    assert.equal(select(time(4),'FIB-P3'),undefined);
    assert.equal(select(time(4),'FIB-P3',true)?.historical,true);
    assert.equal(select(time(4),'FIB-02',true),undefined);
    const subsequentBar = b(5, 113, 124, 123);
    const subsequentBos = { ...bos, id:'later-bos', candleIdx:5, time:subsequentBar.closeTime + 1 };
    const full = buildAutoFibs([...candles,subsequentBar], [...first,p('3',3,4,118)], [bos,subsequentBos], '5m');
    const panned = (at:number) => selectNativeAutoFib(full,'5m',DEFAULT_APPEARANCE,false,at-1,at);
    assert.deepEqual(panned(time(4))?.anchors,select(time(4))?.anchors);
    assert.equal(panned(time(4))?.historical,false);
    assert.equal(panned(subsequentBos.time),undefined);
  });
}

