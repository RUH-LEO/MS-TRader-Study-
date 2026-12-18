import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WhyMarkInspectorPanel } from '../components/LiveMarkingPanels';
import test from 'node:test';
import { DEFAULT_APPEARANCE } from '../components/chartAppearance';
import { renderChartMarks } from '../components/chartMarkRenderer';
import type { AutoFib, LiveCandle, LiveTimeframe, StructureBoxZone, StructureEventMark, StructurePointMark, TimeframeStructureResult } from '../types/liveMarking';
import * as display from './chartDisplayModes';
import { fibLevels } from './autoFibs';

const day = 86_400_000;
const cutoff = Date.parse('2026-12-16T20:35:00Z');
const date = (d: string) => Date.parse(d + 'T00:00:00Z');
const settings = { ...DEFAULT_APPEARANCE, fibKinds: ['FIB-03'] as AutoFib['kind'][] };
const fib = (historical: boolean): AutoFib => {
  const anchors = historical
    ? [{ time: date('2025-04-03'), price: 74442 }, { time: date('2025-08-14'), price: 124598 }]
    : [{ time: date('2025-08-14'), price: 124598 }, { time: date('2026-02-05'), price: 60000 }];
  return {
    id: 'leg', sourceTf: '1w', kind: historical ? 'FIB-03' : 'FIB-02', scope: 'parent',
    historical, status: 'confirmed', direction: historical ? 'bullish' : 'bearish',
    triggerTime: date(historical ? '2025-07-17' : '2026-02-12'),
    confirmedTime: date(historical ? '2025-09-11' : '2026-03-05'),
    anchors, levels: fibLevels(anchors, [0.236, 0.382, 0.5, 0.618]),
  };
};
const weekly = {
  id: 'weekly-parent', kind: 'BRK', direction: 'bullish', scope: 'parent', sourceTf: '1w',
  status: 'tested', sourcePointLabel: 'P2', sourceCandleTime: date('2024-08-01'),
  revealTime: date('2024-11-07'), touchedAt: date('2026-12-10'),
  bottom: 49020, top: 55104, oversizedOverrideApplied: true,
} as StructureBoxZone;
const local = { ...weekly, id: 'weekly-local', bottom: 93395, top: 94569, direction: 'bearish',
  scope: 'local', status: 'active', revealTime: date('2026-02-05'), touchedAt: undefined } as StructureBoxZone;
const overlays = { ...display.getCoreStructureOverlays([]), showFibs: true, showLocalAE: true };

test('C04 weekly FIB-03 obeys history, remains dated and never creates live overlap', () => {
  const archive = fib(true);
  const fibs = [archive, fib(false)];
  assert.equal(display.selectNativeAutoFib(fibs, '1w', settings, false, cutoff, cutoff), undefined);
  assert.equal(display.selectNativeAutoFib(fibs, '1w', settings, true, cutoff, cutoff), archive);
  assert.equal(display.selectNativeAutoFib(fibs, '1w', settings, true, cutoff, archive.triggerTime), undefined);
  const params = { overlays, appearance: settings, timeframe: '1w' as const, cutoff,
    structure: { autoFibs: fibs, boxes: [weekly], parentDirection: 'bullish' } as TimeframeStructureResult };
  assert.match(display.resolveEffectiveOverlayStates(params).autoFib.detail, /no current.*FIB-03.*history/i);
  const shown = display.resolveEffectiveOverlayStates({ ...params, overlays: { ...overlays, showHistoricalBoxes: true } });
  assert.match(shown.autoFib.detail, /historical.*bullish.*17 Jul 2025.*74,442.*124,598/i);
  const overlap = { ...weekly, bottom: 106000, top: 108000, status: 'active' as const };
  assert.equal(display.fibOverlap(archive, [overlap], 105000, 113000, cutoff), undefined);
});

test('C05 weekly context names the actual source with full UTC dates', () => {
  assert.equal(display.zoneHistory(weekly, date('2026-02-12')),
    'Prior cycle · Known 7 Nov 2024 · tested 10 Dec 2026 · research bounds');
  const f = fib(false);
  const sources = [weekly, { ...local, status: 'historical' as const }, { ...local, revealTime: cutoff + 1 }, local];
  assert.equal(display.fibOverlap(f, sources, 92299, 99921.564, cutoff), local);
  const desc = display.describeAutoFib(f, settings, { boxes: sources, parentDirection: 'bullish' }, cutoff);
  assert.match(desc, /bearish.*12 Feb 2026.*124,598.*60,000/i);
  assert.match(desc, /1w local breaker.*93,395.*94,569/i);
  assert.doesNotMatch(desc, /49,020/);
});

const point = (tf: LiveTimeframe, id: string, key: StructurePointMark['pointKey'], i: number, seq: number): StructurePointMark => ({
  id, sourceTf: tf, extremeTime: cutoff - i * day, confirmTime: cutoff - (i - 1) * day, price: 120 - i,
  sequenceId: seq, direction: 'bearish', pointKey: key, scope: key === 'A' || key === 'E' ? 'local' : 'parent',
  label: key.replace('.', '·'), status: 'confirmed',
} as StructurePointMark);
function paint(tf: LiveTimeframe, width: number, points: StructurePointMark[], events: StructureEventMark[] = [], limited = false) {
  const candles = Array.from({ length: 20 }, (_, i) => ({ openTime: cutoff - (20 - i) * day, closeTime: cutoff - (19 - i) * day - 1,
    isClosed: true, open: 100, close: 100, high: 102, low: 98 } as LiveCandle));
  const texts: string[] = [];
  const ctx = new Proxy({}, { get: (_, k) => k === 'measureText' ? (t: string) => ({ width: t.length * 6 })
    : k === 'fillText' ? (t: string) => texts.push(t) : () => {} }) as CanvasRenderingContext2D;
  const slot = width / candles.length;
  const hits = renderChartMarks({ ctx, width, height: 460, slot, candles, candleWidth: slot * 0.65,
    appearance: DEFAULT_APPEARANCE, overlays: { ...overlays, showFibs: false, showHistoricalBoxes: true },
    timeframe: tf, structure: { points, events, boxes: [], motherCandles: [], history: { limited } } as unknown as TimeframeStructureResult,
    imports: [], signals: [], importedPlans: [], selectedId: null, priceToY: p => (125 - p) * 10,
    timeToX: t => slot * (20.5 - (cutoff - t) / day), formatPrice: String, drawCandles: () => {}, fontOffset: 0 });
  return { hits, texts };
}
test('C06 shared wick has one caption and both inspection targets, distinct As survive', () => {
  for (const tf of ['4h', '1d'] as const) {
    const points = [point(tf, 'old', '3', 10, 4), point(tf, 'roll', '3.4', 10, 5),
      point(tf, 'first', 'A', 8, 4), point(tf, 'second', 'A', 6, 5)];
    const { hits, texts } = paint(tf, 900, points);
    assert.ok(texts.includes('3 → 3.4'));
    assert.equal(texts.includes('3'), false);
    assert.deepEqual(hits.find(h => h.priority === 6 && h.members?.length === 2)?.members?.map(m => m.item.id), ['old', 'roll']);
    for (const id of ['first', 'second']) assert.ok(hits.some(h => h.id === id && h.priority === 6));
    assert.doesNotMatch(paint(tf, 900, points, [], true).texts.join(' '), /3[.·]4/);
  }
});
test('C06 latest MSS survives dense narrow layouts, older marks expand, Local E uses the source time', () => {
  const events = Array.from({ length: 14 }, (_, i) => ({
    id: 'shift-' + i, sourceTf: '5m', kind: 'MSS', label: 'MSS+', scope: 'parent', price: 108,
    time: cutoff - (14 - i) * day, direction: 'bullish', rule: { ruleId: 'L04-MSS' },
  } as StructureEventMark));
  for (const w of [205, 320, 900]) {
    const { hits } = paint('5m', w, [], events);
    assert.ok(hits.some(h => h.id === 'shift-13' && h.priority === 6));
    assert.ok(hits.some(h => h.priority === 6 && (h.members?.length ?? 0) > 2));
  }
  for (const seq of [12, 22]) {
    const { texts } = paint('1h', 900, [point('1h', 'local-e', 'E', 5, seq)]);
    assert.match(texts.join(' '), /Local E.*11 Dec.*20:35/);
    assert.doesNotMatch(texts.join(' '), /#/);
  }
});
test('C03 inspector and imports suppress unverified rolls and preserve decimal prices and original records', () => {
  const event = {
    id: 'bos', kind: 'BOS', scope: 'parent', sourceTf: '4h', direction: 'bullish', price: 3.14,
    label: 'BOS > 3·3', time: cutoff, candleIdx: 1,
    rule: { ruleId: 'L03-BOS-ROLL', lecture: 'Lecture 03', summary: 'Body close above prior P3 (3.14) locks 3·4.', kind: 'teacher-rule' },
    evidence: [{ openTime: cutoff - day, role: 'Old P3 Wick (3·1 Anchor)', isClosed: true, open: 3.1, high: 3.14, low: 2, close: 3.13 }],
  } satisfies StructureEventMark;
  const panel = (limitedHistory: boolean) => renderToStaticMarkup(createElement(WhyMarkInspectorPanel, {
    selectedMark: { kind: 'event', item: event }, limitedHistory, codebookRules: [], onClearSelection: () => {},
  }));
  assert.match(panel(false), /3·3/);
  const limited = panel(true);
  assert.match(limited, /Limited history/);
  assert.doesNotMatch(limited, /3·\d/);
  assert.match(limited, /prior P3 \(3\.14\)/);
  assert.equal(event.label, 'BOS > 3·3');
  const imports = [
    { ...event, label: '[4h] P3·4', category: 'point' as const, status: 'confirmed' as const },
    { ...event, label: '[1h] BOS > 3·3', sourceTf: '1h' as const, category: 'event' as const, status: 'confirmed' as const },
  ];
  const labels = display.importedStructureLabels(imports, { '4h': { history: { limited: true } } as TimeframeStructureResult });
  assert.equal(labels[0].label, '[4h] roll · limited history');
  assert.equal(labels[1], imports[1]);
  assert.equal(imports[0].label, '[4h] P3·4');
});

test('A3 H1 preference is effective only below H1 and survives returning to 15m', () => {
  assert.deepEqual((['15m', '1h', '4h', '1w', '15m'] as const).map(tf => display.canFollowH1(tf)), [true, false, false, false, true]);
});
test('A5 labels quote sources separately and suppresses both live prices in replay', () => {
  const close = { close: 43949, isClosed: true } as LiveCandle;
  const live = display.chartPrices(false, 43933.5, 43982, close);
  assert.deepEqual(live, { reference: 43933.5, feed: 43982, lastClosed: 43949 });
  assert.equal(display.chartPrices(false, 42000, 43000, close).lastClosed, 43949);
  assert.deepEqual(display.chartPrices(true, 43933.5, 43982, close), { reference: undefined, feed: undefined, lastClosed: 43949 });
});

test('a panned price axis uses its visible close, not the latest feed candle', () => {
  const close = { close: 43949, isClosed: true } as LiveCandle;
  assert.deepEqual(display.chartAxisPrice(false, true, close, 45000), {price:45000,label:'Feed candle'});
  assert.deepEqual(display.chartAxisPrice(false, false, close, 45000), {price:43949,label:'View close'});
  assert.deepEqual(display.chartAxisPrice(true, true, close, 45000), {price:43949,label:'Replay close'});
  assert.deepEqual(display.chartAxisPrice(true, false, close, 45000), {price:43949,label:'View close'});
  assert.deepEqual(display.chartAxisPrice(true,true,{...close,isClosed:false},45000),{price:43949,label:'Replay preview'});
  assert.equal(display.chartAxisPrice(false,true,undefined,45000),undefined);
});

test('Fib explanation distinguishes an unconfirmed leg from an entry or a three-anchor extension', () => {
  const developing = { ...fib(false), kind: 'FIB-03', status: 'developing', confirmedTime: null } as const;
  assert.equal(display.fibBandCaption(developing), 'Preview \u00b7 anchor not confirmed');
  assert.match(display.describeAutoFib(developing, settings, null, cutoff), /shallow continuation retracement.*anchor not confirmed/i);
  assert.match(display.describeAutoFib(fib(false), settings, null, cutoff), /deep post-MSS retracement.*anchors confirmed/i);
  assert.equal(display.autoFibPurpose({kind:'FIB-06'}), 'Three-anchor local handoff extension');
});

test('nearby visible QML reports chart context rather than a model trigger or listed MSS return', () => {
  const candle = { close: 44509, closeTime: cutoff - 1, isClosed: true } as LiveCandle;
  const zone = {...local, kind: 'QML', scope: 'parent', sourceTf: '4h', bottom: 55170, top: 57963, status: 'active'} as const;
  const ref = display.describeZoneReference(zone, candle)!;
  assert.match(ref.summary, /^Chart context only.*4h QML 23.95% above.*no entry$/);
});
test('a later BOS does not displace the latest MSS at narrow chart width', () => {
  const events = Array.from({length:14},(_,i) => ({
    id:'event-'+i, sourceTf:'5m', kind:i === 4 ? 'MSS' : 'BOS',
    label:i === 4 ? 'MSS+' : 'BOS', scope:'parent', direction:'bullish',
    price:108,time:cutoff-(16-i)*day,rule:{ruleId:'L04-MSS'}
  } as StructureEventMark));
  for (const width of [205,320,900]) {
    const {hits,texts} = paint('5m',width,[],events);
    assert.ok(texts.includes('MSS+') || hits.some(hit=>hit.members?.some(target=>target.item.id==='event-4')));
    assert.ok(hits.some(hit => hit.id === 'event-13' && hit.priority===6));
  }
});