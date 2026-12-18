import test from 'node:test';
import assert from 'node:assert/strict';
import type { LiveCandle, StructureBoxZone, StudyTradeSignal } from '../types/liveMarking';
import { describeZoneReference, getCoreStructureOverlays, lastReferenceCandle, selectContextScenario, sweepKey, visibleContextAreas, visibleImportedMarks, zoneStudyReference } from './chartDisplayModes';
import type { CrossTfOverlayItem, StructureEventMark } from '../types/liveMarking';
import { DEFAULT_APPEARANCE } from '../components/chartAppearance';
import { renderChartMarks } from '../components/chartMarkRenderer';
import { planScenario } from './studyScenario';

test('zone reference uses the closest actual edge without a time horizon', () => {
  assert.deepEqual(zoneStudyReference({ bottom: 55170, top: 60183 }, 44279),
    { price: 55170, distance: '24.60% above' });
  assert.deepEqual(zoneStudyReference({ bottom: 3621, top: 3621 }, 3612.9),
    { price: 3621, distance: '0.22% above' });
  assert.equal(zoneStudyReference({ bottom: 3621, top: 3621 }, 3621)?.distance, 'at level');
  assert.equal(zoneStudyReference({ bottom: 90, top: 110 }, 120)?.distance, '8.33% below');
  assert.equal(zoneStudyReference({ bottom: 90, top: 110 }, 100)?.distance, 'inside zone');
  assert.equal(zoneStudyReference({ bottom: 110, top: 90 }, 100), undefined);
  assert.equal(zoneStudyReference({ bottom: 90, top: 110 }, undefined), undefined);
});

test('5m last close names the tested area, holds through quote updates and rolls at a completed boundary', () => {
  const closeAt = Date.parse('2026-12-16T18:45:00Z');
  const breaker = { bottom: 42967, top: 43027, sourceTf: '5m', kind: 'BRK',
    status: 'tested', scope: 'parent' } as StructureBoxZone;
  const candle = { ...closed(43004, 90), closeTime: closeAt - 1, firstKnownTime: closeAt };
  const next = { ...closed(43347, 355), closeTime: closeAt + 299999, firstKnownTime: closeAt + 300000 };
  const label = 'Chart context only · Last close 43,004 inside tested 5m breaker · 18:45 UTC · no entry';
  for (const other of [next, { ...next, close: 43243.5, isClosed: false },
    { ...candle, isPartial: true }, { ...candle, hasConflict: true }]) {
    const known = lastReferenceCandle([candle, other], closeAt);
    assert.equal(known, candle);
    const ref = describeZoneReference(breaker, known);
    assert.equal(ref?.summary, label);
    assert.equal(ref?.details, 'parent · 42,967–43,027');
    assert.equal(ref?.price, 43004);
  }
  assert.equal(lastReferenceCandle([{ ...candle, firstKnownTime: undefined }], closeAt - 1), undefined);
  assert.equal(lastReferenceCandle([{ ...candle, firstKnownTime: closeAt + 1 }], closeAt), undefined);
  assert.equal(lastReferenceCandle([{ ...candle, hasGap: true, gapBeforeMs: 0 }], closeAt), undefined);
  const known = lastReferenceCandle([candle, next], closeAt + 300000);
  const qml = { ...breaker, kind: 'QML' as const, bottom: 43334, top: 43591 };
  assert.equal(describeZoneReference(qml, known)?.summary, 'Chart context only · Last close 43,347 inside tested 5m QML · 18:50 UTC · no entry');
  assert.match(describeZoneReference({ ...qml, bottom: 43347, top: 43347 }, known)?.summary ?? '', /at tested 5m QML level/);
});

test('nearest matching boundary beats midpoint and invalid or hidden references never win', () => {
  const qml = { bottom: 41717, top: 45499, direction: 'bearish' } as StructureBoxZone;
  const brk = { ...qml, bottom: 45500, top: 45945 };
  const params = { showProjection: true, atLatest: true, currentPlan: null, parentDirection: 'bearish' as const,
    contextAreas: [brk, qml], lastPrice: 45000 };
  assert.equal(selectContextScenario(params), qml);
  assert.equal(selectContextScenario({ ...params, lastPrice: 45499 }), qml);
  assert.equal(selectContextScenario({ ...params, lastPrice: 45500 }), brk);
  assert.equal(selectContextScenario({ ...params, lastPrice: undefined }), undefined);
  assert.equal(selectContextScenario({ ...params, contextAreas: [{ ...qml, top: NaN }, brk] }), brk);
  assert.equal(selectContextScenario({ ...params, contextAreas: [{ ...qml, direction: 'bullish' }, brk] }), brk);
  assert.equal(selectContextScenario({ ...params, contextAreas: [brk, { ...qml, bottom: 45002, top: 48001 }] })?.bottom, 45002);
  assert.equal(zoneStudyReference({ bottom: 42924, top: 43004 }, 42922)?.distance, '<0.01% above');
  assert.equal(zoneStudyReference({ bottom: 42901, top: 42921 }, 42922)?.distance, '<0.01% below');
});

test('no-entry reference paints a label without any projected candle bodies', () => {
  const cand = { ...closed(44279, 200), openTime: 0, closeTime: 99 };
  const zone = { id: 'ref', kind: 'QML', scope: 'parent', sourceTf: '1d',
    direction: 'bearish', top: 60183, bottom: 55170 } as StructureBoxZone;
  const texts: string[] = [];
  let bodies = 0;
  const ctx = new Proxy({}, { get: (_, key) => {
    if (key === 'measureText') return (s: string) => ({ width: s.length * 6 });
    if (key === 'fillText') return (s: string) => texts.push(s);
    if (key === 'strokeRect') return () => { bodies++; };
    return () => undefined;
  } }) as CanvasRenderingContext2D;
  renderChartMarks({ ctx, width: 900, height: 460, slot: 18, candleWidth: 8,
    candles: [cand], activeContextAreas: [], contextScenario: zone,
    appearance: DEFAULT_APPEARANCE, overlays: getCoreStructureOverlays([]), timeframe: '1d',
    structure: null, imports: [], signals: [], importedPlans: [], selectedId: null,
    priceToY: p => (65000 - p) / 80, timeToX: () => 40, formatPrice: String,
    drawCandles: () => {}, fontOffset: 0 });
  assert.ok(texts.includes('1d QML 24.60% above last close'));
  assert.equal(bodies, 0);
});

const study = (side: number) => ({
  direction: side === 1 ? 'long' : 'short', lifecycleState: 'active', planStatus: 'watch',
  entryPrice: 100, stopLoss: 100 - side * 5, tp1: 100 + side * 10,
} as StudyTradeSignal);
const closed = (close: number, span: number) =>
  ({ open: close, close, high: close + span / 2, low: close - span / 2, isClosed: true } as LiveCandle);

for (const side of [1, -1]) {
  const name = side > 0 ? 'long' : 'short';
  test(name + ' study draws only from the last completed close and never through invalidation', () => {
    const plan = study(side);
    const start = closed(100 + side * 2, 1);
    const { bars } = planScenario(plan, [start, { ...closed(150, 100), isClosed: false },
      { ...closed(20, 200), isPartial: true }]);
    assert.equal(bars.length, 10);
    assert.equal(bars[0].open, start.close);
    assert.equal(bars.at(-1)?.close, plan.tp1);
    assert.ok(bars.every(b => side > 0 ? b.low > plan.stopLoss : b.high < plan.stopLoss));
    assert.deepEqual(planScenario(plan, [closed(plan.stopLoss, 1)]).bars, []);
    assert.deepEqual(planScenario({ ...plan, lifecycleState: 'stopped' }, [start]).bars, []);
    assert.deepEqual(planScenario({ ...plan, lifecycleState: 'ambiguous' }, [start]).bars, []);
    const unsafe = planScenario(plan, [closed(100 - side * 4, 6)]);
    assert.equal(unsafe.bars.length, 0);
    assert.match(unsafe.reason ?? '', /cross the stop/);
    const both = planScenario(plan, [closed(100, 75)]);
    assert.equal(both.bars.length, 0);
    assert.match(both.reason ?? '', /order unknown/);
  });
}

test('stop review and pending P3 block both trade and fallback scenarios without changing prices', () => {
  const base = study(-1);
  const review = { ...base, entryPrice: 3614.5, stopLoss: 3614.6, tp1: 3603.1,
    stopEvidence: { reviewReason: 'Earlier QML tested' } } as StudyTradeSignal;
  const pending = { ...base, entryPrice: 3604.1, stopLoss: 3628.5, tp1: NaN, tp1Label: 'TP1 pending · P3 confirmation required' };
  const ctx = { currentPlan: null, atLatest: true, showProjection: true, lastPrice: 3612.9, contextAreas: [
    { direction: 'bearish', top: 3628.5, bottom: 3612.3 } as StructureBoxZone] };
  assert.ok(selectContextScenario(ctx));
  for (const plan of [review, pending]) {
    const scenario = planScenario(Object.freeze(plan), [closed(3612.9, 1)]);
    assert.equal(scenario.reason, plan === review ? 'Stop unverified' : pending.tp1Label);
    assert.deepEqual(scenario.bars, []);
    assert.equal(selectContextScenario({ ...ctx, currentPlan: plan }), undefined);
  }
});

test('sweep grouping preserves references and visibility respects local and imported sources', () => {
  const sweep = { id: 'a', time: 4, sourceTf: '1h', scope: 'parent', kind: 'SWEEP',
    label: 'Sweep < P2', direction: 'bearish', price: 3716, referenceTime: 1 } as StructureEventMark;
  assert.equal(sweepKey(sweep), sweepKey({ ...sweep, id: 'b', time: 5 }));
  assert.notEqual(sweepKey(sweep), sweepKey({ ...sweep, scope: 'local' }));
  assert.notEqual(sweepKey(sweep), sweepKey({ ...sweep, referenceTime: 2 }));
  const core = getCoreStructureOverlays(['1h']);
  const zone = { scope: 'local', kind: 'QML', sourceTf: '1h' } as StructureBoxZone;
  assert.equal(visibleContextAreas([zone], core, DEFAULT_APPEARANCE).length, 0);
  assert.equal(visibleContextAreas([zone], { ...core, showLocalAE: true }, DEFAULT_APPEARANCE).length, 1);
  const items = [{ sourceTf: '1h', chartLayer: 'qml' }, { sourceTf: '4h', chartLayer: 'qml' },
    { sourceTf: '1h', chartLayer: 'local' }] as CrossTfOverlayItem[];
  const enabled = { ...core, showCrossTfOverlays: true };
  assert.deepEqual(visibleImportedMarks(items, enabled, DEFAULT_APPEARANCE), [items[0]]);
  assert.deepEqual(visibleImportedMarks(items, { ...enabled, showQmlBoxes: false }, DEFAULT_APPEARANCE), []);
});

test('mobile and desktop keep M1 and M2 levels inspectable without misleading captions or paths', () => {
  for (const width of [214, 320, 900]) {
    for (const pending of [false, true]) {
      const plan = { ...study(-1), id: 'watch', timeframe: pending ? '30m' : '5m',
        time: 0, model: pending ? 'M2' : 'M1', entryPrice: pending ? 3604.1 : 3614.5,
        stopLoss: pending ? 3628.5 : 3614.6, tp1: pending ? NaN : 3603.1,
        tp1Label: pending ? 'TP1 pending · P3 confirmation required' : 'TP1',
        stopEvidence: pending ? undefined : { reviewReason: 'Earlier QML tested' } } as StudyTradeSignal;
      const texts: string[] = [];
      const ctx = new Proxy({}, { get: (_, key) => {
        if (key === 'measureText') return (s: string) => ({ width: s.length * 6 });
        if (key === 'fillText') return (s: string) => texts.push(s);
        return () => undefined;
      } }) as CanvasRenderingContext2D;
      const hits = renderChartMarks({ ctx, width, height: 460, slot: 18, candleWidth: 8,
        candles: [{ ...closed(3612.9, 2), openTime: 0, closeTime: 299999 }],
        currentPlan: plan, projection: plan, appearance: DEFAULT_APPEARANCE,
        overlays: { ...getCoreStructureOverlays([]), showSignals: true }, timeframe: plan.timeframe,
        structure: null, imports: [], signals: [plan], importedPlans: [], selectedId: null,
        priceToY: p => (3640 - p) * 8, timeToX: () => 9, formatPrice: String, drawCandles: () => {}, fontOffset: 0 });
      assert.match(texts.join(' '), pending ? /M2 SHORT.*TP1 pending P3/ : /M1 SHORT.*Stop unverified/);
      assert.doesNotMatch(texts.join(' '), /114\.00R|no entry|Hypothetical study/);
      for (const level of ['sl', 'entry']) {
        assert.ok(hits.some(hit => hit.id === 'watch-' + level && hit.priority === 6 && hit.target?.item === plan));
      }
    }
  }
});
