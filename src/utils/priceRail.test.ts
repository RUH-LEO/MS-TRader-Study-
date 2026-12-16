import test from 'node:test';
import assert from 'node:assert/strict';
import { placePriceRail } from '../components/priceRail';
import { renderChartMarks } from '../components/chartMarkRenderer';
import { DEFAULT_APPEARANCE } from '../components/chartAppearance';
import type { LiveCandle, LiveOverlayVisibility, StudyTradeSignal } from '../types/liveMarking';

test('packed short Entry, SL and TP badges retain vertical price order and true anchor Y', () => {
  const anchors = [{ index: 0, y: 440, height: 23 }, { index: 1, y: 438, height: 13 },
    { index: 2, y: 442, height: 17 }, { index: 3, y: 439, height: 20 }];
  const rows = placePriceRail(anchors, 460);
  assert.deepEqual(rows.map(row => row.index), [1, 3, 0, 2]);
  assert.deepEqual(rows.map(row => row.y), [438, 439, 440, 442]);
  assert.ok(rows.every((row, i) => row.top >= 3 && row.top + row.height <= 457 &&
    (!i || row.top >= rows[i - 1].top + rows[i - 1].height + 4)));
});

test('compressed chart holds trade levels before optional Fibs and does not invent visible anchors', () => {
  const labels = [27, 24, 30, -1, 20, Number.NaN, 31].map((y,index) => ({ index, y, height: 14 }));
  const rows = placePriceRail(labels, 60, 3);
  assert.deepEqual(rows.map(row => row.index), [1, 0, 2]);
  assert.ok(rows.every((row, i) => row.top >= 3 && row.top + row.height <= 57 &&
    (!i || row.top >= rows[i-1].top + rows[i-1].height + 4)));
  assert.deepEqual(placePriceRail(labels, 9), []);
  assert.deepEqual(placePriceRail(labels.slice(3, 6), 100).map(row => row.index), [4]);
});

test('5m M3 Watch renderer packs the real price anchors and never paints a missing TP2', () => {
  const c: LiveCandle = { openTime:0, closeTime:299999, open:42710, high:42751, low:42670,
    close:42677, volume:0, trades:0, isClosed:true };
  const signal = { id:'watch', timeframe:'5m', model:'M3', direction:'short', time:0,
    entryPrice:42752, stopLoss:42829, tp1:42618, tp2:NaN, planStatus:'watch' } as StudyTradeSignal;
  const texts = new Map<string, number>();
  const dots: number[][] = [];
  const ctx = new Proxy({}, { get: (_, key) => {
    if (key === 'measureText') return (s:string) => ({width:s.length*6});
    if (key === 'fillText') return (s:string,_x:number,y:number) => texts.set(s,y);
    if (key === 'arc') return (x:number,y:number) => dots.push([x,y]);
    return () => undefined;
  }, set:() => true }) as CanvasRenderingContext2D;
  const priceToY = (price:number) => 430 - (price - 42618) / 40;
  const hits = renderChartMarks({ctx, width:320, height:460, slot:18, candleWidth:8,
    candles:[c], currentPlan:signal, appearance:DEFAULT_APPEARANCE,
    overlays:{showSignals:true,crossTfSources:[],step2CheckMode:false,showParent123:false,
      showLocalAE:false,showQmlBoxes:false,showBreakerBoxes:false,showHistoricalBoxes:false,
      showBos:false,showMss:false,showSweepsAndFailedMss:false,showMotherCandles:false,
      showCrossTfOverlays:false,showFibs:false} satisfies LiveOverlayVisibility, timeframe:'5m', structure:null,
    imports:[], signals:[signal], importedPlans:[], selectedId:null, priceToY, timeToX:() => 9,
    formatPrice:String, drawCandles:() => undefined,fontOffset:0});
  const badges = [...texts].filter(([s]) => /\b(SL|ENTRY|TP1)\b/.test(s)).sort((a,b) => a[1]-b[1]);
  assert.deepEqual(badges.map(([s]) => s), [
    '[5m] SL 42829 · Watch', '[5m] ENTRY 42752 · Watch', '[5m] TP1 42618 · 1.74R · Watch',
  ]);
  assert.equal([...texts.keys()].some(s => s.includes('TP2')), false);
  for (const [key, price] of [['sl',42829],['entry',42752],['tp1',42618]] as const) {
    assert.ok(dots.some(([x,y]) => x === 320 && y === priceToY(price)));
    assert.ok(hits.some(hit => hit.id === 'watch-' + key && hit.priority === 6 && hit.target?.item.id === 'watch'));
  }
});
