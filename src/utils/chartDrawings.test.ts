import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { manualFibLevels, measuredRR, parseDrawings, projectDrawingPoint, readDrawingPoint,
  reverseChanges, serializeDrawings, visibleDrawings, type DrawingAxes, type ManualDrawing } from './chartDrawings';

const axes: DrawingAxes = {
  minPrice: 0, maxPrice: 100, plotHeight: 200, slotWidth: 10,
  candles: [1000, 2000, 4000].map(openTime => ({ openTime, closeTime: openTime + 999, open: 49,
    high: 63, low: 37, close: 52, volume: 0, trades: 0, isClosed: true })),
};
const drawing: ManualDrawing = { id: 'one', symbol: 'BTC', timeframe: '1m', tool: 'trend',
  points: [{ time: 1000, price: 37 }, { time: 4000, price: 63 }], text: '', color: '#67e8f9',
  width: 2, dashed: false, locked: false };

test('time/price anchors survive irregular bar spacing, zoom and pan outside the viewport', () => {
  for (const time of [500, 1000, 1500, 2000, 2500, 4000, 6800]) {
    const point = { time, price: 52 };
    for (const view of [axes, { ...axes, slotWidth: 35, minPrice: -10, maxPrice: 175 }]) {
      const { x, y } = projectDrawingPoint(point, view);
      assert.deepEqual(readDrawingPoint(x, y, view, false), point);
    }
  }
  assert.deepEqual(readDrawingPoint(12, 72, axes, true), { time: 2000, price: 63 });
});

test('manual retracements run back from the extreme and extensions project the signed leg from anchor three', () => {
  const points = [100, 140, 115].map((price,i) => ({ time: i, price }));
  assert.equal(manualFibLevels('retracement', points.slice(0, 2)).find(l => l.ratio === 0.5)?.price, 120);
  assert.equal(manualFibLevels('extension', points)[0].price, 155);
  assert.equal(manualFibLevels('extension', [points[1], points[0], points[2]])[0].price, 75);
  assert.deepEqual(manualFibLevels('extension', points.slice(0, 2)), []);
});

test('manual risk/reward validates direction independently of model plans', () => {
  const points = [100, 90, 130].map((price,i) => ({ time: i, price }));
  assert.equal(measuredRR('long', points), 3);
  assert.equal(measuredRR('short', points), null);
  assert.equal(measuredRR('short', [points[0], points[2], points[1]]), 1 / 3);
  assert.equal(measuredRR('long', [points[0], points[0], points[2]]), null);
});

test('drawings isolated by asset, optional timeframe visibility and replay cursor', () => {
  const second = { ...drawing, id: 'two', timeframe: '15m' as const };
  const source = [drawing, second, { ...drawing, symbol: 'SOL' }];
  assert.deepEqual(visibleDrawings(source, 'BTC', '1m', false), [drawing]);
  assert.deepEqual(visibleDrawings(source, 'BTC', '1m', true, 4000), [drawing, second]);
  assert.deepEqual(visibleDrawings(source, 'BTC', '1m', true, 3999), []);
});

test('import validates the entire file before editing and round-trips text and anchors', () => {
  assert.deepEqual(parseDrawings(serializeDrawings([drawing], 'BTC'), 'BTC'), [drawing]);
  for (const items of [[drawing, drawing], [{ ...drawing, color: 'javascript:1' }],
    [{ ...drawing, points: [] }], [{ ...drawing, tool: '__proto__' }]]) {
    assert.throws(() => parseDrawings(serializeDrawings(items as ManualDrawing[], 'BTC'), 'BTC'));
  }
  assert.throws(() => parseDrawings(serializeDrawings([drawing], 'BTC'), 'SOL'));
  const change = [{ before: null, after: drawing }];
  assert.deepEqual(reverseChanges(reverseChanges(change)), change);
});
