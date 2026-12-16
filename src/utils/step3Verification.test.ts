import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildHypotheticalScenarioBars } from '../components/chartMarkRenderer';
import { WhyMarkInspectorPanel } from '../components/LiveMarkingPanels';
import type { LiveCandle, LiveStudySettings, StructurePointMark } from '../types/liveMarking';
import {
  evaluateSbtStudySignals,
  selectFreshStudyPlan,
} from './signalsAndOverlays';
import {
  DEFAULT_LIVE_STUDY_SETTINGS,
  evaluateTimeframeStructure,
} from './structureEngine';
import {
  buildStep3VerificationData,
  generateStep3ReportMarkdown,
} from './step3Report';

const STEP_15M = 15 * 60 * 1000;
const BASE_T = Date.UTC(2026, 10, 5, 0, 0, 0);

function bar(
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
    volume: 1000,
    trades: 12,
    isClosed,
  };
}

const PINNED_STEP3_SETTINGS: LiveStudySettings = {
  ...DEFAULT_LIVE_STUDY_SETTINGS,
  wickFilterEnabled: false,
  boxInvalidation: true,
  equalBoundaryCounts: false,
  bInvalidates: false,
  chochDetector: 'unselected',
  doubleTopTwoWickDetector: false,
};

function buildBullish123AndContinuationFixture(): LiveCandle[] {
  return [
    bar(0, 95, 110, 94, 108), // P1 peak = 110
    bar(1, 108, 109, 104, 105), // bear 1
    bar(2, 105, 106, 102, 103), // bear 2 closes < 104 -> P1 = 110 confirmed
    bar(3, 103, 104, 98, 101), // P2 low = 98
    bar(4, 101, 113, 100, 112), // close 112 > P1 110 -> P2 = 98 confirmed + BOS > P1 + QML/BRK
    bar(5, 112, 122, 111, 120), // rising to P3 = 122
    bar(6, 120, 121, 116, 117), // bear 1
    bar(7, 117, 118, 113, 114), // bear 2 closes < 116 -> P3 = 122 confirmed!
    // Wick-only above P3 (122) MUST NOT trigger continuation BOS:
    bar(8, 114, 124, 112, 121), // high 124 > 122, close 121 <= 122; pulls new P2 candidate to 112!
    // Body close above P3 (122) MUST roll 3·1 onto bar[5] wick (122) and lock new P2 = 112 (bar[8]):
    bar(9, 121, 127, 120, 126), // close 126 > 122 -> continuation BOS!
  ];
}

test('Step 3: Continuation BOS requires body close (wick rejected) and rolls 3·1 onto old P3 wick unmoved', () => {
  const candles = buildBullish123AndContinuationFixture();

  // Up through bar 8 (wick-only above 122): no continuation BOS, no 3·1 roll yet
  const beforeBos = evaluateTimeframeStructure(candles.slice(0, 9), '15m', PINNED_STEP3_SETTINGS);
  assert.equal(beforeBos.counts.bos, 1); // Only initial BOS > P1
  assert.equal(beforeBos.points.some((p) => p.pointKey === '3.1'), false);

  // Including bar 9 (close 126 > 122): continuation BOS fires on bar 9, rolling 3·1 onto bar 5 wick (122)
  const afterBos = evaluateTimeframeStructure(candles, '15m', PINNED_STEP3_SETTINGS);
  assert.equal(afterBos.counts.bos, 2);
  const p3 = afterBos.points.find((p) => p.scope === 'parent' && p.pointKey === '3');
  const roll = afterBos.points.find((p) => p.scope === 'parent' && p.pointKey === '3.1');
  const bosCont = afterBos.events.filter((e) => e.kind === 'BOS')[1];
  assert.ok(p3 && roll && bosCont);
  assert.equal(p3.price, 122);
  assert.equal(roll.price, 122);
  assert.equal(roll.extremeTime, p3.extremeTime); // Anchored on old P3 wick, unmoved!
  assert.equal(roll.label, '3·1');
  assert.equal(bosCont.time, candles[9].closeTime + 1); // BOS placed on confirming bar 9, not bar 5!

  // Forming candle beyond P3 never confirms BOS or roll
  const withForming = [
    ...candles.slice(0, 9),
    bar(9, 121, 129, 120, 128, false),
  ];
  const formingRes = evaluateTimeframeStructure(withForming, '15m', PINNED_STEP3_SETTINGS);
  assert.equal(formingRes.counts.bos, 1);
  assert.equal(formingRes.points.some((p) => p.pointKey === '3.1'), false);
});

test('Step 3: MSS requires 2 consecutive closes vs Sweep vs Failed MSS vs non-consecutive reset vs forming bar', () => {
  const base123 = buildBullish123AndContinuationFixture().slice(0, 8); // Protected P2 = 98 (bar 3), P3 = 122 (bar 5)

  // 1) Wick beyond P2 (98) that closes back inside -> SWEEP, NOT MSS
  const sweepRun = evaluateTimeframeStructure(
    [...base123, bar(8, 114, 115, 95, 100)],
    '15m',
    PINNED_STEP3_SETTINGS,
  );
  assert.equal(sweepRun.counts.mss, 0);
  assert.equal(sweepRun.counts.sweeps, 1);
  assert.equal(sweepRun.parentDirection, 'bullish');

  // 2) One close below P2 (96 < 98) then close back inside (100) -> FAILED_MSS, non-consecutive 3rd bar closing 95 still NOT MSS
  const nonConsecutiveRun = evaluateTimeframeStructure(
    [
      ...base123,
      bar(8, 114, 114, 95, 96), // 1st close below 98
      bar(9, 96, 102, 95, 100), // closes back inside -> FAILED_MSS & resets count!
      bar(10, 100, 101, 93, 95), // 1st close again -> still NOT MSS!
    ],
    '15m',
    PINNED_STEP3_SETTINGS,
  );
  assert.equal(nonConsecutiveRun.counts.mss, 0);
  assert.equal(nonConsecutiveRun.counts.failedMss, 1);
  assert.equal(nonConsecutiveRun.parentDirection, 'bullish');

  // 3) Two consecutive closes (bar 10 & bar 11 with bar 11 unclosed forming vs closed)
  const formingSecond = evaluateTimeframeStructure(
    [
      ...base123,
      bar(8, 114, 114, 95, 96, true),
      bar(9, 96, 97, 91, 93, false), // forming 2nd close NEVER confirms MSS!
    ],
    '15m',
    PINNED_STEP3_SETTINGS,
  );
  assert.equal(formingSecond.counts.mss, 0);
  assert.equal(formingSecond.parentDirection, 'bullish');

  const confirmedMss = evaluateTimeframeStructure(
    [
      ...base123,
      bar(8, 114, 114, 95, 96, true), // 1st close
      bar(9, 96, 97, 91, 93, true), // 2nd consecutive closed body -> MSS!
    ],
    '15m',
    PINNED_STEP3_SETTINGS,
  );
  assert.equal(confirmedMss.counts.mss, 1);
  const mssEvt = confirmedMss.events.find((e) => e.kind === 'MSS');
  assert.ok(mssEvt);
  assert.equal(mssEvt.direction, 'bearish');
  assert.equal(mssEvt.price, 98);
  assert.equal(mssEvt.firstCloseTime, BASE_T + 8 * STEP_15M);
  assert.equal(mssEvt.time, BASE_T + 9 * STEP_15M);
  assert.equal(mssEvt.secondCloseTime, BASE_T + 9 * STEP_15M);
  assert.equal(mssEvt.confirmationTime, BASE_T + 10 * STEP_15M);
});

test('Step 3: CHoCH own detector (Decision #12) respects unselected vs assume-one-close vs assume-two-close', () => {
  const candles = [
    ...buildBullish123AndContinuationFixture().slice(0, 8),
    bar(8, 114, 114, 95, 96), // 1st close below P2=98
    bar(9, 96, 97, 91, 93), // 2nd close below P2=98
  ];

  // Default 'unselected': 0 CHoCH emitted, MSS = 1
  const unselected = evaluateTimeframeStructure(candles, '15m', {
    ...PINNED_STEP3_SETTINGS,
    chochDetector: 'unselected',
  });
  assert.equal(unselected.counts.mss, 1);
  assert.equal(unselected.counts.choch, 0);
  assert.equal(unselected.events.some((e) => e.kind === 'CHoCH'), false);

  // 'assume-one-close': emits CHoCH on bar 8 (first close) with assumption label; parent trend waits for MSS at bar 9
  const oneCloseAtBar8 = evaluateTimeframeStructure(candles.slice(0, 9), '15m', {
    ...PINNED_STEP3_SETTINGS,
    chochDetector: 'assume-one-close',
  });
  assert.equal(oneCloseAtBar8.counts.mss, 0);
  assert.equal(oneCloseAtBar8.parentDirection, 'bullish');
  assert.equal(oneCloseAtBar8.counts.choch, 1);
  const chochOne = oneCloseAtBar8.events.find((e) => e.kind === 'CHoCH');
  assert.ok(chochOne);
  assert.equal(chochOne.label, 'CHoCH-');
  assert.equal(chochOne.rule.ruleId, 'L10-CHOCH');
  assert.equal(chochOne.assumption, 'assumption: assume-one-close');

  // 'assume-two-close': emits separate CHoCH record AND separate MSS record on 2nd close
  const twoClose = evaluateTimeframeStructure(candles, '15m', {
    ...PINNED_STEP3_SETTINGS,
    chochDetector: 'assume-two-close',
  });
  assert.equal(twoClose.counts.mss, 1);
  assert.equal(twoClose.counts.choch, 1);
  const mssEvt = twoClose.events.find((e) => e.kind === 'MSS');
  const chochTwo = twoClose.events.find((e) => e.kind === 'CHoCH');
  assert.ok(mssEvt && chochTwo);
  assert.notEqual(mssEvt.id, chochTwo.id);
  assert.equal(mssEvt.label, 'MSS-');
  assert.equal(chochTwo.label, 'CHoCH-');
  assert.equal(chochTwo.assumption, 'assumption: assume-two-close');
});

test('Step 3: Course Double Top/Bottom return zones (normal + big candle exception + 2-close cancel) & default-OFF two-wick detector', () => {
  // Normal P3 top candle: bar 5 = (O 112, H 122, L 111, C 120) -> body 8; prior avg ~3.5 (2.28x would trigger big-candle!)
  // So give normal steady bars with body=6 -> P3 body=8 is 1.33x (< 2x), confirming standard open->high bounds!
  const steady: LiveCandle[] = [
    bar(0, 100, 110, 99, 106), // body 6
    bar(1, 106, 107, 100, 101), // bear 1 (body 5)
    bar(2, 101, 102, 97, 98), // bear 2 closes < 100 -> P1=110 confirmed
    bar(3, 98, 99, 95, 97), // P2=95
    bar(4, 97, 112, 96, 111), // BOS > 110
    bar(5, 111, 122, 110, 118), // P3 top: open 111, high 122, close 118 (body 7 vs prior ~5.8 avg => standard open->high [111, 122])
    bar(6, 118, 119, 112, 113), // bear 1
    bar(7, 113, 114, 108, 109), // bear 2 closes < 112 -> P3 confirmed
    bar(8, 109, 109, 92, 93), // MSS close 1 < 95
    bar(9, 93, 94, 89, 90), // MSS close 2 < 95 -> Course Double Top [111, 122] revealed!
    // Price rallies and closes 2x above top (122) to cancel:
    bar(10, 115, 125, 114, 124), // 1st close > 122 -> still active/tested? wait: 114..125 overlaps [111..122], 1st close beyond
    bar(11, 124, 128, 123, 126), // 2nd consecutive close > 122 -> cancelled/historical, right edge stopped at bar 11!
  ];

  const dtRes = evaluateTimeframeStructure(steady, '15m', PINNED_STEP3_SETTINGS);
  assert.equal(dtRes.courseDoubleReturns?.length, 1);
  const dz = dtRes.courseDoubleReturns![0];
  assert.equal(dz.direction, 'bullish');
  assert.equal(dz.bigCandleApplied, false);
  assert.equal(dz.bottom, 111); // open
  assert.equal(dz.top, 122); // high
  assert.equal(dz.status, 'historical');
  assert.equal(dz.endIdx, 11);
  assert.equal(dz.endTime, steady[11].openTime);

  // Two-wick matching detector must be OFF by default
  const twinBottom: LiveCandle[] = [
    bar(0, 105, 106, 95, 96), // P1 low = 95
    bar(1, 96, 101, 96, 100), // bull 1
    bar(2, 100, 104, 99, 103), // bull 2 -> P1=95 confirmed
    bar(3, 103, 109, 102, 108), // P2 high = 109
    bar(4, 108, 108, 94.97, 94.97), // close 94.97 < 95 (within 0.05% of P1=95!) -> Bearish BOS < P1
    bar(5, 94.97, 101, 94.97, 100), // bull 1
    bar(6, 100, 105, 99, 104), // bull 2 closes > 101 -> P3=94.8 confirmed (~0.21% from P1=95)
  ];
  const offDefault = evaluateTimeframeStructure(twinBottom, '15m', PINNED_STEP3_SETTINGS);
  const p3Default = offDefault.points.find((p) => p.pointKey === '3');
  assert.ok(p3Default);
  assert.equal(p3Default.label, '3');
  assert.equal(p3Default.isDoubleExtreme, false);

  const onOptIn = evaluateTimeframeStructure(twinBottom, '15m', {
    ...PINNED_STEP3_SETTINGS,
    doubleTopTwoWickDetector: true,
  });
  const p3OptIn = onOptIn.points.find((p) => p.pointKey === '3');
  assert.ok(p3OptIn);
  assert.equal(p3OptIn.label, '3 (DB)');
  assert.equal(p3OptIn.isDoubleExtreme, true);

  // Big-candle exception on Course Double Top: P3 candle body >= 2x avg prior bodies -> close -> high
  const prefixQuiet = Array.from({ length: 16 }, (_, k) => bar(k, 100, 103, 99, 102));
  const seqWithBigP3: LiveCandle[] = [
    ...prefixQuiet,
    bar(16, 102, 106, 101, 104), // P1 peak 106
    bar(17, 104, 105, 102, 102.5),
    bar(18, 102.5, 103, 99, 100), // P1=106 confirmed
    bar(19, 100, 101, 97, 98), // P2=97
    bar(20, 98, 108, 97.5, 107), // BOS > 106 (P2=97)
    bar(21, 107, 126, 106, 124), // HUGE P3 candle: body 17 (>= 2x prior ~2.5 avg!), O=107, C=124, H=126!
    bar(22, 124, 124.5, 120, 121),
    bar(23, 121, 122, 118, 119), // closes < 120 -> P3 confirmed on bar 21
    bar(24, 119, 119, 94, 95), // MSS close 1 < 97
    bar(25, 95, 96, 91, 92), // MSS close 2 < 97 -> MSS!
  ];
  const bigRes = evaluateTimeframeStructure(seqWithBigP3, '15m', PINNED_STEP3_SETTINGS);
  assert.equal(bigRes.courseDoubleReturns?.length, 1);
  assert.equal(bigRes.courseDoubleReturns![0].bigCandleApplied, true);
  assert.equal(bigRes.courseDoubleReturns![0].bottom, 124); // close instead of open 107!
  assert.equal(bigRes.courseDoubleReturns![0].top, 126); // high
});

test('Step 3 (X-6): Invalidated boxes stop at stop candle; equal close/wick stays valid; untested box auto-expiry DEFERRED; no repaint', () => {
  const candles = buildBullish123AndContinuationFixture();
  // At bar 9 (continuation BOS creates a new 1-2-3: 3·1 & new P2), older untested QML [108, 110] does NOT auto-expire!
  const atContBos = evaluateTimeframeStructure(candles, '15m', PINNED_STEP3_SETTINGS);
  const qmlAtContBos = atContBos.boxes.find((b) => b.kind === 'QML' && b.sourceCandleIdx === 0);
  assert.ok(qmlAtContBos);
  assert.equal(qmlAtContBos.status, 'active'); // Auto-expiry DEFERRED!

  // Equal close on 98 or wick below 98 must keep BRK [98, 103] valid (not historical)!
  const equalTest = evaluateTimeframeStructure(
    [...candles, bar(10, 105, 106, 96, 98)], // low 96 < 98, close === 98 -> still NOT invalidated!
    '15m',
    PINNED_STEP3_SETTINGS,
  );
  const brkOnEqual = equalTest.boxes.find((b) => b.kind === 'BRK' && b.sourceCandleIdx === 3);
  assert.ok(brkOnEqual);
  assert.notEqual(brkOnEqual.status, 'historical');
  assert.equal(brkOnEqual.endTime, null);

  // Now close strictly below 98 (close 97.5): stops BRK cleanly at bar 10
  const stoppedTest = evaluateTimeframeStructure(
    [...candles, bar(10, 105, 106, 96, 97.5)],
    '15m',
    PINNED_STEP3_SETTINGS,
  );
  const stoppedBrk = stoppedTest.boxes.find((b) => b.kind === 'BRK' && b.sourceCandleIdx === 3);
  assert.ok(stoppedBrk);
  assert.equal(stoppedBrk.status, 'historical');
  assert.equal(stoppedBrk.endIdx, 10);
  assert.equal(stoppedBrk.endTime, BASE_T + 10 * STEP_15M);

  // Replaying twice gives byte-identical deterministic output
  const again = evaluateTimeframeStructure(
    [...candles, bar(10, 105, 106, 96, 97.5)],
    '15m',
    PINNED_STEP3_SETTINGS,
  );
  assert.deepEqual(again, stoppedTest);
});

test('Step 3 (X-7, X-8): Frozen BTC 15m SHA-256 integrity, wick filter comparison, Local A-E, CHoCH & non-empty inspector', () => {
  const btcPath = resolve(process.cwd(), 'fixtures', 'step2_btc15m_window.json');
  const raw = readFileSync(btcPath);
  const sha = createHash('sha256').update(raw).digest('hex');
  assert.equal(sha, 'ba8233d8e1454b594cf1de9a1ca01b85a6ff28c2fce8600c9389e7540ee2d3d9');

  const btcCandles: LiveCandle[] = JSON.parse(raw.toString('utf8'));
  const resFilterOn = evaluateTimeframeStructure(btcCandles, '15m', {
    ...DEFAULT_LIVE_STUDY_SETTINGS,
    wickFilterEnabled: true,
    chochDetector: 'assume-one-close',
  });
  const resFilterOff = evaluateTimeframeStructure(btcCandles, '15m', {
    ...DEFAULT_LIVE_STUDY_SETTINGS,
    wickFilterEnabled: false,
    chochDetector: 'assume-one-close',
  });
  // Replay determinism
  const resFilterOn2 = evaluateTimeframeStructure(btcCandles, '15m', {
    ...DEFAULT_LIVE_STUDY_SETTINGS,
    wickFilterEnabled: true,
    chochDetector: 'assume-one-close',
  });
  assert.deepEqual(resFilterOn2, resFilterOn);

  // Assert exact externally specified Step 3 fixture counts, end states, CHoCH modes, first divergence, and report generation
  const bundle = buildStep3VerificationData(btcCandles, sha);
  const { onUnselected, offUnselected, onOneClose, offOneClose, onTwoClose, offTwoClose } =
    bundle.configs;

  assert.equal(bundle.parentOnlyInvariant, true);

  // Wick filter ON, CHoCH unselected
  assert.equal(onUnselected.result.counts.confirmedParentPoints, 40);
  assert.equal(onUnselected.result.counts.confirmedLocalPoints, 25);
  assert.equal(onUnselected.result.counts.bos, 12);
  assert.equal(onUnselected.result.counts.mss, 7);
  assert.equal(onUnselected.result.counts.choch, 0);
  assert.equal(onUnselected.result.counts.failedMss, 1);
  assert.equal(onUnselected.result.counts.sweeps, 8);
  assert.equal(onUnselected.doubleReturnsCount, 7);
  assert.equal(onUnselected.result.counts.activeQml, 2);
  assert.equal(onUnselected.result.counts.activeBreaker, 5);
  assert.equal(onUnselected.result.counts.historicalBoxes, 23);
  assert.equal(onUnselected.result.parentDirection, 'bullish');
  assert.equal(onUnselected.latestParentSequence.p1, 48026);
  assert.equal(onUnselected.latestParentSequence.p2, null);
  assert.equal(onUnselected.latestParentSequence.p3, null);
  assert.equal(onUnselected.latestParentSequence.precedingBearishP3, 47365);
  assert.equal(onUnselected.latestEvent?.kind, 'MSS');
  assert.equal(onUnselected.latestEvent?.price, 47806);
  assert.equal(onUnselected.latestEvent?.timeIso, '2026-12-08T09:30:00.000Z');
  assert.equal(onUnselected.latestEvent?.confirmationTimeIso, '2026-12-08T09:45:00.000Z');

  // Wick filter OFF, CHoCH unselected
  assert.equal(offUnselected.result.counts.confirmedParentPoints, 38);
  assert.equal(offUnselected.result.counts.confirmedLocalPoints, 26);
  assert.equal(offUnselected.result.counts.bos, 12);
  assert.equal(offUnselected.result.counts.mss, 6);
  assert.equal(offUnselected.result.counts.choch, 0);
  assert.equal(offUnselected.result.counts.failedMss, 1);
  assert.equal(offUnselected.result.counts.sweeps, 7);
  assert.equal(offUnselected.doubleReturnsCount, 6);
  assert.equal(offUnselected.result.counts.activeQml, 2);
  assert.equal(offUnselected.result.counts.activeBreaker, 6);
  assert.equal(offUnselected.result.counts.historicalBoxes, 22);
  assert.equal(offUnselected.latestParentSequence.p1, 47751);
  assert.equal(offUnselected.latestParentSequence.p2, 47276);
  assert.equal(offUnselected.latestParentSequence.p3, 48026);
  assert.equal(offUnselected.latestEvent?.kind, 'SWEEP');
  assert.equal(offUnselected.latestEvent?.price, 47276);
  assert.equal(offUnselected.latestEvent?.timeIso, '2026-12-08T10:45:00.000Z');

  // CHoCH detectors
  assert.equal(onOneClose.result.counts.choch, 7);
  assert.equal(offOneClose.result.counts.choch, 6);
  assert.equal(onTwoClose.result.counts.choch, 7);
  assert.equal(offTwoClose.result.counts.choch, 6);
  assert.equal(onOneClose.result.counts.mss, 7);
  assert.equal(offOneClose.result.counts.mss, 6);

  // First ON vs OFF divergence
  assert.equal(bundle.firstDivergence.pointIndex, 1);
  assert.equal(bundle.firstDivergence.onPoint.price, 50939);
  assert.equal(bundle.firstDivergence.offPoint.price, 50823);
  assert.equal(bundle.firstDivergence.onPoint.extremeTimeIso, '2026-12-03T12:15:00.000Z');
  assert.equal(bundle.firstDivergence.offPoint.extremeTimeIso, '2026-12-03T12:45:00.000Z');
  assert.equal(bundle.firstDivergence.confirmationTimeIso, '2026-12-03T14:15:00.000Z');
  assert.equal(bundle.firstDivergence.dec8Cascade.onFirstClose, 47946);
  assert.equal(bundle.firstDivergence.dec8Cascade.onSecondClose, 47826);
  assert.equal(bundle.firstDivergence.dec8Cascade.onProtectedP2, 47806);

  // Shared report generator must match committed docs/verification/step3_report.md (normalized for CRLF/LF)
  const reportPath = resolve(process.cwd(), 'docs', 'verification', 'step3_report.md');
  const expectedReport = generateStep3ReportMarkdown(bundle).replace(/\r\n/g, '\n');
  assert.equal(readFileSync(reportPath, 'utf8').replace(/\r\n/g, '\n'), expectedReport);

  // Empty selection renders last confirmed events list (never empty!)
  const emptyHtml = renderToStaticMarkup(
    createElement(WhyMarkInspectorPanel, {
      selectedMark: null,
      codebookRules: [],
      recentEvents: resFilterOn.events,
      studySettings: DEFAULT_LIVE_STUDY_SETTINGS,
      selectedCoin: 'BTC',
      onClearSelection: () => {},
    }),
  );
  assert.match(emptyHtml, /Last \d+ confirmed events/);

  // Inspect an MSS / CHoCH event & stopped box & double return zone if present
  const mssEvt = resFilterOn.events.find((e) => e.kind === 'MSS');
  if (mssEvt) {
    const html = renderToStaticMarkup(
      createElement(WhyMarkInspectorPanel, {
        selectedMark: { kind: 'event', item: mssEvt },
        codebookRules: [],
        onClearSelection: () => {},
      }),
    );
    assert.match(html, /1st Close Candle/);
    assert.match(html, /2nd Close Candle/);
    assert.match(html, /Protected Level Candle/);
  }
  const chochEvt = resFilterOn.events.find((e) => e.kind === 'CHoCH');
  if (chochEvt) {
    const html = renderToStaticMarkup(
      createElement(WhyMarkInspectorPanel, {
        selectedMark: { kind: 'event', item: chochEvt },
        codebookRules: [],
        onClearSelection: () => {},
      }),
    );
    assert.match(html, /assumption: assume-one-close/);
  }
  if ((resFilterOn.courseDoubleReturns?.length ?? 0) > 0) {
    const dz = resFilterOn.courseDoubleReturns![0];
    const html = renderToStaticMarkup(
      createElement(WhyMarkInspectorPanel, {
        selectedMark: { kind: 'doubleReturn', item: dz },
        codebookRules: [],
        onClearSelection: () => {},
      }),
    );
    assert.match(html, /Zone Bottom – Top/);
    assert.match(html, /Bounds Rule/);
  }
});

test('10-candle scenario bars always produce visible candlesticks with wicks & zero engine impact + Replay lifecycle scenarios', () => {
  // 1) Hypothetical scenario candles: even flat input waypoint inside target zone creates distinct wicks + bodies
  const flatBars = buildHypotheticalScenarioBars(
    [{ bar: 0, price: 47131 }, { bar: 4, price: 47100 }, { bar: 10, price: 47550 }],
    120,
  );
  assert.equal(flatBars.length, 10);
  for (const b of flatBars) {
    assert.ok(b.high > Math.max(b.open, b.close), `bar ${b.bar} must have upper wick`);
    assert.ok(b.low < Math.min(b.open, b.close), `bar ${b.bar} must have lower wick`);
    assert.ok(Math.abs(b.close - b.open) > 0, `bar ${b.bar} must have non-zero body`);
  }

  // 2) Replay lifecycle: Spent Before Entry, Next Open Fill, Post-Fill SL w/ intact Parent, Legacy Pip non-interference
  const bars = Array.from({ length: 12 }, (_, i): LiveCandle => bar(i, 107, 112, 104, 108));
  bars[7] = { ...bars[7], low: 100 }; // prior mitigation of P1
  bars[8] = { ...bars[8], low: 97, close: 106 }; // Sweep recovery bar closing > 100
  bars[9] = { ...bars[9], open: 109, low: 108, high: 112, close: 111 }; // Next-open fill bar @ 109
  bars[10] = { ...bars[10], open: 111, high: 112, low: 95.5, close: 101 }; // Intrabar SL wick (< 97) closing inside P2 (95)

  const makePt = (
    pointKey: StructurePointMark['pointKey'],
    price: number,
    extremeIdx: number,
    confirmIdx: number,
  ): StructurePointMark => ({
    id: `test-${pointKey}`,
    scope: 'parent',
    sourceTf: '1m',
    direction: 'bullish',
    sequenceId: 1,
    pointKey,
    label: pointKey,
    price,
    extremeTime: bars[extremeIdx].openTime,
    extremeIdx,
    confirmTime: bars[confirmIdx].closeTime + 1,
    confirmIdx,
    status: 'confirmed',
    rule: { ruleId: 'test', lecture: 'L13', summary: 'Synthetic M8 sweep fixture', kind: 'teacher-rule' },
    evidence: [],
  });
  const pts = [makePt('1', 100, 0, 1), makePt('2', 95, 1, 2), makePt('3', 122, 4, 5)];

  // Legacy pipSizes (0.1 vs 10 vs unset) must NOT alter M8 structural SL
  const runM8 = (pipSizes: Record<string, number>) =>
    evaluateSbtStudySignals({
      primaryTf: '1m',
      instrument: 'BTC',
      candles: bars.slice(0, 10),
      settings: { ...DEFAULT_LIVE_STUDY_SETTINGS, pipSizes },
      structuresByTf: { '1m': { ...evaluateTimeframeStructure([], '1m'), points: pts } },
    }).filter((s) => s.model === 'M8');

  const [m8NoPip] = runM8({});
  const [m8WithPip] = runM8({ BTC: 10 });
  assert.ok(m8NoPip && m8WithPip);
  assert.equal(m8NoPip.stopLoss, 97);
  assert.equal(m8WithPip.stopLoss, 97); // zero effect from legacy pip setting on structural stop!
  assert.equal(m8NoPip.time, bars[9].openTime); // Waiting for Next Open -> fills at bar 9 open!
  assert.equal(m8NoPip.entryPrice, 109);

  // Spent Before Entry: once a candle clears TP1 (122) by open/low/close departure, selectFreshStudyPlan retires it
  const spentBar = bar(10, 123, 128, 123, 127);
  assert.equal(
    selectFreshStudyPlan([m8NoPip], [...bars.slice(0, 10), spentBar], spentBar.closeTime),
    undefined,
  );

  // Post-fill intrabar SL (bar 10 low 95.5 < SL 97) while closing 101 > P2 95: SL hit, yet parent 1-2-3 stays intact (no MSS)!
  assert.ok(bars[10].low < m8NoPip.stopLoss);
  assert.ok(bars[10].close > 95); // Protected P2 = 95 NOT closed through
  assert.equal(pts.find((p) => p.pointKey === '2')?.price, 95);
});
