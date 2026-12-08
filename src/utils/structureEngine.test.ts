import assert from 'node:assert/strict';
import test from 'node:test';
import type { LiveCandle } from '../types/liveMarking';
import {
  buildCrossTfOverlays,
  evaluateModel6Context,
  evaluateSbtStudySignals,
  sliceCandlesForReplay,
} from './signalsAndOverlays';
import {
  computeStructureBoxBounds,
  DEFAULT_LIVE_STUDY_SETTINGS,
  evaluateTimeframeStructure,
} from './structureEngine';

const H1_MS = 3_600_000;
const BASE_MS = Date.UTC(2026, 11, 1, 0, 0, 0);

function bar(
  idx: number,
  open: number,
  high: number,
  low: number,
  close: number,
  isClosed: boolean = true,
  stepMs: number = 900_000,
): LiveCandle {
  const openTime = BASE_MS + idx * stepMs;
  return {
    openTime,
    closeTime: openTime + stepMs - 1,
    open,
    high,
    low,
    close,
    volume: 100,
    trades: 10,
    isClosed,
  };
}

test('computeStructureBoxBounds follows exact QML (P1) and Breaker (P2) table', () => {
  const bullHighCandle = bar(0, 100, 110, 99, 106); // Bullish QML: close->high = 106..110; Bearish BRK: open->high = 100..110
  const bullLowCandle = bar(1, 104, 105, 92, 95); // Bullish BRK: low->open = 92..104; Bearish QML: low->close = 92..95

  assert.deepEqual(computeStructureBoxBounds(bullHighCandle, 'QML', 'bullish'), {
    top: 110,
    bottom: 106,
  });
  assert.deepEqual(computeStructureBoxBounds(bullLowCandle, 'BRK', 'bullish'), {
    top: 104,
    bottom: 92,
  });

  assert.deepEqual(computeStructureBoxBounds(bullLowCandle, 'QML', 'bearish'), {
    top: 95,
    bottom: 92,
  });
  assert.deepEqual(computeStructureBoxBounds(bullHighCandle, 'BRK', 'bearish'), {
    top: 110,
    bottom: 100,
  });
});

test('forming candle and wick-only probes never confirm Parent 1-2-3 (L03-R04)', () => {
  // Initial rising extreme at 105 -> pullback -> bullish bar wicks above 105 (107) but closes at 104.5 (below 105)
  // Plus a forming bar closing at 112 (must be ignored for confirmation)
  const candles: LiveCandle[] = [
    bar(0, 95, 105, 94, 104),
    bar(1, 104, 104.5, 98, 99),
    bar(2, 99, 100, 96, 97), // 2-candle bearish RT confirms bullish anchor at bar 0 (105)
    bar(3, 97, 107, 96.5, 104.5), // wick above 105, close below -> NO P1/P2 confirm!
    bar(4, 104.5, 113, 104, 112, false), // FORMING candle -> must NOT confirm!
  ];

  const res = evaluateTimeframeStructure(candles, '15m');
  assert.equal(res.points.some((p) => p.scope === 'parent' && p.pointKey === '2'), false);
  assert.equal(res.points.some((p) => p.scope === 'parent' && p.pointKey === '3'), false);
  assert.equal(res.boxes.length, 0);
  assert.equal(res.events.length, 0);
});

test('Parent 1-2-3 confirmation, QML/BRK bounds, L03-R08 times, and BOS 3.1 roll on old P3 wick', () => {
  // 0: Up candle 105 (swing high candidate)
  // 1-2: 2 bearish closes down -> confirms bullish anchor P1 (105) at bar 2 close
  // 3: Bullish close 107 > 105 -> locks P2 (low 95, bar 2) at bar 3 close, reveals QML + BRK
  // 4: Push to 112 (new extreme P3 candidate)
  // 5: Single bearish engulfing candle closing at 106 < bar 4 low (106.5) -> locks P3 at bar 4 (112)
  // 6: Slight pullback low 105.5 (above P2=95)
  // 7: Bullish BOS close 114 > P3 (112) -> rolls 3.1 onto bar 4 (exact old P3 wick!), new P2 at bar 6
  const candles: LiveCandle[] = [
    bar(0, 96, 105, 95.5, 104),
    bar(1, 104, 104.2, 98, 99),
    bar(2, 99, 99.5, 95, 96),
    bar(3, 96, 108, 95.8, 107),
    bar(4, 107, 112, 106.5, 111.5),
    bar(5, 111.5, 111.8, 105.8, 106), // Engulfing: open 111.5 -> close 106 < prev low 106.5
    bar(6, 106, 109, 105.5, 108.5),
    bar(7, 108.5, 115, 108, 114),
  ];

  const res = evaluateTimeframeStructure(candles, '15m');
  const p1 = res.points.find((p) => p.scope === 'parent' && p.pointKey === '1');
  const p2 = res.points.find((p) => p.scope === 'parent' && p.pointKey === '2');
  const p3 = res.points.find((p) => p.scope === 'parent' && p.pointKey === '3');
  const roll31 = res.points.find((p) => p.scope === 'parent' && p.pointKey === '3.1');
  const bosEvt = res.events.find((e) => e.kind === 'BOS');

  assert.ok(p1 && p2 && p3 && roll31 && bosEvt);
  assert.equal(p1.price, 105);
  assert.equal(p1.extremeTime, candles[0].openTime);
  assert.equal(p1.confirmTime, candles[2].closeTime + 1); // L03-R08 close boundary separation
  assert.equal(p1.confirmCandleOpenTime, candles[2].openTime);

  assert.equal(p2.price, 95);
  assert.equal(p2.extremeTime, candles[2].openTime);
  assert.equal(p2.confirmTime, candles[3].closeTime + 1); // P2 confirmed only on body close > P1
  assert.equal(p3.price, 112);
  assert.equal(p3.extremeTime, candles[4].openTime);

  // BOS roll 3.1 sits on old P3 wick without overwriting old P3
  assert.equal(roll31.price, 112);
  assert.equal(roll31.extremeTime, candles[4].openTime);
  assert.equal(roll31.confirmTime, candles[7].closeTime + 1);
  assert.equal(res.points.some((p) => p.pointKey === '3' && p.price === 112), true);

  // QML & Breaker boxes present (QML = close..high = 104..105; BRK = low..open = 95..99)
  assert.ok(res.boxes.some((b) => b.kind === 'QML' && b.bottom === 104 && b.top === 105));
  assert.ok(res.boxes.some((b) => b.kind === 'BRK' && b.bottom === 95 && b.top === 99));
});

test('OQ-01 Mother Candle cancel vs qualify boundary setting', () => {
  // Bullish impulse candle 0 (high 110, low 100), bar 1 bearish Mother Candle (open 109, high 109.5, low 104, close 105),
  // bar 2 closes bullish at 109.2 (above MC open 109, below MC high 109.5), bar 3 bearish close 103.5 < MC low 104.
  const candles: LiveCandle[] = [
    bar(0, 100, 110, 99.5, 109),
    bar(1, 109, 109.5, 104, 105),
    bar(2, 105, 109.4, 104.8, 109.2),
    bar(3, 109.2, 109.3, 103, 103.5),
  ];

  const openCancel = evaluateTimeframeStructure(candles, '15m', {
    ...DEFAULT_LIVE_STUDY_SETTINGS,
    motherCancelBoundary: 'open',
  });
  const wickCancel = evaluateTimeframeStructure(candles, '15m', {
    ...DEFAULT_LIVE_STUDY_SETTINGS,
    motherCancelBoundary: 'extreme-wick',
  });

  const cancelledMc = openCancel.motherCandles.find((m) => m.status === 'cancelled');
  assert.ok(cancelledMc, 'bar 2 close above MC open should cancel MC under open mode');
  const stillCancelledUnderWick = wickCancel.motherCandles.find(
    (m) => m.openTime === candles[1].openTime && m.status === 'cancelled',
  );
  assert.equal(
    stillCancelledUnderWick,
    undefined,
    'bar 2 close 109.2 < MC high 109.5 must NOT cancel MC under extreme-wick mode',
  );
});

test('SWEEP vs FAILED_MSS (1 close) vs MSS (2 consecutive closes past protected P2)', () => {
  // Establish bullish P1=105, P2=95, P3=112 first:
  const base: LiveCandle[] = [
    bar(0, 96, 105, 95.5, 104),
    bar(1, 104, 104.2, 98, 99),
    bar(2, 99, 99.5, 95, 96),
    bar(3, 96, 108, 95.8, 107),
    bar(4, 107, 112, 106.5, 111.5),
    bar(5, 111.5, 111.8, 105.8, 106),
  ];

  // Scenario A: Wick below 95 -> Sweep
  const withSweep = [
    ...base,
    bar(6, 106, 106, 93, 97),
  ];
  const sweepRes = evaluateTimeframeStructure(withSweep, '15m');
  assert.ok(sweepRes.events.some((e) => e.kind === 'SWEEP'));

  // Scenario B: 1 close < 95 then close back > 95 -> FAILED_MSS
  const withFailedMss = [
    ...base,
    bar(6, 106, 106, 93, 94),
    bar(7, 94, 98, 93.5, 97),
  ];
  const failedRes = evaluateTimeframeStructure(withFailedMss, '15m');
  assert.ok(failedRes.events.some((e) => e.kind === 'FAILED_MSS'));
  assert.equal(failedRes.events.some((e) => e.kind === 'MSS'), false);

  // Scenario C: 2 consecutive closes < 95 -> confirmed MSS
  const withMss = [
    ...base,
    bar(6, 106, 106, 93, 94),
    bar(7, 94, 94.5, 91, 92),
  ];
  const mssRes = evaluateTimeframeStructure(withMss, '15m');
  assert.ok(mssRes.events.some((e) => e.kind === 'MSS' && e.direction === 'bearish'));
  assert.equal(mssRes.parentDirection, 'bearish');
});

test('Local A-E handoff promotes local boxes and alone cannot qualify M5', () => {
  const candles: LiveCandle[] = [
    // Parent bullish 1-2-3: P1=105, P2=95, P3=120
    bar(0, 96, 105, 95.5, 104),
    bar(1, 104, 104.2, 98, 99),
    bar(2, 99, 99.5, 95, 96),
    bar(3, 96, 108, 95.8, 107),
    bar(4, 107, 120, 106.5, 119),
    // Retrace confirming P3=120 via engulfing:
    bar(5, 119, 119.2, 113, 114),
    // Local wave pullback develops:
    // Down leg to Wave A (low 108), then 2-candle bullish bounce confirms A:
    bar(6, 114, 114, 108, 109),
    bar(7, 109, 112, 108.5, 111.5),
    bar(8, 111.5, 113.5, 111, 113), // 2-candle bull confirms Wave A (108), seeks B
    // Pullback down closes < 108? No, stay above 108 on bounce peak B (114.5) then reverse:
    bar(9, 113, 114.5, 112, 114),
    bar(10, 114, 114.2, 109, 109.5), // bearish engulfing -> Wave B (114.5) confirmed, seeks C
    // Drop below A (108) to 102 -> Wave C, then 2-candle bull confirms C (102) & seeks D
    bar(11, 109.5, 109.8, 102, 103),
    bar(12, 103, 106, 102.5, 105.5),
    bar(13, 105.5, 107.5, 105, 107), // Wave C (102) confirmed, seeks D below B (114.5)
    bar(14, 107, 109, 106.5, 108.5),
    bar(15, 108.5, 108.6, 103.5, 104), // bearish engulfing confirms D (109) < B (114.5)
    // Handoff! Body close < Wave C (102) -> promotes C->1 (QML) and D->2 (Breaker) + E? developing!
    bar(16, 104, 104.2, 100.5, 101),
    bar(17, 101, 101.2, 99.5, 99.8),
  ];

  const res = evaluateTimeframeStructure(candles, '15m');
  assert.ok(res.points.some((p) => p.scope === 'local' && p.pointKey === 'A'));
  assert.ok(res.points.some((p) => p.scope === 'local' && p.pointKey === 'B'));
  assert.ok(res.points.some((p) => p.scope === 'local' && p.pointKey === 'C'));
  assert.ok(res.points.some((p) => p.scope === 'local' && p.pointKey === 'D'));
  assert.ok(res.events.some((e) => e.kind === 'HANDOFF'));
  assert.ok(
    res.boxes.some(
      (b) => b.scope === 'local' && b.kind === 'QML' && b.sourcePointLabel.includes('C→1'),
    ),
  );
  assert.ok(
    res.boxes.some(
      (b) => b.scope === 'local' && b.kind === 'BRK' && b.sourcePointLabel.includes('D→2'),
    ),
  );

  const handoff = res.events.find(e => e.kind === 'HANDOFF')!;
  const localOne = res.points.find(p => p.scope === 'local' && p.pointKey === '1')!;
  const localTwo = res.points.find(p => p.scope === 'local' && p.pointKey === '2')!;
  assert.equal(handoff.price,102);
  assert.equal(handoff.referenceTime,candles[11].openTime);
  assert.equal(handoff.confirmationTime,candles[16].closeTime+1);
  assert.deepEqual([localOne.label, localTwo.label, localTwo.extremeIdx], ['C.1','D.2',14]);
  assert.match(localTwo.rule.summary,/D-close reference unresolved/);
  const withBreakSpike = candles.map((c,i) => i === 16 ? { ...c, high: 119 } : c);
  const spiked = evaluateTimeframeStructure(withBreakSpike, '15m');
  assert.equal(spiked.points.find(p => p.label === 'D.2')?.extremeIdx, 14);
  assert.ok(res.points.some(p => p.pointKey === 'E?'));
  assert.ok(!res.points.some(p => p.pointKey === 'E'));
  const opposingClose = bar(18, 99.8, 105, 99.7, 103);
  const forming = evaluateTimeframeStructure([...candles,{...opposingClose,isClosed:false}], '15m');
  assert.equal(forming.points.some(p => p.pointKey === 'E'),false);
  const confirmed = evaluateTimeframeStructure([...candles,opposingClose], '15m');
  assert.equal(confirmed.points.find(p => p.pointKey === 'E')?.label, 'E Done');
  assert.equal(confirmed.points.find(p => p.pointKey === 'E')?.confirmIdx,18);
  const extension = res.autoFibs?.find(f => f.kind === 'FIB-06');
  assert.equal(extension?.anchors.length,3);
  assert.equal(extension?.levels.every(l => l.price < extension.anchors[2].price),true);

  const signals = evaluateSbtStudySignals({
    primaryTf: '15m',
    candles,
    structuresByTf: { '15m': res },
    settings: DEFAULT_LIVE_STUDY_SETTINGS,
  });
  assert.ok(!signals.some(s => s.model === 'M5' && s.time === candles[16].openTime), 'handoff by itself does not qualify an M5 retest');
});

test('Model 6 is strictly Context-Only and zero-lookahead Replay hides future bars', () => {
  const h4Candles: LiveCandle[] = [
    bar(0, 100, 115, 99, 114, true, 4 * H1_MS),
    bar(1, 114, 114.5, 106, 107, true, 4 * H1_MS),
    bar(2, 107, 107.5, 103, 104, true, 4 * H1_MS),
    bar(3, 104, 118, 103.5, 117, true, 4 * H1_MS), // confirms 4h bullish P1=115, P2=103
    bar(4, 117, 130, 116, 129, true, 4 * H1_MS),
    bar(5, 129, 129.5, 121, 122, true, 4 * H1_MS),
    bar(6, 122, 123, 118, 119, true, 4 * H1_MS), // confirms 4h P3=130
  ];

  // Replay cutoff at bar 1 -> only bars 0 and 1 closed -> 4h must NOT see bar 3 confirmation (zero lookahead!)
  const sliced = sliceCandlesForReplay(h4Candles, h4Candles[1].closeTime, false);
  assert.equal(sliced.length, 2);
  const slicedH4Struct = evaluateTimeframeStructure(sliced, '4h');
  assert.equal(slicedH4Struct.parentDirection, 'neutral');

  // Full 4h struct is bullish
  const fullH4Struct = evaluateTimeframeStructure(h4Candles, '4h');
  assert.equal(fullH4Struct.parentDirection, 'bullish');

  const m6 = evaluateModel6Context({ '4h': fullH4Struct });
  assert.equal(m6.direction, 'bullish');
  assert.match(m6.summary, /Context Only/i);

  // Cross-TF overlay source tags carry [4h]
  const overlays = buildCrossTfOverlays('15m', { '4h': fullH4Struct }, ['4h']);
  assert.ok(overlays.length > 0);
  assert.ok(overlays.every((o) => o.sourceTf === '4h' && o.label.startsWith('[4h]')));

  // Model 6 never exists as an entry signal in StudyTradeSignal output
  const signals = evaluateSbtStudySignals({
    primaryTf: '4h',
    candles: h4Candles,
    structuresByTf: { '4h': fullH4Struct },
    settings: DEFAULT_LIVE_STUDY_SETTINGS,
  });
  assert.equal(signals.some((s) => (s.model as string) === 'M6'), false);
});
