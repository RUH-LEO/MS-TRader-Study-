import assert from 'node:assert/strict';
import test from 'node:test';
import type { LiveCandle } from '../types/liveMarking';
import { auditRecord } from './studyHistory';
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

  const secondRoll = evaluateTimeframeStructure([...candles,
    bar(8, 114, 118, 113, 117), bar(9, 117, 117, 111, 112),
    bar(10, 112, 114, 110, 113), bar(11, 113, 121, 112, 120)], '15m');
  const anchor = secondRoll.points.find(p => p.pointKey === '3.2')!;
  assert.match(anchor.evidence[0].role, /3·2 Anchor/);

  // QML & Breaker boxes present (QML = close..high = 104..105; BRK = low..open = 95..99)
  assert.ok(res.boxes.some((b) => b.kind === 'QML' && b.bottom === 104 && b.top === 105));
  assert.ok(res.boxes.some((b) => b.kind === 'BRK' && b.bottom === 95 && b.top === 99));
});

test('audit records the actual opening and decision close of a formation and continuation BOS', () => {
  const candles = [
    bar(0,96,105,95.5,104), bar(1,104,104.2,98,99), bar(2,99,99.5,95,96),
    bar(3,96,108,95.8,107), bar(4,107,112,106.5,111.5), bar(5,111.5,111.8,105.8,106),
    bar(6,106,109,105.5,108.5), bar(7,108.5,115,108,114),
  ];
  const result = evaluateTimeframeStructure(candles, '15m');
  const events = auditRecord(result, DEFAULT_LIVE_STUDY_SETTINGS).events.filter(e => e.kind === 'BOS');
  assert.deepEqual(events.map(e => [e.open,e.known]), [3,7].map(i => [candles[i].openTime,candles[i].closeTime+1]));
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

  const shift = (c: LiveCandle, ms: number) => ({...c, openTime:c.openTime+ms, closeTime:c.closeTime+ms});
  const first = withMss[6];
  const later = shift(withMss[7], 900_000);
  const settings = {...DEFAULT_LIVE_STUDY_SETTINGS, chochDetector:'assume-two-close' as const};
  for (const candles of [
    [...base, first, later],
    [...base, first, {...withMss[7], hasGap:true}],
    [...base, first, {...withMss[7], isPartial:true}],
  ]) {
    const outcome=evaluateTimeframeStructure(candles,'15m',settings);
    assert.equal(outcome.events.some(e=>e.kind === 'MSS' || e.kind === 'CHoCH'),false,
      'Calendar adjacency and complete input are required for two-close confirmation');
  }
  const recovered=evaluateTimeframeStructure([...base,first,{...later,hasGap:true,gapBeforeMs:900_000},
    bar(9,92,93,89,90)],'15m',settings);
  const mss = recovered.events.find(e=>e.kind==='MSS');
  assert.equal(mss?.firstCloseTime,later.openTime,'Two observed closes can rebuild the streak after the hole');
  assert.equal(mss?.confirmationTime,bar(9,92,93,89,90).closeTime+1);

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
  assert.equal(localOne.evidence.at(-1)?.role, 'Close < C');
  assert.equal(res.points.find(p => p.pointKey === 'B')?.evidence.at(-1)?.role, 'Close < Wave A');
  const inverted = evaluateTimeframeStructure(candles.map(c=>({...c,
    high:220-c.low,low:220-c.high,open:220-c.open,close:220-c.close})), '15m');
  assert.equal(inverted.points.find(p => p.pointKey === 'B')?.evidence.at(-1)?.role, 'Close > Wave A');
  assert.equal(inverted.points.find(p => p.scope==='local' && p.pointKey === '1')?.evidence.at(-1)?.role, 'Close > C');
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

test('close === P2 is strictly neutral: neither confirms MSS nor emits Failed MSS reclaim', () => {
  const base: LiveCandle[] = [
    bar(0, 96, 105, 95.5, 104),
    bar(1, 104, 104.2, 98, 99),
    bar(2, 99, 99.5, 95, 96),
    bar(3, 96, 108, 95.8, 107),
    bar(4, 107, 112, 106.5, 111.5),
    bar(5, 111.5, 111.8, 105.8, 106),
  ];

  // Case 1: Close strictly below 95 -> exact equal close (95) on next bar must NOT confirm 2-close MSS or emit FAILED_MSS
  const oneCloseThenEqual = [
    ...base,
    bar(6, 106, 106, 93, 94),
    bar(7, 94, 96, 94, 95),
  ];
  const eqRes = evaluateTimeframeStructure(oneCloseThenEqual, '15m', {
    ...DEFAULT_LIVE_STUDY_SETTINGS,
    equalBoundaryCounts: false,
  });
  assert.equal(eqRes.events.some((e) => e.kind === 'MSS'), false);
  assert.equal(eqRes.events.some((e) => e.kind === 'FAILED_MSS'), false);
  assert.equal(eqRes.parentDirection, 'bullish');

  // Case 2: Subsequent close below 95 after neutral bar must NOT count as 2 consecutive closes
  const breakStreakRes = evaluateTimeframeStructure(
    [...oneCloseThenEqual, bar(8, 95, 95.5, 91, 92)],
    '15m',
    { ...DEFAULT_LIVE_STUDY_SETTINGS, equalBoundaryCounts: false },
  );
  assert.equal(breakStreakRes.events.some((e) => e.kind === 'MSS'), false);
});

test('Causal FvgZone tracks 3-candle outer-wick gaps, lifecycle (active/tested/historical), and zero forming-bar leak', () => {
  // Bar 0: H=102; Bar 1: bullish impulse (O=101, C=109, H=110); Bar 2: L=105 (gap 102..105)
  const bullFvgBars: LiveCandle[] = [
    bar(0, 99, 102, 98, 101),
    bar(1, 101, 110, 100.5, 109),
    bar(2, 109, 112, 105, 111),
  ];
  // Forming 3rd bar must NOT reveal an FVG
  const forming3rd = evaluateTimeframeStructure(
    [bullFvgBars[0], bullFvgBars[1], { ...bullFvgBars[2], isClosed: false }],
    '15m',
  );
  assert.equal(forming3rd.fvgs?.length ?? 0, 0);

  // Closed 3rd bar reveals active bullish FVG [102..105]
  const revealed = evaluateTimeframeStructure(bullFvgBars, '15m');
  assert.equal(revealed.fvgs?.length, 1);
  assert.equal(revealed.fvgs?.[0].direction, 'bullish');
  assert.equal(revealed.fvgs?.[0].bottom, 102);
  assert.equal(revealed.fvgs?.[0].top, 105);
  assert.equal(revealed.fvgs?.[0].status, 'active');
  assert.equal(revealed.fvgs?.[0].revealTime, bullFvgBars[2].closeTime + 1);

  for (const candles of [
    [bullFvgBars[0], {...bullFvgBars[1], hasGap:true}, bullFvgBars[2]],
    [bullFvgBars[0], {...bullFvgBars[1], isPartial:true}, bullFvgBars[2]],
    [bullFvgBars[0], bar(2,101,110,100.5,109), bar(3,109,112,105,111)],
  ]) {
    assert.equal(evaluateTimeframeStructure(candles,'15m').fvgs?.length,0,
      'The chart cannot display an FVG inferred across unobserved evidence');
  }


  // Bar 3 touches inside gap (low=103.5) and closes above bottom (106) -> status becomes 'tested'
  const tested = evaluateTimeframeStructure(
    [...bullFvgBars, bar(3, 111, 111.5, 103.5, 106)],
    '15m',
  );
  assert.equal(tested.fvgs?.[0].status, 'tested');
  assert.ok(tested.fvgs?.[0].touchedAt != null);

  // Bar 4 closes/trades strictly through far edge (low=101 <= 102) -> status becomes 'historical'
  const mitigated = evaluateTimeframeStructure(
    [...bullFvgBars, bar(3, 111, 111.5, 103.5, 106), bar(4, 106, 106.5, 101, 101.5)],
    '15m',
  );
  assert.equal(mitigated.fvgs?.[0].status, 'historical');
  assert.ok(mitigated.fvgs?.[0].invalidatedAt != null);
});

test('2x 20-bar oversized zone narrowing respects oversizedZoneOverride setting and preserves ordinary bounds', () => {
  // 20 normal small candles (body=1 each), then huge bullish P1 / bearish P2 setup
  const smallBars = Array.from({ length: 20 }, (_, idx) =>
    bar(idx, 100, 101.5, 99.5, 101),
  );
  // Bar 20: normal P1 high 105, bar 21-22 drop to P2 candle with massive body (open 104, low 92, close 93 -> body=11 >= 2*1)
  const seq: LiveCandle[] = [
    ...smallBars,
    bar(20, 101, 105, 100.5, 104),
    bar(21, 104, 104.2, 92, 93), // massive red P2 candle!
    bar(22, 93, 94, 92.5, 93.5),
    bar(23, 93.5, 107, 93, 106), // breaks P1=105 -> reveals BRK on bar 21
  ];

  const withOverride = evaluateTimeframeStructure(seq, '15m', {
    ...DEFAULT_LIVE_STUDY_SETTINGS,
    oversizedZoneOverride: true,
  });
  const withoutOverride = evaluateTimeframeStructure(seq, '15m', {
    ...DEFAULT_LIVE_STUDY_SETTINGS,
    oversizedZoneOverride: false,
  });

  const brkOn = withOverride.boxes.find((b) => b.kind === 'BRK' && b.sourceCandleTime === seq[21].openTime);
  const brkOff = withoutOverride.boxes.find((b) => b.kind === 'BRK' && b.sourceCandleTime === seq[21].openTime);
  assert.ok(brkOn && brkOff);
  // With override: narrowed close->low (93..92), tagged study-setting, stores ordinaryBounds (92..104)
  assert.equal(brkOn.oversizedOverrideApplied, true);
  assert.equal(brkOn.rule.kind, 'study-setting');
  assert.deepEqual(brkOn.ordinaryBounds, { bottom: 92, top: 104 });
  assert.equal(brkOn.bottom, 92);
  assert.equal(brkOn.top, 93);
  // Without override: ordinary open->low (92..104)
  assert.equal(brkOff.oversizedOverrideApplied, undefined);
  assert.equal(brkOff.bottom, 92);
  assert.equal(brkOff.top, 104);
});

test('M4/M5 require a fresh linked OB and FVG, and M8 excludes swept or prior-MSS P3 targets', () => {
  // Synthetic bullish structure with Breaker [94..101.5], NO FVG inside bar 3..6, then bullish touch on bar 8
  const baseCandles: LiveCandle[] = Array.from({ length: 10 }, (_, idx) =>
    bar(idx, 102, 106, 99, 104),
  );
  // Bars 3..4 red OB candles, bar 5..6 bullish departure without FVG (bar 6 low 99.5 <= bar 4 high 100)
  baseCandles[3] = bar(3, 102, 102.5, 98, 99.5);
  baseCandles[4] = bar(4, 99.5, 100, 94, 95);
  baseCandles[5] = bar(5, 95, 104, 94.5, 103);
  baseCandles[6] = bar(6, 103, 106, 99.5, 105);
  baseCandles[7] = bar(7, 105, 106, 103.5, 105.5);
  baseCandles[8] = bar(8, 105.5, 106, 97, 104); // touches Breaker [94..101.5]
  baseCandles[9] = bar(9, 104, 108, 103, 107);

  const syntheticStruct = evaluateTimeframeStructure([], '15m');
  syntheticStruct.parentDirection = 'bullish';
  syntheticStruct.points = [
    {
      id: 'p1', scope: 'parent', sourceTf: '15m', direction: 'bullish', sequenceId: 1, pointKey: '1', label: '1',
      price: 103, extremeTime: baseCandles[1].openTime, extremeIdx: 1, confirmTime: baseCandles[2].closeTime + 1, confirmIdx: 2,
      status: 'confirmed', rule: { ruleId: 'L03-R01', lecture: 'L03', summary: 'P1', kind: 'teacher-rule' }, evidence: [],
    },
    {
      id: 'p2', scope: 'parent', sourceTf: '15m', direction: 'bullish', sequenceId: 1, pointKey: '2', label: '2',
      price: 94, extremeTime: baseCandles[4].openTime, extremeIdx: 4, confirmTime: baseCandles[6].closeTime + 1, confirmIdx: 6,
      status: 'confirmed', rule: { ruleId: 'L03-R01', lecture: 'L03', summary: 'P2', kind: 'teacher-rule' }, evidence: [],
    },
    // Swept old P3 (at bar 2, swept at bar 5 when high 104 >= 103.5)
    {
      id: 'p3-swept', scope: 'parent', sourceTf: '15m', direction: 'bullish', sequenceId: 1, pointKey: '3', label: '3',
      price: 103.5, rawPrice: 103.5, extremeTime: baseCandles[2].openTime, extremeIdx: 2, confirmTime: baseCandles[2].closeTime + 1, confirmIdx: 2,
      status: 'confirmed', rule: { ruleId: 'L03-R01', lecture: 'L03', summary: 'P3 swept', kind: 'teacher-rule' }, evidence: [],
    },
    // Unswept external P3 from the same cycle
    {
      id: 'p3-fresh', scope: 'parent', sourceTf: '15m', direction: 'bullish', sequenceId: 1, pointKey: '3', label: '3',
      price: 120, rawPrice: 120, extremeTime: baseCandles[7].openTime, extremeIdx: 7, confirmTime: baseCandles[7].closeTime + 1, confirmIdx: 7,
      status: 'confirmed', rule: { ruleId: 'L03-R01', lecture: 'L03', summary: 'P3 fresh', kind: 'teacher-rule' }, evidence: [],
    },
  ];
  syntheticStruct.boxes = [
    {
      id: 'brk-1', kind: 'BRK', scope: 'parent', sourceTf: '15m', direction: 'bullish', sourcePointLabel: '2',
      sourceCandleTime: baseCandles[4].openTime, sourceCandleIdx: 4, revealTime: baseCandles[6].closeTime + 1, revealIdx: 6,
      top: 101.5, bottom: 94, endTime: null, endIdx: null, status: 'active',
      rule: { ruleId: 'L05-R02', lecture: 'L05', summary: 'BRK', kind: 'teacher-rule' }, evidence: [],
    },
  ];

  const sigsNoFvg = evaluateSbtStudySignals({
    primaryTf: '15m',
    instrument: 'BTC',
    candles: baseCandles,
    structuresByTf: { '15m': syntheticStruct },
    settings: DEFAULT_LIVE_STUDY_SETTINGS,
  });
  assert.equal(sigsNoFvg.some((s) => s.model === 'M4' || s.model === 'M5'), false, 'OB without FVG must NOT emit M4/M5');

  // Now create a genuine bullish FVG overlapping BRK [94..101.5] (bar 4 high=100, bar 6 low=101 -> FVG 100..101) with 2-candle red OB (bars 3..4)
  const withFvgCandles = baseCandles.map((c, idx) =>
    idx === 6
      ? bar(6, 103, 106, 101, 105)
      : c,
  );
  const sigsWithFvg = evaluateSbtStudySignals({
    primaryTf: '15m',
    instrument: 'BTC',
    candles: withFvgCandles,
    structuresByTf: { '15m': syntheticStruct },
    settings: DEFAULT_LIVE_STUDY_SETTINGS,
  });
  const m4 = sigsWithFvg.find((s) => s.model === 'M4');
  assert.ok(m4, 'Multi-candle/red OB + FVG must emit M4');
  assert.ok(m4.evidence.some((e) => e.role.includes('Order Block (1/2)')));
  assert.ok(m4.evidence.some((e) => e.role.includes('Order Block (2/2)')));
  assert.ok(m4.evidence.some((e) => e.role.includes('FVG')));
  assert.deepEqual(m4.entryZone,[94,100], 'L12 uses the final candle of the run');
  const earlierOnly = withFvgCandles.map((c, i) => i===8 ? {...c, low:100.5} : c);
  assert.equal(evaluateSbtStudySignals({primaryTf:'15m',instrument:'BTC',candles:earlierOnly,
    structuresByTf:{'15m':syntheticStruct},settings:DEFAULT_LIVE_STUDY_SETTINGS})
    .some(s=>s.model==='M4'),false,'a touch limited to an earlier candle of the block is insufficient');

  // A later gap may qualify on its own, but cannot take ownership of an older block.
  for (const kind of ['BRK', 'QML'] as const) for (const bearish of [false, true]) {
    const px = (n: number) => bearish ? 220 - n : n;
    const direction: 'bearish' | 'bullish' = bearish ? 'bearish' : 'bullish';
    const model = kind === 'BRK' ? 'M4' : 'M5';
    for (const oldGapInBox of [true, false]) {
      const input = [
        ...withFvgCandles.slice(0, 6), bar(6, 105, 107, oldGapInBox ? 101 : 99.5, 106),
        bar(7, 105, 106, 103, 105.5), bar(8, 105.5, 107, 104, 106),
        bar(9, 106, 108, 106.25, 107), bar(10, 106, 107, 97, 104),
      ].map(c => ({...c, open:px(c.open), close:px(c.close),
        high:px(bearish ? c.low : c.high), low:px(bearish ? c.high : c.low)}));
      const originalBox = syntheticStruct.boxes[0];
      const pointKey: '1' | '2' = kind === 'BRK' ? '2' : '1';
      const points = syntheticStruct.points.filter(p => p.id === 'p2').map(p => ({
        ...p, pointKey, direction, price:px(p.price),
      }));
      const box = {...originalBox, kind, direction, sourcePointLabel: pointKey,
        bottom: Math.min(px(94), px(107.5)), top: Math.max(px(94), px(107.5)),
        revealIdx: 9, revealTime: input[9].closeTime + 1};
      const found = evaluateSbtStudySignals({primaryTf:'15m',instrument:'BTC',candles:input,
        structuresByTf:{'15m':{...syntheticStruct, parentDirection:direction, points, boxes:[box]}},
        settings:DEFAULT_LIVE_STUDY_SETTINGS}).find(s=>s.model===model);
      if (!oldGapInBox) assert.equal(found, undefined, 'Unrelated in-zone gap cannot create a pair');
      else {
        assert.ok(found);
        assert.deepEqual(found.evidence.filter(e=>e.role.startsWith('FVG')).map(e=>e.openTime),
          input.slice(4,7).map(c=>c.openTime), 'Retain the original displacement evidence');
        const areaOnly = input.map((c,i) => i===10 ? {...c,...(bearish
          ? {high:px(103)} : {low:px(103)})} : c);
        assert.equal(evaluateSbtStudySignals({primaryTf:'15m',instrument:'BTC',candles:areaOnly,
          structuresByTf:{'15m':{...syntheticStruct, parentDirection:direction, points, boxes:[box]}},
          settings:DEFAULT_LIVE_STUDY_SETTINGS}).some(s=>s.model===model),model==='M5',
          'M5 observes the Area 1 return. M4 waits for the actual order block.');
        // An earlier wick into that same gap before the structure is
        // revealed prevents a later return from being its first visit.
        const stale = input.map((c, i) => i === 7 ? { ...c, ...(bearish
          ? {high:px(100.5)} : {low:px(100.5)}) } : c);
        assert.equal(evaluateSbtStudySignals({primaryTf:'15m',instrument:'BTC',candles:stale,
          structuresByTf:{'15m':{...syntheticStruct, parentDirection:direction, points, boxes:[box]}},
          settings:DEFAULT_LIVE_STUDY_SETTINGS}).some(s=>s.model===model),false);
      }
    }
  }

  // The same adjacent array rows are not three contiguous observed candles if a bar is partial/gapped
  // or if the provider skipped an interval; never convert absent history into a price gap.
  const unobservedFixtures = [
    withFvgCandles.map((c, i) => i === 5 ? {...c, hasGap:true} : c),
    withFvgCandles.map((c, i) => i >= 5 ? {...c, openTime:c.openTime+900_000, closeTime:c.closeTime+900_000} : c),
  ];
  for (const candles of unobservedFixtures) {
    const structure = { ...syntheticStruct,
      boxes: syntheticStruct.boxes.map(b => ({...b, revealTime:candles[b.revealIdx].closeTime + 1})),
      points: syntheticStruct.points.map(p => ({...p, extremeTime:candles[p.extremeIdx].openTime,
        confirmTime:candles[p.confirmIdx!].closeTime + 1})) };
    const m4s = evaluateSbtStudySignals({primaryTf:'15m',instrument:'BTC',candles,
      structuresByTf:{'15m':structure},settings:DEFAULT_LIVE_STUDY_SETTINGS});
    assert.ok(m4s.some(s=>s.model==='M1'), 'Independent breaker touch remains visible');
    assert.equal(m4s.some(s=>s.model==='M4'),false,'Unobserved displacement cannot establish FVG/OB');
  }
  const olderGap = withFvgCandles.map((c, i) => i === 3 ? {...c, hasGap:true} : c);
  const knownOb = evaluateSbtStudySignals({primaryTf:'15m',instrument:'BTC',candles:olderGap,
    structuresByTf:{'15m':syntheticStruct},settings:DEFAULT_LIVE_STUDY_SETTINGS}).find(s=>s.model==='M4');
  assert.ok(knownOb);
  assert.deepEqual(knownOb.evidence.filter(e=>e.role.includes('Order Block')).map(e=>e.openTime),
    [withFvgCandles[4].openTime], 'OB may not extend into a flagged older candle');


  // M8 clean sweep below P1 (103) at bar 8 (low=97, close=104 > 103) with only swept P3 vs fresh P3 above entry (104):
  // Ensure swept P3 (103.5 < 104 anyway, AND even if raised to 110 after bar 5 swept 110) and prior-MSS P3 are excluded!
  const sweepCandles = withFvgCandles.map((c, idx) =>
    idx === 5 ? bar(5, 95, 111, 94.5, 103) // bar 5 sweeps 110
      : idx === 7 ? bar(7, 105, 106, 103, 105.5) // earlier P1 contact
      : idx === 8 ? bar(8, 105.5, 106, 97, 104) : c,
  );
  const sweepStruct = {
    ...syntheticStruct,
    boxes: [], // avoid competing zone suppression on P1=103
    points: [
      syntheticStruct.points[0],
      syntheticStruct.points[1],
      { ...syntheticStruct.points[2], price: 110, rawPrice: 110 }, // swept at bar 5 (high=111 >= 110)!
      syntheticStruct.points[3], // fresh 120
    ],
  };
  const m8Sigs = evaluateSbtStudySignals({
    primaryTf: '15m',
    instrument: 'BTC',
    candles: sweepCandles,
    structuresByTf: { '15m': sweepStruct },
    settings: DEFAULT_LIVE_STUDY_SETTINGS,
  });
  const m8 = m8Sigs.find((s) => s.model === 'M8');
  assert.ok(m8, 'M8 sweep recovery should emit');
  assert.equal(m8.tp1, 120, 'M8 must target unswept P3 (120) and skip swept P3 (110)');

  // Now check opposing parent MSS between an older P3 (bar 3, confirmIdx 3) and current P2/trigger excludes that old-cycle P3 -> tp1 becomes NaN
  const mssBlockedStruct = {
    ...sweepStruct,
    points: [
      syntheticStruct.points[0],
      syntheticStruct.points[1],
      { ...syntheticStruct.points[3], id: 'p3-old-cycle', extremeIdx: 3, extremeTime: sweepCandles[3].openTime, confirmIdx: 3, confirmTime: sweepCandles[3].closeTime + 1 },
    ],
    events: [
      {
        id: 'opp-mss', kind: 'MSS' as const, scope: 'parent' as const, sourceTf: '15m' as const,
        direction: 'bearish' as const, label: 'MSS-', price: 94, time: sweepCandles[5].closeTime + 1, candleIdx: 5,
        rule: { ruleId: 'L04', lecture: 'L04', summary: 'Opposing MSS', kind: 'teacher-rule' as const }, evidence: [],
      },
    ],
  };
  const m8NoTarget = evaluateSbtStudySignals({
    primaryTf: '15m',
    instrument: 'BTC',
    candles: sweepCandles,
    structuresByTf: { '15m': mssBlockedStruct },
    settings: DEFAULT_LIVE_STUDY_SETTINGS,
  }).find((s) => s.model === 'M8');
  assert.ok(m8NoTarget);
  assert.equal(Number.isNaN(m8NoTarget.tp1), true, 'M8 must NOT target a P3 from before an opposing parent MSS');
});

