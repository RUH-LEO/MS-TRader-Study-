import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_APPEARANCE } from '../components/chartAppearance';
import { renderChartMarks } from '../components/chartMarkRenderer';
import { barAtOrBefore } from '../components/chartNavigation';
import type { LiveCandle, StructureBoxZone, StructureEventMark, StructurePointMark, StudyTradeSignal } from '../types/liveMarking';
import { getCoreStructureOverlays } from './chartDisplayModes';
import { buildCrossTfOverlays } from './signalsAndOverlays';
import { evaluateTimeframeStructure } from './structureEngine';

const step = 300_000;
const bars: LiveCandle[] = Array.from({ length: 8 }, (_, i) => ({
  openTime: i * step, closeTime: (i + 1) * step - 1, open: 100, close: 100, high: 101, low: 99,
  volume: 0, trades: 0, isClosed: true,
}));
const empty = evaluateTimeframeStructure([], '5m');
const watch = { id: 'watch', timeframe: '5m', model: 'M3', direction: 'short',
  time: step, triggerConfirmedAt: 2 * step, entryPrice: 100, stopLoss: 105,
  tp1: 90, tp2: NaN, planStatus: 'watch' } as StudyTradeSignal;
const area = { id: 'zone', sourceTf: '5m', kind: 'BRK', direction: 'bearish', scope: 'parent',
  sourcePointLabel: 'P2', sourceCandleTime: 0, revealTime: 4 * step, endTime: null,
  top: 110, bottom: 108, status: 'active' } as StructureBoxZone;
const pivot = { id: 'pivot', sourceTf: '5m', scope: 'parent', direction: 'bearish', label: '2',
  pointKey: '2', price: 109, extremeTime: step, confirmTime: 4 * step, status: 'confirmed' } as StructurePointMark;
const decision = { id: 'break', sourceTf: '5m', kind: 'BOS', scope: 'parent', direction: 'bullish', rule: { ruleId: 'BOS' },
  price: 117.4, label: 'BOS', time: 2 * step, confirmationTime: 2 * step, candleOpenTime: step } as StructureEventMark;

function paint(options: Partial<Parameters<typeof renderChartMarks>[0]>) {
  const fills: number[][] = [];
  const ctx = new Proxy({}, { get: (_, key) => {
    if (key === 'measureText') return (s: string) => ({ width: s.length * 6 });
    if (key === 'fillRect') return (...rect: number[]) => fills.push(rect);
    return () => {};
  } }) as CanvasRenderingContext2D;
  const hits = renderChartMarks({
    ctx, width: 900, height: 460, slot: 40, candleWidth: 20,
    candles: bars.slice(0, 4), seriesCandles: bars, effectiveCutoff: 8 * step,
    appearance: DEFAULT_APPEARANCE,
    overlays: { ...getCoreStructureOverlays(['1h']), showCrossTfOverlays: true, showSignals: true },
    timeframe: '5m', structure: empty, imports: [], signals: [], importedPlans: [], selectedId: null,
    priceToY: p => (125 - p) * 10, timeToX: t => 20 + t / step * 40,
    formatPrice: String, drawCandles: () => {}, fontOffset: 0, ...options,
  });
  return { hits, fills };
}

test('panning hides unrevealed zones, context captions, confirmed pivots and plans until their decision close', () => {
  const plan = { ...watch, triggerConfirmedAt: 4 * step };
  const scene = { structure: { ...empty, boxes: [area], points: [pivot] }, activeContextAreas: [area],
    currentPlan: plan, appearance: { ...DEFAULT_APPEARANCE, swingMode: 'detailed' as const } };
  assert.deepEqual(paint({ ...scene, candles: bars.slice(0, 3) }).hits, []);
  const { hits } = paint(scene);
  for (const id of ['zone', 'pivot', 'watch', 'watch-entry']) assert.ok(hits.some(h => h.id === id), id);
  assert.ok(paint({ ...scene, candles: bars.slice(3, 5) }).hits.some(h => h.id === 'watch-entry'));
  const waiting = { ...watch, lifecycleState: 'waiting-next-open' as const, time: 6 * step, triggerConfirmedAt: 6 * step };
  assert.deepEqual(paint({ currentPlan: waiting }).hits, []);
  assert.ok(paint({ currentPlan: waiting, candles: bars.slice(0, 6) }).hits.some(h => h.id === 'watch'));
});

test('imports keep source anchors, wait for the source close and fill only after reveal', () => {
  const source = { ...empty, boxes: [area], points: [pivot], events: [decision] };
  const imports = buildCrossTfOverlays('5m', { '1h': source }, ['1h']);
  assert.deepEqual(imports.map(m => [m.time, m.knownAt]), [[0, 4 * step], [step, 2 * step], [step, 4 * step]]);
  const earlier = paint({ imports, candles: bars.slice(0, 3) });
  assert.deepEqual(earlier.hits.flatMap(hit => hit.imports ?? []).map(item => item.category), ['event']);
  assert.equal(earlier.fills.some(([, y]) => y === 150), false);
  const atReveal = paint({ imports });
  assert.ok(atReveal.fills.some(([x, y]) => x === 160 && y === 150));
  assert.ok(atReveal.hits.some(hit => hit.imports?.some(item => item.category === 'point')));
});

test('15m developing D and E on a 5m replay wait for all source evidence to close', () => {
  const rows = [
    [96, 105, 95.5, 104], [104, 104.2, 98, 99], [99, 99.5, 95, 96], [96, 108, 95.8, 107],
    [107, 120, 106.5, 119], [119, 119.2, 113, 114], [114, 114, 108, 109], [109, 112, 108.5, 111.5],
    [111.5, 113.5, 111, 113], [113, 114.5, 112, 114], [114, 114.2, 109, 109.5], [109.5, 109.8, 102, 103],
    [103, 106, 102.5, 105.5], [105.5, 107.5, 105, 107], [107, 109, 106.5, 108.5], [108.5, 108.6, 103.5, 104],
    [104, 104.2, 100.5, 101],
  ].map(([open, high, low, close], i) => ({ ...bars[0], open, high, low, close,
    openTime: i * step * 3, closeTime: (i + 1) * step * 3 - 1 }));
  // The sixteenth candle adds retracement evidence to the same D wick as the fifteenth.
  for (const [count, label, wick] of [[15, 'D?', 14], [16, 'D?', 14], [17, 'E?', 16]] as const) {
    const source = evaluateTimeframeStructure(rows.slice(0, count), '15m');
    const item = buildCrossTfOverlays('5m', { '15m': source }, ['15m']).find(i => i.label === '[15m] ' + label);
    const knownAt = count * step * 3;
    assert.ok(item);
    assert.equal(item.time, wick * step * 3);
    assert.equal(item.knownAt, knownAt);
    const from = knownAt - 6 * step;
    const scene = { imports: [item], effectiveCutoff: knownAt,
      overlays: { ...getCoreStructureOverlays(['15m']), showCrossTfOverlays: true, showLocalAE: true },
      timeToX: (t: number) => 20 + (t - from) / step * 40,
      seriesCandles: bars.map(c => ({ ...c, openTime: c.openTime + from, closeTime: c.closeTime + from })) };
    const visible = (n: number) => paint({ ...scene, candles: scene.seriesCandles.slice(0, n) })
      .hits.some(hit => hit.imports?.includes(item));
    assert.equal(visible(5), false);
    assert.equal(visible(6), true);
  }
});

test('a session break cannot move a zone back over its own decision candle', () => {
  const candles = [bars[0], bars[1], bars[5], bars[6]];
  const zone = { ...area, revealTime: 2 * step };
  const { fills } = paint({ candles, structure: { ...empty, boxes: [zone] },
    timeToX: t => 20 + barAtOrBefore(candles, t) * 40 });
  assert.ok(fills.some(([x, y]) => x === 80 && y === 150));
});

test('mobile watch and latest break do not overlap and the BOS dot stays on the decision bar', () => {
  const { hits } = paint({ width: 320, structure: { ...empty, events: [decision] }, currentPlan: watch });
  const dot = hits.find(h => h.id === decision.id && h.priority === 3);
  assert.ok(dot && (dot.x1 + dot.x2) / 2 === 60);
  const a = hits.find(h => h.id === decision.id && h.priority === 6);
  const b = hits.find(h => h.id === watch.id && h.priority === 6);
  assert.ok(a && b);
  assert.ok(a.x2 <= b.x1 || a.x1 >= b.x2 || a.y2 <= b.y1 || a.y1 >= b.y2);
});
