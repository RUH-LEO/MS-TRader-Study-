import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WhyMarkInspectorPanel } from '../components/LiveMarkingPanels';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { DEFAULT_APPEARANCE } from '../components/chartAppearance';
import { renderChartMarks } from '../components/chartMarkRenderer';
import { initialPanelSelections } from './chartPanelSelections';
import type { LiveOverlayVisibility } from '../types/liveMarking';
import type { LiveCandle, LiveStudySettings, StructureBoxZone, StructurePointMark } from '../types/liveMarking';
import {
  computeStructureBoxBounds,
  DEFAULT_LIVE_STUDY_SETTINGS,
  evaluateMotherCandleStep,
  evaluateTimeframeStructure,
  getEffectiveHigh,
  getEffectiveLow,
  isLowerWickFiltered,
  isUpperWickFiltered,
} from './structureEngine';

const STEP_15M = 15 * 60 * 1000;
const BASE_T = Date.UTC(2026, 10, 2, 8, 0, 0); // 1793606400000

function cndl(
  idx: number,
  open: number,
  high: number,
  low: number,
  close: number,
  isClosed: boolean = true,
): LiveCandle {
  const openTime = BASE_T + idx * STEP_15M;
  return {
    openTime,
    closeTime: openTime + STEP_15M - 1,
    open,
    high,
    low,
    close,
    volume: 1000 + idx * 10,
    trades: 10,
    isClosed,
  };
}

function mirrorCandle(c: LiveCandle): LiveCandle {
  return {
    ...c,
    open: Number((220 - c.open).toFixed(8)),
    high: Number((220 - c.low).toFixed(8)),
    low: Number((220 - c.high).toFixed(8)),
    close: Number((220 - c.close).toFixed(8)),
  };
}

const PINNED_FIXTURE_A_SETTINGS: LiveStudySettings = {
  ...DEFAULT_LIVE_STUDY_SETTINGS,
  wickFilterEnabled: false,
  bInvalidates: false,
  boxInvalidation: true,
  equalBoundaryCounts: false,
  rtRuleMode: 'codebook-l03',
  motherCancelBoundary: 'open',
};

const FIXTURES_DIR = resolve(process.cwd(), 'fixtures');
const fixtureA: LiveCandle[] = JSON.parse(
  readFileSync(resolve(FIXTURES_DIR, 'step2_fixtureA.json'), 'utf8'),
);
const fixtureATail: LiveCandle[] = JSON.parse(
  readFileSync(resolve(FIXTURES_DIR, 'step2_fixtureA_tail.json'), 'utf8'),
);

const STEP2_POINT_KEYS = new Set(['1', '2', '3', '3?']);

test('T2-01 RT-1: wick-only fails, close passes, mirror (220 - price)', () => {
  const wickOnly: LiveCandle[] = [
    cndl(0, 95, 110, 94, 108),
    cndl(1, 108, 109, 103, 104), // bear 1
    cndl(2, 104, 105, 101, 103), // bear 2: wick 101 < 103, close === 103 (NOT strictly <)
  ];
  const resWick = evaluateTimeframeStructure(wickOnly, '15m', PINNED_FIXTURE_A_SETTINGS);
  assert.equal(
    resWick.points.filter((p) => p.scope === 'parent' && p.pointKey === '1').length,
    0,
  );

  const closePasses: LiveCandle[] = [
    wickOnly[0],
    wickOnly[1],
    cndl(2, 104, 105, 101, 102.5), // bear 2 close 102.5 < 103
  ];
  const resPass = evaluateTimeframeStructure(closePasses, '15m', PINNED_FIXTURE_A_SETTINGS);
  const p1 = resPass.points.find((p) => p.scope === 'parent' && p.pointKey === '1');
  assert.ok(p1);
  assert.equal(p1.direction, 'bullish');
  assert.equal(p1.price, 110);
  assert.equal(p1.rule.ruleId, 'L03-R03');
  assert.equal(p1.confirmTime, closePasses[2].closeTime + 1);

  // Mirror
  const mirrorWick = evaluateTimeframeStructure(
    wickOnly.map(mirrorCandle),
    '15m',
    PINNED_FIXTURE_A_SETTINGS,
  );
  assert.equal(
    mirrorWick.points.filter((p) => p.scope === 'parent' && p.pointKey === '1').length,
    0,
  );

  const mirrorPass = evaluateTimeframeStructure(
    closePasses.map(mirrorCandle),
    '15m',
    PINNED_FIXTURE_A_SETTINGS,
  );
  const mp1 = mirrorPass.points.find((p) => p.scope === 'parent' && p.pointKey === '1');
  assert.ok(mp1);
  assert.equal(mp1.direction, 'bearish');
  assert.equal(mp1.price, 110);
  assert.equal(mp1.rule.ruleId, 'L03-R03');
});

test('T2-02 RT-3: engulfing wick-only fails, close passes, mirror (220 - price)', () => {
  const wickOnly: LiveCandle[] = [
    cndl(0, 100, 112, 104, 110),
    cndl(1, 110, 111, 102, 104), // wick 102 < 104, close === 104 (not below)
  ];
  const resWick = evaluateTimeframeStructure(wickOnly, '15m', PINNED_FIXTURE_A_SETTINGS);
  assert.equal(
    resWick.points.filter((p) => p.scope === 'parent' && p.pointKey === '1').length,
    0,
  );

  const closePasses: LiveCandle[] = [
    wickOnly[0],
    cndl(1, 110, 111, 102, 103.5), // close 103.5 < 104
  ];
  const resPass = evaluateTimeframeStructure(closePasses, '15m', PINNED_FIXTURE_A_SETTINGS);
  const p1 = resPass.points.find((p) => p.scope === 'parent' && p.pointKey === '1');
  assert.ok(p1);
  assert.equal(p1.direction, 'bullish');
  assert.equal(p1.price, 112);
  assert.equal(p1.rule.ruleId, 'L03-R06');

  const mirrorWick = evaluateTimeframeStructure(
    wickOnly.map(mirrorCandle),
    '15m',
    PINNED_FIXTURE_A_SETTINGS,
  );
  assert.equal(
    mirrorWick.points.filter((p) => p.scope === 'parent' && p.pointKey === '1').length,
    0,
  );

  const mirrorPass = evaluateTimeframeStructure(
    closePasses.map(mirrorCandle),
    '15m',
    PINNED_FIXTURE_A_SETTINGS,
  );
  const mp1 = mirrorPass.points.find((p) => p.scope === 'parent' && p.pointKey === '1');
  assert.ok(mp1);
  assert.equal(mp1.direction, 'bearish');
  assert.equal(mp1.price, 108); // 220 - 112
  assert.equal(mp1.rule.ruleId, 'L03-R06');
});

test('T2-03 Mother candle L03-R05: Om=110, T=111, F=106 across cases a..f and mirror', () => {
  const impulse = cndl(0, 100, 110.5, 99.5, 110);
  const mother = cndl(1, 110, 111, 106, 107); // red mother: Om=110, T=111, F=106

  const candA = cndl(2, 108, 109.5, 106.5, 108); // inside -> pending
  const candB = cndl(2, 108, 109, 105.5, 106.5); // wick < F -> pending
  const candC = cndl(2, 107, 108, 105, 106); // close = F -> pending
  const candD = cndl(2, 107, 108, 105, 105.5); // close < F -> confirm
  const candE = cndl(2, 108, 110, 107, 110); // high=Om, close=Om -> pending
  const candF = cndl(2, 109, 112.5, 108.5, 111.5); // close > T -> mother invalid
  const laterLow = cndl(3, 107, 108, 104, 105);

  assert.equal(evaluateMotherCandleStep(mother, candA, 'bullish', 'active', PINNED_FIXTURE_A_SETTINGS).status, 'active');
  assert.equal(evaluateMotherCandleStep(mother, candB, 'bullish', 'active', PINNED_FIXTURE_A_SETTINGS).status, 'active');
  assert.equal(evaluateMotherCandleStep(mother, candC, 'bullish', 'active', PINNED_FIXTURE_A_SETTINGS).status, 'active');
  assert.equal(evaluateMotherCandleStep(mother, candD, 'bullish', 'active', PINNED_FIXTURE_A_SETTINGS).status, 'qualified');
  assert.equal(evaluateMotherCandleStep(mother, candE, 'bullish', 'active', PINNED_FIXTURE_A_SETTINGS).status, 'active');
  assert.equal(evaluateMotherCandleStep(mother, candF, 'bullish', 'active', PINNED_FIXTURE_A_SETTINGS).status, 'cancelled');

  // Full engine verification for d (confirm high = 111) and f (cancelled, later close < F does not confirm via invalidated mother)
  const fullD = evaluateTimeframeStructure([impulse, mother, candA, cndl(3, 108, 109, 105.5, 106.5), cndl(4, 107, 108, 105, 106), cndl(5, 107, 108, 105, 105.5)], '15m', PINNED_FIXTURE_A_SETTINGS);
  const p1D = fullD.points.find((p) => p.scope === 'parent' && p.pointKey === '1');
  assert.ok(p1D);
  assert.equal(p1D.price, 111); // highest wick before (mother tip)
  assert.equal(p1D.rule.ruleId, 'L03-R05');

  // Engine f: mother becomes invalid on candF, next candle dropping below F without being a 2-candle/engulf RT must not re-confirm that mother
  const fullF = evaluateTimeframeStructure(
    [impulse, mother, candF, cndl(3, 109, 110, 105, 105.5)],
    '15m',
    PINNED_FIXTURE_A_SETTINGS,
  );
  // Bar 2 (candF) is bullish, Bar 3 is bearish (close 105.5 < Bar 2 low 108.5 -> that would be RT-3 on Bar 2, NOT Bar 1!). Check mother candle box specifically:
  const fMc = fullF.motherCandles.find((m) => m.openTime === mother.openTime);
  assert.ok(fMc);
  assert.equal(fMc.status, 'cancelled');
  assert.equal(
    evaluateMotherCandleStep(mother, laterLow, 'bullish', 'cancelled', PINNED_FIXTURE_A_SETTINGS).status,
    'cancelled',
  );

  // Mirror checks via 220 - price
  const mMother = mirrorCandle(mother);
  assert.equal(evaluateMotherCandleStep(mMother, mirrorCandle(candA), 'bearish', 'active', PINNED_FIXTURE_A_SETTINGS).status, 'active');
  assert.equal(evaluateMotherCandleStep(mMother, mirrorCandle(candB), 'bearish', 'active', PINNED_FIXTURE_A_SETTINGS).status, 'active');
  assert.equal(evaluateMotherCandleStep(mMother, mirrorCandle(candC), 'bearish', 'active', PINNED_FIXTURE_A_SETTINGS).status, 'active');
  assert.equal(evaluateMotherCandleStep(mMother, mirrorCandle(candD), 'bearish', 'active', PINNED_FIXTURE_A_SETTINGS).status, 'qualified');
  assert.equal(evaluateMotherCandleStep(mMother, mirrorCandle(candE), 'bearish', 'active', PINNED_FIXTURE_A_SETTINGS).status, 'active');
  const mF = evaluateMotherCandleStep(mMother, mirrorCandle(candF), 'bearish', 'active', PINNED_FIXTURE_A_SETTINGS);
  assert.equal(mF.status, 'cancelled');
  assert.equal(evaluateMotherCandleStep(mMother, mirrorCandle(laterLow), 'bearish', mF.status, PINNED_FIXTURE_A_SETTINGS).status, 'cancelled');
});

test('closed and contiguous L03 evidence is required before a parent retracement is confirmed', () => {
  const impulse = cndl(0, 100, 110.5, 99.5, 110);
  const first = cndl(1, 110, 111, 106, 107);
  const inside = cndl(2, 108, 109.5, 106.5, 108);
  const eligible = cndl(2, 107, 108, 105, 105.5);
  const afterMissingSlot = cndl(3, 107, 108, 105, 105.5);
  const inRangeDoji = cndl(2, 108, 109.5, 106.5, 108);
  const afterBrokenMother = cndl(4, 107, 108, 105, 105.5);
  for (const project of [(bar: LiveCandle) => bar, mirrorCandle]) {
    const inspect = (bars: LiveCandle[]) => evaluateTimeframeStructure(bars.map(project), '15m', PINNED_FIXTURE_A_SETTINGS);
    const p1 = (bars: LiveCandle[]) => inspect(bars).points.find(point => point.scope === 'parent' && point.pointKey === '1');
    assert.equal(p1([impulse, first, inside]), undefined);
    assert.equal(p1([impulse, first, eligible])?.rule.ruleId, 'L03-R03');
    assert.equal(p1([impulse, first, afterMissingSlot]), undefined);
    assert.equal(p1([impulse, first, inRangeDoji, afterBrokenMother]), undefined);
    assert.equal(p1([impulse, first, inside, afterMissingSlot])?.rule.ruleId, 'L03-R05');
    assert.equal(inspect([impulse, first, inside, afterMissingSlot]).motherCandles.find(box => box.status === 'qualified')?.resolvedAt, afterMissingSlot.closeTime + 1);
  }
});

test('T2-04 Mother candle unresolved L03 precedence cases a..f and mirror', () => {
  const impulse = cndl(0, 100, 110.5, 99.5, 110);
  const mother = cndl(1, 110, 111, 106, 107);

  const uA = cndl(2, 108, 110.5, 107, 109.5); // (a) high > Om, close <= Om
  const uB = cndl(2, 108, 111, 107.5, 110.5); // (b) Om < close <= T
  const uC = cndl(2, 109, 111, 108, 111); // (b) close = T counts as unresolved
  const afterDrop = cndl(3, 107, 108, 104, 105.5); // close < F
  const uE = cndl(2, 109, 111.5, 104, 105.5); // high > Om & close <= Om & close < F -> unresolved(a) by precedence!

  const resA = evaluateMotherCandleStep(mother, uA, 'bullish', 'active', PINNED_FIXTURE_A_SETTINGS);
  assert.equal(resA.status, 'unresolved');
  assert.equal(resA.note, 'L03 case unresolved');

  const resB = evaluateMotherCandleStep(mother, uB, 'bullish', 'active', PINNED_FIXTURE_A_SETTINGS);
  assert.equal(resB.status, 'unresolved');

  const resC = evaluateMotherCandleStep(mother, uC, 'bullish', 'active', PINNED_FIXTURE_A_SETTINGS);
  assert.equal(resC.status, 'unresolved');

  // d: after flagged mother, close 105.5 < F is withheld!
  const resAfter = evaluateMotherCandleStep(mother, afterDrop, 'bullish', resA.status, PINNED_FIXTURE_A_SETTINGS);
  assert.equal(resAfter.status, 'unresolved');

  const fullAfter = evaluateTimeframeStructure([impulse, mother, uA, cndl(3, 108, 109, 104, 105.5)], '15m', PINNED_FIXTURE_A_SETTINGS);
  const flaggedMcs = fullAfter.motherCandles.filter((m) => m.openTime === mother.openTime);
  assert.ok(flaggedMcs.some((m) => m.status === 'unresolved'));
  assert.equal(flaggedMcs.some((m) => m.status === 'qualified' || m.status === 'cancelled'), false);

  // e: precedence over close < F
  const resE = evaluateMotherCandleStep(mother, uE, 'bullish', 'active', PINNED_FIXTURE_A_SETTINGS);
  assert.equal(resE.status, 'unresolved');

  // f: with bInvalidates ON, b becomes invalid while a stays unresolved
  const withBInvalid: LiveStudySettings = { ...PINNED_FIXTURE_A_SETTINGS, bInvalidates: true };
  assert.equal(evaluateMotherCandleStep(mother, uB, 'bullish', 'active', withBInvalid).status, 'cancelled');
  assert.equal(evaluateMotherCandleStep(mother, uA, 'bullish', 'active', withBInvalid).status, 'unresolved');

  // Mirror (220 - price) for all a..f
  const mMother = mirrorCandle(mother);
  const mResA = evaluateMotherCandleStep(mMother, mirrorCandle(uA), 'bearish', 'active', PINNED_FIXTURE_A_SETTINGS);
  assert.equal(mResA.status, 'unresolved');
  assert.equal(evaluateMotherCandleStep(mMother, mirrorCandle(uB), 'bearish', 'active', PINNED_FIXTURE_A_SETTINGS).status, 'unresolved');
  assert.equal(evaluateMotherCandleStep(mMother, mirrorCandle(uC), 'bearish', 'active', PINNED_FIXTURE_A_SETTINGS).status, 'unresolved');
  assert.equal(evaluateMotherCandleStep(mMother, mirrorCandle(afterDrop), 'bearish', mResA.status, PINNED_FIXTURE_A_SETTINGS).status, 'unresolved');
  assert.equal(evaluateMotherCandleStep(mMother, mirrorCandle(uE), 'bearish', 'active', PINNED_FIXTURE_A_SETTINGS).status, 'unresolved');
  assert.equal(evaluateMotherCandleStep(mMother, mirrorCandle(uB), 'bearish', 'active', withBInvalid).status, 'cancelled');
  assert.equal(evaluateMotherCandleStep(mMother, mirrorCandle(uA), 'bearish', 'active', withBInvalid).status, 'unresolved');
});

test('T2-05..T2-08, T2-09a, T2-11 Fixture A replay c0..c19 exact marks, boxes, immutability, counts', () => {
  assert.equal(fixtureA.length, 20);
  assert.equal(fixtureA[0].openTime, 1793606400000);

  const confirmedPointsHistory = new Map<string, StructurePointMark>();
  const revealedBoxesHistory = new Map<string, StructureBoxZone>();

  for (let k = 0; k < fixtureA.length; k += 1) {
    const slice = fixtureA.slice(0, k + 1);
    const res = evaluateTimeframeStructure(slice, '15m', PINNED_FIXTURE_A_SETTINGS);
    const parentPts = res.points.filter((p) => p.scope === 'parent' && STEP2_POINT_KEYS.has(p.pointKey));
    const parentBoxes = res.boxes.filter((b) => b.scope === 'parent');

    // T2-09a Immutability across replay steps:
    for (const pt of parentPts) {
      if (pt.status !== 'confirmed') continue;
      const prev = confirmedPointsHistory.get(pt.id);
      if (prev) {
        assert.equal(pt.price, prev.price, `P${pt.label} price mutated at k=${k}`);
        assert.equal(pt.extremeTime, prev.extremeTime);
        assert.equal(pt.confirmTime, prev.confirmTime);
        assert.deepEqual(pt.evidence, prev.evidence);
      } else {
        confirmedPointsHistory.set(pt.id, structuredClone(pt));
      }
    }
    for (const bx of parentBoxes) {
      const prev = revealedBoxesHistory.get(bx.id);
      if (prev) {
        assert.equal(bx.top, prev.top);
        assert.equal(bx.bottom, prev.bottom);
        assert.equal(bx.sourceCandleTime, prev.sourceCandleTime);
        assert.equal(bx.revealTime, prev.revealTime);
        assert.deepEqual(bx.evidence, prev.evidence);
      } else {
        revealedBoxesHistory.set(bx.id, structuredClone(bx));
      }
    }

    if (k < 7) {
      assert.equal(parentPts.filter((p) => p.pointKey === '1').length, 0, `no P1 before c7 at k=${k}`);
    }
    if (k === 7) {
      const p1 = parentPts.find((p) => p.pointKey === '1');
      assert.ok(p1);
      assert.equal(p1.price, 110);
      assert.equal(p1.extremeTime, 1793610900000); // c5 09:15 UTC
      assert.equal(p1.confirmTime, 1793613600000); // c7 10:00 UTC close
      assert.equal(p1.rule.ruleId, 'L03-R03');
    }
    if (k < 13) {
      assert.equal(parentBoxes.length, 0, `no QML/BRK revealed before c13 at k=${k}`);
    }
    if (k === 13) {
      const p2 = parentPts.find((p) => p.pointKey === '2');
      const p3Dev = parentPts.find((p) => p.pointKey === '3?');
      const qml = parentBoxes.find((b) => b.kind === 'QML');
      const brk = parentBoxes.find((b) => b.kind === 'BRK');
      assert.ok(p2 && p3Dev && qml && brk);
      assert.equal(p2.price, 100);
      assert.equal(p2.extremeTime, 1793615400000); // c10 10:30 UTC
      assert.equal(p2.confirmTime, 1793619000000); // c13 11:30 UTC close
      assert.equal(qml.bottom, 108);
      assert.equal(qml.top, 110);
      assert.equal(qml.sourceCandleTime, fixtureA[5].openTime);
      assert.equal(qml.revealTime, 1793619000000);
      assert.equal(brk.bottom, 100);
      assert.equal(brk.top, 101.5);
      assert.equal(brk.sourceCandleTime, fixtureA[10].openTime);
      assert.equal(brk.revealTime, 1793619000000);
      assert.equal(p3Dev.price, 112);
    }
    if (k === 14) {
      assert.equal(parentPts.find((p) => p.pointKey === '3?')?.price, 118);
    }
    if (k === 15 || k === 16) {
      assert.equal(parentPts.find((p) => p.pointKey === '3?')?.price, 125);
    }
    if (k === 17) {
      const p3 = parentPts.find((p) => p.pointKey === '3');
      assert.ok(p3);
      assert.equal(p3.price, 125);
      assert.equal(p3.extremeTime, 1793619900000); // c15 11:45 UTC
      assert.equal(p3.confirmTime, 1793622600000); // c17 12:30 UTC close
      assert.equal(p3.rule.ruleId, 'L03-R06'); // RT-3
    }
    if (k === 19) {
      assert.equal(parentPts.filter((p) => p.pointKey === '1').length, 1);
      assert.equal(parentPts.filter((p) => p.pointKey === '2').length, 1);
      assert.equal(parentPts.filter((p) => p.pointKey === '3' && p.status === 'confirmed').length, 1);
      assert.equal(parentPts.filter((p) => p.pointKey === '3?').length, 0);
      assert.equal(parentBoxes.filter((b) => b.kind === 'QML' && b.status === 'active').length, 1);
      assert.equal(parentBoxes.filter((b) => b.kind === 'BRK' && b.status === 'active').length, 1);
    }
  }
});

test('T2-09b Lifecycle tail (c20..c24): tested -> historical & right edge stops cleanly', () => {
  assert.equal(fixtureATail.length, 25);

  const stepAt = (k: number) => evaluateTimeframeStructure(fixtureATail.slice(0, k + 1), '15m', PINNED_FIXTURE_A_SETTINGS);

  const r20 = stepAt(20);
  assert.equal(r20.boxes.find((b) => b.scope === 'parent' && b.kind === 'QML')?.status, 'tested');
  assert.equal(r20.boxes.find((b) => b.scope === 'parent' && b.kind === 'BRK')?.status, 'active');

  const r21 = stepAt(21);
  assert.equal(r21.boxes.find((b) => b.scope === 'parent' && b.kind === 'QML')?.status, 'tested'); // wick 107.5 < 108, close 109 >= 108
  assert.equal(r21.boxes.find((b) => b.scope === 'parent' && b.kind === 'BRK')?.status, 'active');

  const r22 = stepAt(22);
  const qml22 = r22.boxes.find((b) => b.scope === 'parent' && b.kind === 'QML');
  assert.ok(qml22);
  assert.equal(qml22.status, 'historical'); // close 107.5 < 108
  assert.equal(qml22.endTime, fixtureATail[22].openTime);
  assert.equal(r22.boxes.find((b) => b.scope === 'parent' && b.kind === 'BRK')?.status, 'active');

  const r23 = stepAt(23);
  assert.equal(r23.boxes.find((b) => b.scope === 'parent' && b.kind === 'QML')?.status, 'historical');
  assert.equal(r23.boxes.find((b) => b.scope === 'parent' && b.kind === 'QML')?.endTime, fixtureATail[22].openTime);
  assert.equal(r23.boxes.find((b) => b.scope === 'parent' && b.kind === 'BRK')?.status, 'tested');

  const r24 = stepAt(24);
  const qml24 = r24.boxes.find((b) => b.scope === 'parent' && b.kind === 'QML');
  const brk24 = r24.boxes.find((b) => b.scope === 'parent' && b.kind === 'BRK');
  assert.ok(qml24 && brk24);
  assert.equal(qml24.status, 'historical');
  assert.equal(qml24.endTime, fixtureATail[22].openTime);
  assert.equal(brk24.status, 'historical');
  assert.equal(brk24.endTime, fixtureATail[24].openTime);

  // P1, P2, P3 never change or revert across tail
  assert.equal(r24.points.find((p) => p.scope === 'parent' && p.pointKey === '1')?.price, 110);
  assert.equal(r24.points.find((p) => p.scope === 'parent' && p.pointKey === '2')?.price, 100);
  assert.equal(r24.points.find((p) => p.scope === 'parent' && p.pointKey === '3')?.price, 125);
});

test('T2-10 Mutations M1, M1b, M2, M3 on Fixture A', () => {
  // M1: c13 -> O105.5 H112 L105 C109.5
  const m1 = fixtureA.map((b, i) => (i === 13 ? cndl(13, 105.5, 112, 105, 109.5) : b));
  assert.equal(evaluateTimeframeStructure(m1.slice(0, 14), '15m', PINNED_FIXTURE_A_SETTINGS).boxes.length, 0);
  const m1Full = evaluateTimeframeStructure(m1, '15m', PINNED_FIXTURE_A_SETTINGS);
  assert.equal(m1Full.points.find((p) => p.scope === 'parent' && p.pointKey === '2')?.confirmTime, fixtureA[14].closeTime + 1);
  assert.equal(m1Full.points.find((p) => p.scope === 'parent' && p.pointKey === '2')?.price, 100);
  assert.equal(m1Full.points.find((p) => p.scope === 'parent' && p.pointKey === '3')?.price, 125);

  // M1b: c13 -> O105.5 H112 L105 C110 (equal to P1)
  const m1b = fixtureA.map((b, i) => (i === 13 ? cndl(13, 105.5, 112, 105, 110) : b));
  assert.equal(evaluateTimeframeStructure(m1b.slice(0, 14), '15m', PINNED_FIXTURE_A_SETTINGS).boxes.length, 0);
  const m1bFull = evaluateTimeframeStructure(m1b, '15m', PINNED_FIXTURE_A_SETTINGS);
  assert.equal(m1bFull.points.find((p) => p.scope === 'parent' && p.pointKey === '2')?.confirmTime, fixtureA[14].closeTime + 1);
  assert.equal(m1bFull.points.find((p) => p.scope === 'parent' && p.pointKey === '2')?.price, 100);
  assert.equal(m1bFull.points.find((p) => p.scope === 'parent' && p.pointKey === '3')?.price, 125);

  // M2: c17..19 rising -> P3 stays developing at 131, nothing confirmed
  const m2 = fixtureA.map((b, i) =>
    i === 17
      ? cndl(17, 124, 128, 123.5, 127)
      : i === 18
        ? cndl(18, 127, 130, 126.5, 129)
        : i === 19
          ? cndl(19, 129, 131, 128.5, 130)
          : b,
  );
  const m2Res = evaluateTimeframeStructure(m2, '15m', PINNED_FIXTURE_A_SETTINGS);
  assert.equal(m2Res.points.some((p) => p.scope === 'parent' && p.pointKey === '3'), false);
  assert.equal(m2Res.points.find((p) => p.scope === 'parent' && p.pointKey === '3?')?.price, 131);

  // M3: Mirror 220 - price
  const m3 = fixtureA.map(mirrorCandle);
  const m3Res = evaluateTimeframeStructure(m3, '15m', PINNED_FIXTURE_A_SETTINGS);
  const mp1 = m3Res.points.find((p) => p.scope === 'parent' && p.pointKey === '1');
  const mp2 = m3Res.points.find((p) => p.scope === 'parent' && p.pointKey === '2');
  const mp3 = m3Res.points.find((p) => p.scope === 'parent' && p.pointKey === '3');
  const mqml = m3Res.boxes.find((b) => b.scope === 'parent' && b.kind === 'QML');
  const mbrk = m3Res.boxes.find((b) => b.scope === 'parent' && b.kind === 'BRK');
  assert.ok(mp1 && mp2 && mp3 && mqml && mbrk);
  assert.equal(mp1.direction, 'bearish');
  assert.equal(mp1.price, 110);
  assert.equal(mp1.extremeTime, fixtureA[5].openTime);
  assert.equal(mp1.confirmTime, fixtureA[7].closeTime + 1);
  assert.equal(mp2.price, 120);
  assert.equal(mp2.extremeTime, fixtureA[10].openTime);
  assert.equal(mp2.confirmTime, fixtureA[13].closeTime + 1);
  assert.equal(mp3.price, 95);
  assert.equal(mp3.extremeTime, fixtureA[15].openTime);
  assert.equal(mp3.confirmTime, fixtureA[17].closeTime + 1);
  assert.deepEqual({ bottom: mqml.bottom, top: mqml.top }, { bottom: 110, top: 112 });
  assert.deepEqual({ bottom: mbrk.bottom, top: mbrk.top }, { bottom: 118.5, top: 120 });
});

test('T2-12 Forming candle confirms nothing and emits no new boxes/points', () => {
  const truncatedClosed = fixtureA.slice(0, 7); // P1 not yet confirmed
  const withForming = [...truncatedClosed, { ...fixtureA[7], isClosed: false }];
  const resClosedOnly = evaluateTimeframeStructure(truncatedClosed, '15m', PINNED_FIXTURE_A_SETTINGS);
  const resForming = evaluateTimeframeStructure(withForming, '15m', PINNED_FIXTURE_A_SETTINGS);
  assert.deepEqual(resForming.points, resClosedOnly.points);
  assert.deepEqual(resForming.boxes, resClosedOnly.boxes);

  // Also append forming breakout candle breaking P1=110 at k=12
  const beforeBos = fixtureA.slice(0, 13);
  const formingBos = [...beforeBos, { ...fixtureA[13], isClosed: false }];
  assert.equal(evaluateTimeframeStructure(formingBos, '15m', PINNED_FIXTURE_A_SETTINGS).boxes.length, 0);
});

test('T2-16 Wick filter ON on Fixture A + boundary checks (exact 2x and body=0)', () => {
  const wfSettings: LiveStudySettings = {
    ...PINNED_FIXTURE_A_SETTINGS,
    wickFilterEnabled: true,
    wickMaxMultipleOfBody: 2,
  };
  const res = evaluateTimeframeStructure(fixtureA, '15m', wfSettings);
  const p1 = res.points.find((p) => p.scope === 'parent' && p.pointKey === '1');
  const p2 = res.points.find((p) => p.scope === 'parent' && p.pointKey === '2');
  const p3 = res.points.find((p) => p.scope === 'parent' && p.pointKey === '3');
  const qml = res.boxes.find((b) => b.scope === 'parent' && b.kind === 'QML');
  const brk = res.boxes.find((b) => b.scope === 'parent' && b.kind === 'BRK');
  assert.ok(p1 && p2 && p3 && qml && brk);
  assert.equal(p1.price, 109);
  assert.equal(p1.extremeTime, 1793611800000); // c6 09:30 UTC
  assert.equal(p1.confirmTime, fixtureA[7].closeTime + 1);
  assert.equal(qml.bottom, 106);
  assert.equal(qml.top, 109);
  assert.equal(p2.price, 100);
  assert.equal(p2.confirmTime, fixtureA[13].closeTime + 1);
  assert.equal(brk.bottom, 100);
  assert.equal(brk.top, 101.5);
  assert.equal(p3.price, 125);
  assert.equal(p3.confirmTime, fixtureA[17].closeTime + 1);

  // Boundary: wick === 2 * body NOT filtered
  const exact2x = cndl(0, 100, 106, 98, 102); // body=2, upperWick=4 (2x), lowerWick=2 (1x)
  assert.equal(isUpperWickFiltered(exact2x, wfSettings), false);
  assert.equal(getEffectiveHigh(exact2x, wfSettings), 106);

  // Boundary: wick > 2 * body IS filtered
  const over2x = cndl(0, 100, 106.01, 95.99, 102); // body=2, upperWick=4.01, lowerWick=4.01
  assert.equal(isUpperWickFiltered(over2x, wfSettings), true);
  assert.equal(isLowerWickFiltered(over2x, wfSettings), true);
  assert.equal(getEffectiveHigh(over2x, wfSettings), 102);
  assert.equal(getEffectiveLow(over2x, wfSettings), 100);

  // Boundary: body === 0 NOT filtered
  const doji = cndl(0, 100, 110, 90, 100);
  assert.equal(isUpperWickFiltered(doji, wfSettings), false);
  assert.equal(isLowerWickFiltered(doji, wfSettings), false);
  assert.equal(getEffectiveHigh(doji, wfSettings), 110);
  assert.equal(getEffectiveLow(doji, wfSettings), 90);
});

test('T2-13 Safety grep & T2-14 read-only assets/courseSeed presence check', () => {
  const srcRoot = resolve(process.cwd(), 'src');
  const forbiddenPatterns = [
    /connect\s*wallet/i,
    /privateKey\s*[:=]/i,
    /eth_sendTransaction/i,
    /placeOrder/i,
  ];
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry) && !entry.endsWith('.test.ts')) files.push(full);
    }
  };
  walk(srcRoot);
  for (const f of files) {
    const content = readFileSync(f, 'utf8');
    for (const re of forbiddenPatterns) {
      assert.equal(re.test(content), false, `Forbidden pattern ${re} found in ${f}`);
    }
  }
  assert.equal(existsSync(resolve(process.cwd(), 'src/data/courseSeed.ts')), true);
  if (!existsSync(resolve(process.cwd(), 'public/assets'))) {
    console.info('Assets not present in checkout — asset audit unverified (baseline missing).');
  }
});

test('T2-17 Check mode hides non-parent layers & Why-this-mark fields populated for all 5 objects', () => {
  const liveViewSrc = readFileSync(resolve(process.cwd(), 'src/components/LiveMarkingView.tsx'), 'utf8');
  assert.match(liveViewSrc, /step2CheckMode:\s*true/);
  assert.equal(initialPanelSelections()[0].coin, 'BTC');
  assert.equal(initialPanelSelections()[0].tf, '15m');

  // Verify Why-this-mark fields on all 5 objects in Fixture A
  const res = evaluateTimeframeStructure(fixtureA, '15m', PINNED_FIXTURE_A_SETTINGS);
  const texts: string[] = [];
  const ctx = new Proxy({}, {
    get: (_, key) => key === 'measureText' ? (text: string) => ({ width: text.length * 5 })
      : key === 'fillText' ? (text: string) => texts.push(text) : () => undefined,
    set: () => true,
  }) as CanvasRenderingContext2D;
  const overlays: LiveOverlayVisibility = {
    step2CheckMode: true, showParent123: true, showLocalAE: true,
    showQmlBoxes: true, showBreakerBoxes: true, showHistoricalBoxes: true, showBos: true,
    showMss: true, showSweepsAndFailedMss: true, showMotherCandles: true,
    showCrossTfOverlays: true, crossTfSources: ['1m'], showSignals: true, showFibs: true,
  };
  const localPoint = { ...res.points[0], scope: 'local' as const, label: 'D.2', id: 'local-test' };
  const event = {
    id: 'event-test', kind: 'BOS' as const, scope: 'parent' as const, sourceTf: '15m' as const,
    direction: 'bullish' as const, label: 'Test BOS', time: fixtureA[8].openTime, price: 103,
    candleIdx: 8, rule: localPoint.rule, evidence: [],
  };
  const hits = renderChartMarks({
    ctx, width: 1800, height: 480, slot: 50, candleWidth: 20, candles: fixtureA, timeframe: '15m',
    appearance: { ...DEFAULT_APPEARANCE, swingMode: 'detailed' }, overlays,
    structure: { ...res, points: [...res.points, localPoint], events: [...res.events, event],
      boxes: [...res.boxes, { ...res.boxes[0], id: 'local-box', scope: 'local' }] },
    signals: [], importedPlans: [], imports: [{...event, sourceTf: '1m', category: 'event'}], selectedId: null,
    priceToY: price => 250 - (price - 100) * 5, timeToX: time => 30 + (time - BASE_T) / STEP_15M * 40,
    formatPrice: String, drawCandles: () => {}, fontOffset: 0,
  });
  assert.ok(hits.some(h => h.target?.kind === 'point' && h.target.item.scope === 'parent'));
  assert.ok(hits.some(h => h.target?.kind === 'box' && h.target.item.scope === 'parent'));
  assert.ok(hits.every(h => h.target?.kind === 'point' && h.target.item.scope === 'parent'
    || h.target?.kind === 'box' && h.target.item.scope === 'parent'));
  assert.ok(texts.every(label => !/BOS|Waiting for Fib|D\.2|Sweep|Swing (?:BUY|SELL)|Study (?:Long|Short)|MC|imports/.test(label)));
  const p1 = res.points.find((p) => p.scope === 'parent' && p.pointKey === '1');
  const p2 = res.points.find((p) => p.scope === 'parent' && p.pointKey === '2');
  const p3 = res.points.find((p) => p.scope === 'parent' && p.pointKey === '3');
  const qml = res.boxes.find((b) => b.scope === 'parent' && b.kind === 'QML');
  const brk = res.boxes.find((b) => b.scope === 'parent' && b.kind === 'BRK');

  for (const pt of [p1, p2, p3]) {
    assert.ok(pt);
    assert.equal(pt.sourceTf, '15m');
    assert.equal(pt.scope, 'parent');
    assert.ok(pt.extremeTime > 0);
    assert.ok(pt.confirmTime && pt.confirmTime > pt.extremeTime);
    assert.ok(pt.confirmCandleOpenTime && pt.confirmCandleOpenTime >= pt.extremeTime);
    assert.ok(Number.isFinite(pt.price));
    assert.ok(pt.rule.ruleId.length > 0 && pt.rule.kind.length > 0 && (pt.rule.grade ?? '').length > 0);
    assert.ok(pt.evidence.length >= 2);
  }
  for (const bx of [qml, brk]) {
    assert.ok(bx);
    assert.equal(bx.sourceTf, '15m');
    assert.equal(bx.scope, 'parent');
    assert.ok(bx.sourceCandleTime > 0 && bx.revealTime > bx.sourceCandleTime);
    assert.ok(bx.top > bx.bottom);
    assert.ok(bx.rule.ruleId.length > 0 && bx.rule.kind.length > 0 && (bx.rule.grade ?? '').length > 0);
    assert.equal(bx.evidence.length, 2);
  }
});

test('Frozen BTC 15m window: SHA-256 integrity, determinism, and zero-repaint replay', () => {
  const dataPath = resolve(FIXTURES_DIR, 'step2_btc15m_window.json');
  const metaPath = resolve(FIXTURES_DIR, 'step2_btc15m_window.meta.json');
  assert.equal(existsSync(dataPath), true);
  assert.equal(existsSync(metaPath), true);

  const raw = readFileSync(dataPath, 'utf8');
  const hash = createHash('sha256').update(raw).digest('hex');
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
  assert.equal(hash, meta.sha256, 'Frozen BTC 15m file SHA-256 mismatch');

  const btcCandles: LiveCandle[] = JSON.parse(raw);
  assert.equal(btcCandles[0].openTime, meta.firstOpenTimeMs);
  assert.equal(btcCandles.at(-1)?.openTime, meta.lastOpenTimeMs);
  assert.equal(btcCandles.length, 480);

  const resFilterOn = evaluateTimeframeStructure(btcCandles, '15m', {
    ...DEFAULT_LIVE_STUDY_SETTINGS,
    wickFilterEnabled: true,
    wickMaxMultipleOfBody: 2,
  });
  const resFilterOff = evaluateTimeframeStructure(btcCandles, '15m', {
    ...DEFAULT_LIVE_STUDY_SETTINGS,
    wickFilterEnabled: false,
  });

  // Verify at least one complete 1-2-3 + QML + Breaker exists & all 5 objects carry Why-this-mark metadata
  const p1 = resFilterOn.points.find((p) => p.scope === 'parent' && p.pointKey === '1');
  const p2 = resFilterOn.points.find((p) => p.scope === 'parent' && p.pointKey === '2');
  const p3 = resFilterOn.points.find((p) => p.scope === 'parent' && p.pointKey === '3');
  const qml = resFilterOn.boxes.find((b) => b.scope === 'parent' && b.kind === 'QML');
  const brk = resFilterOn.boxes.find((b) => b.scope === 'parent' && b.kind === 'BRK');
  assert.ok(p1 && p2 && p3 && qml && brk, 'Expected complete 1-2-3 + QML + Breaker in frozen BTC 15m');
  assert.deepEqual([p1.price, p2.price, p3.price], [52975, 50939, 55055]);
  assert.deepEqual([p1.extremeTime, p2.extremeTime, p3.extremeTime], [
    Date.parse('2026-12-03T11:45:00Z'), Date.parse('2026-12-03T12:15:00Z'), Date.parse('2026-12-03T16:00:00Z'),
  ]);
  assert.deepEqual([p1.confirmTime, p2.confirmTime, p3.confirmTime], [
    Date.parse('2026-12-03T13:00:00Z'), Date.parse('2026-12-03T14:15:00Z'), Date.parse('2026-12-03T17:00:00Z'),
  ]);
  assert.deepEqual([qml.bottom, qml.top, brk.bottom, brk.top], [52482, 52975, 50939, 51278]);
  // The P2 evidence list also contains P1. Its source row must use the P2 candle.
  const inspector = renderToStaticMarkup(createElement(WhyMarkInspectorPanel, {
    selectedMark: {kind:'point',item:p2}, codebookRules:[], onClearSelection:()=>{},
  }));
  assert.match(inspector, /Source Candle \(open \+ OHLC\)<\/span><span[^>]*>2026-12-03 12:15 UTC/);
  assert.match(inspector, /P2 candle colour edge case/);
  assert.deepEqual([qml.endTime, brk.endTime], [
    Date.parse('2026-12-03T18:00:00Z'), Date.parse('2026-12-04T07:45:00Z'),
  ]);
  assert.equal(resFilterOff.points.find((p) => p.scope === 'parent' && p.pointKey === '2')?.price, 50823);
  const alternate = resFilterOn.points.find((p) => p.scope === 'parent' && p.pointKey === '1' && p.price === 51251);
  assert.ok(alternate);
  assert.equal(alternate.rule.ruleId, 'L03-R03');
  assert.equal(alternate.pivotConfirmTime, Date.parse('2026-12-04T10:00:00Z'));
  assert.equal(alternate.evidence.find(row => row.closeTime === alternate.pivotConfirmTime! - 1)?.openTime,
    Date.parse('2026-12-04T09:45:00Z'));
  assert.equal(alternate.confirmCandleOpenTime, Date.parse('2026-12-04T10:15:00Z'));
  assert.equal(alternate.confirmTime, Date.parse('2026-12-04T10:30:00Z'));
  const alternateInspector = renderToStaticMarkup(createElement(WhyMarkInspectorPanel, {
    selectedMark: { kind: 'point', item: alternate }, codebookRules: [], onClearSelection: () => {},
  }));
  assert.match(alternateInspector, /Pivot confirmed at 2026-12-04 10:00 UTC/);
  assert.match(alternateInspector, /P1 confirmed by BOS<\/span><span[^>]*>Opens 2026-12-04 10:15 UTC · closes 2026-12-04 10:30 UTC/);

  // Zero-repaint check across the last 60 candles of the frozen BTC window
  const seenPts = new Map<string, StructurePointMark>();
  const seenBoxes = new Map<string, StructureBoxZone>();
  for (let k = Math.max(20, btcCandles.length - 60); k < btcCandles.length; k += 1) {
    const r = evaluateTimeframeStructure(btcCandles.slice(0, k + 1), '15m', {
      ...DEFAULT_LIVE_STUDY_SETTINGS,
      wickFilterEnabled: true,
    });
    for (const pt of r.points) {
      if (pt.scope !== 'parent' || pt.status !== 'confirmed' || !STEP2_POINT_KEYS.has(pt.pointKey)) continue;
      const prev = seenPts.get(pt.id);
      if (prev) {
        assert.equal(pt.price, prev.price);
        assert.equal(pt.extremeTime, prev.extremeTime);
        assert.equal(pt.confirmTime, prev.confirmTime);
      } else {
        seenPts.set(pt.id, structuredClone(pt));
      }
    }
    for (const bx of r.boxes) {
      if (bx.scope !== 'parent') continue;
      const prev = seenBoxes.get(bx.id);
      if (prev) {
        assert.equal(bx.top, prev.top);
        assert.equal(bx.bottom, prev.bottom);
        assert.equal(bx.revealTime, prev.revealTime);
      } else {
        seenBoxes.set(bx.id, structuredClone(bx));
      }
    }
  }
});


test('F1–F6 · raw continuation, eligible developing Fib, RT freeze and fresh-zone confluence', async () => {
  const { fibLevels, fibConfluence } = await import('./autoFibs');
  const anchors = [{ time: 0, price: 100 }, { time: 1, price: 125 }];
  assert.deepEqual(fibLevels(anchors, [.236,.382,.5,.618]).map(l => l.price), [119.1,115.45,112.5,109.55]);
  const bars = [...fixtureA,
    cndl(20,117.5,128,116.5,127), cndl(21,127,129,126,128),
    cndl(22,128,128.5,126.5,127), cndl(23,127,127.5,125,125.5)];
  const run = (k: number) => evaluateTimeframeStructure(bars.slice(0,k+1), '15m', PINNED_FIXTURE_A_SETTINGS);
  assert.deepEqual(run(19).autoFibs, []);
  for (const k of [20,21,22,23]) {
    const res = run(k);
    const fib = res.autoFibs!.find(f => f.kind === 'FIB-03')!;
    assert.ok(fib);
    assert.deepEqual(fib.anchors.map(a => a.price), [116,k === 20 ? 128 : 129]);
    assert.equal(fib.status,k === 23 ? 'confirmed' : 'developing');
    const box: StructureBoxZone = { ...res.boxes[0], status:'active', bottom:120, top:121 };
    assert.deepEqual(fibConfluence([fib],box).map(hit => hit.ratio), k === 23 ? [0.618] : []);
    assert.deepEqual(fibConfluence([fib],{...box,status:'tested'}),[]);
    assert.deepEqual(res.autoFibs,run(k).autoFibs);
    if (k === 23) {
      assert.equal(fib.confirmedTime, bars[23].closeTime + 1);
      assert.deepEqual(fib.levels.slice(0,4).map(l => Number(l.price.toFixed(3))), [125.932,124.034,122.5,120.966]);
    }
  }
});
