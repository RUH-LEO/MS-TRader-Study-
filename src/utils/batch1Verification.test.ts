import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_APPEARANCE } from '../components/chartAppearance';
import { renderChartMarks, type ChartHit } from '../components/chartMarkRenderer';
import { WhyMarkInspectorPanel } from '../components/LiveMarkingPanels';
import type {
  LiveCandle,
  LiveOverlayVisibility,
  LiveStudySettings,
  MotherCandleBox,
} from '../types/liveMarking';
import {
  DEFAULT_LIVE_STUDY_SETTINGS,
  evaluateMotherCandleStep,
  evaluateTimeframeStructure,
} from './structureEngine';
import {
  evaluateSbtStudySignals,
  evaluateSignalLifecycle,
  sliceCandlesForReplay,
} from './signalsAndOverlays';
import { aggregateCandlesUtc, mergeCandlesByOpenTime } from './timeframeAggregator';

const STEP_15M = 15 * 60 * 1000;
const STEP_1H = 60 * 60 * 1000;
const BASE_T = Date.UTC(2026, 11, 1, 0, 0, 0);

const BASE_OVERLAYS: LiveOverlayVisibility = {
  showParent123: true,
  showLocalAE: true,
  showQmlBoxes: true,
  showBreakerBoxes: true,
  showHistoricalBoxes: true,
  showBos: true,
  showMss: true,
  showSweepsAndFailedMss: true,
  showMotherCandles: true,
  showFibs: false,
  showSignals: false,
  showCrossTfOverlays: false,
  crossTfSources: ['1h', '4h', '1d'],
  step2CheckMode: false,
};

function makeBar(
  idx: number,
  open: number,
  high: number,
  low: number,
  close: number,
  isClosed = true,
  stepMs = STEP_15M,
  baseMs = BASE_T,
): LiveCandle {
  const openTime = baseMs + idx * stepMs;
  return {
    openTime,
    closeTime: openTime + stepMs - 1,
    open,
    high,
    low,
    close,
    volume: 100,
    trades: 1,
    isClosed,
  };
}

function mirrorBar220(c: LiveCandle): LiveCandle {
  return {
    ...c,
    open: 220 - c.open,
    high: 220 - c.low,
    low: 220 - c.high,
    close: 220 - c.close,
  };
}

function mirrorBarAt(c: LiveCandle, pivot: number): LiveCandle {
  return {
    ...c,
    open: pivot - c.open,
    high: pivot - c.low,
    low: pivot - c.high,
    close: pivot - c.close,
  };
}

const PINNED_BATCH1_SETTINGS: LiveStudySettings = {
  ...DEFAULT_LIVE_STUDY_SETTINGS,
  rtRuleMode: 'codebook-l03',
  wickFilterEnabled: false,
  equalBoundaryCounts: false,
  bInvalidates: false,
};

interface CanvasCallLog {
  fillRects: { x: number; y: number; w: number; h: number }[];
  strokeRects: { x: number; y: number; w: number; h: number }[];
  roundRects: { x: number; y: number; w: number; h: number; r: number }[];
  lines: { x1: number; y1: number; x2: number; y2: number; dash: number[]; color: string }[];
  arcs: { x: number; y: number; r: number }[];
  texts: { text: string; x: number; y: number }[];
}

function makeMockCtx(log: CanvasCallLog): CanvasRenderingContext2D {
  let pathOps: { kind: string; args: number[] }[] = [];
  let currentDash: number[] = [];
  let currentStroke = '';
  return {
    save() {},
    restore() {},
    setLineDash(d: number[]) {
      currentDash = [...d];
    },
    getLineDash() {
      return currentDash;
    },
    beginPath() {
      pathOps = [];
    },
    moveTo(x: number, y: number) {
      pathOps.push({ kind: 'moveTo', args: [x, y] });
    },
    lineTo(x: number, y: number) {
      pathOps.push({ kind: 'lineTo', args: [x, y] });
    },
    arc(x: number, y: number, r: number) {
      pathOps.push({ kind: 'arc', args: [x, y, r] });
    },
    roundRect(x: number, y: number, w: number, h: number, r: number) {
      pathOps.push({ kind: 'roundRect', args: [x, y, w, h, r] });
    },
    fillRect(x: number, y: number, w: number, h: number) {
      log.fillRects.push({ x, y, w, h });
    },
    strokeRect(x: number, y: number, w: number, h: number) {
      log.strokeRects.push({ x, y, w, h });
    },
    fill() {
      for (const op of pathOps) {
        if (op.kind === 'arc') {
          log.arcs.push({ x: op.args[0], y: op.args[1], r: op.args[2] });
        }
      }
    },
    stroke() {
      for (let i = 0; i < pathOps.length; i++) {
        const op = pathOps[i];
        if (op.kind === 'roundRect') {
          log.roundRects.push({
            x: op.args[0],
            y: op.args[1],
            w: op.args[2],
            h: op.args[3],
            r: op.args[4],
          });
        } else if (op.kind === 'moveTo' && pathOps[i + 1]?.kind === 'lineTo') {
          const next = pathOps[i + 1];
          log.lines.push({
            x1: op.args[0],
            y1: op.args[1],
            x2: next.args[0],
            y2: next.args[1],
            dash: [...currentDash],
            color: String(currentStroke),
          });
        }
      }
    },
    measureText(text: string) {
      return { width: text.length * 6.5 } as TextMetrics;
    },
    fillText(text: string, x: number, y: number) {
      log.texts.push({ text, x, y });
    },
    set strokeStyle(v: string) {
      currentStroke = v;
    },
    get strokeStyle() {
      return currentStroke;
    },
    fillStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
  } as unknown as CanvasRenderingContext2D;
}

function renderWindow(
  candles: readonly LiveCandle[],
  motherCandles: MotherCandleBox[],
  overlays: LiveOverlayVisibility = BASE_OVERLAYS,
): { hits: ChartHit[]; log: CanvasCallLog; slot: number; priceToY: (p: number) => number; timeToX: (t: number) => number } {
  const log: CanvasCallLog = {
    fillRects: [],
    strokeRects: [],
    roundRects: [],
    lines: [],
    arcs: [],
    texts: [],
  };
  const width = 900;
  const height = 420;
  const slot = width / Math.max(1, candles.length);
  const lo = Math.min(...candles.map((c) => c.low), ...motherCandles.map((m) => m.lowPrice)) - 2;
  const hi = Math.max(...candles.map((c) => c.high), ...motherCandles.map((m) => m.highPrice)) + 2;
  const priceToY = (p: number) => height - ((p - lo) / Math.max(1e-6, hi - lo)) * height;
  const timeToX = (time: number) => {
    const idx = candles.findIndex((c) => c.openTime <= time && c.closeTime >= time);
    if (idx >= 0) return (idx + 0.5) * slot;
    const step = candles[1] ? candles[1].openTime - candles[0].openTime : STEP_15M;
    return ((time - candles[0].openTime) / step + 0.5) * slot;
  };
  const hits = renderChartMarks({
    ctx: makeMockCtx(log),
    width,
    height,
    slot,
    candleWidth: Math.max(4, slot * 0.6),
    candles,
    appearance: DEFAULT_APPEARANCE,
    overlays,
    timeframe: '15m',
    structure: {
      feed: 'hyperliquid',
      instrument: 'BTC',
      timeBasis: 'provider-native',
      timeframe: '15m',
      candleCount: candles.length,
      closedCandleCount: candles.filter((c) => c.isClosed).length,
      parentDirection: 'bullish',
      activeParentP1: null,
      activeParentP2: null,
      activeParentP3: null,
      points: [],
      boxes: [],
      events: [],
      motherCandles,
      localWaves: [],
      autoFibs: [],
      counts: {
        confirmedParentPoints: 0,
        confirmedLocalPoints: 0,
        confirmedTotalPoints: 0,
        activeQml: 0,
        activeBreaker: 0,
        historicalBoxes: 0,
        bos: 0,
        mss: 0,
        choch: 0,
        failedMss: 0,
        sweeps: 0,
        aePoints: 0,
        handoffs: 0,
      },
      emptyReason: null,
    },
    imports: [],
    signals: [],
    importedPlans: [],
    selectedId: null,
    priceToY,
    timeToX,
    formatPrice: (p) => p.toFixed(1),
    drawCandles: () => {},
    fontOffset: 0,
  });
  return { hits, log, slot, priceToY, timeToX };
}

test('Batch 1 §1: Renderer draws outline, shaded open-to-far band, dashed near tip, decision dot, off-left clamp, and Parent Only / hide switches', () => {
  const redBars = [
    makeBar(0, 100, 111, 99, 110),
    makeBar(1, 110, 111, 106, 107), // Red mother: Om=110, tip=111, far=106
    makeBar(2, 107, 109, 105.5, 108), // Inside*
    makeBar(3, 108, 108.5, 105, 105.5), // Qualified close
  ];
  const greenBars = [
    makeBar(4, 118, 119, 108, 109),
    makeBar(5, 109, 114, 108, 113), // Green mother: Om=109, tip=108, far=114
    makeBar(6, 113, 113.5, 108.5, 110.5), // Unresolved (a): low < 109? make 108.5 < 109 & close >= 109
  ];
  const allBars = [...redBars, ...greenBars];
  const resRed = evaluateTimeframeStructure(redBars, '15m', PINNED_BATCH1_SETTINGS);
  const resGreen = evaluateTimeframeStructure(greenBars, '15m', PINNED_BATCH1_SETTINGS);
  const mRed = resRed.motherCandles.find((m) => m.status === 'qualified')!;
  const mGreen = resGreen.motherCandles.find((m) => m.status === 'unresolved')!;
  assert.ok(mRed && mGreen);
  assert.equal(mGreen.unresolvedSubcase, 'a');
  assert.equal(mGreen.unresolvedReadings?.length, 2);

  // Full window shows both qualified and unresolved with distinct badges & visual primitives
  const full = renderWindow(allBars, [mRed, mGreen]);
  assert.ok(full.log.texts.some((t) => t.text === 'MC · QUAL'));
  assert.ok(full.log.texts.some((t) => t.text === 'MC · UNRES (a)'));
  assert.ok(full.log.arcs.some((a) => Math.abs(a.r - 3.6) < 0.01), 'Decision close dots drawn');
  // Tip line is dashed ([5,3] rendered by line()) at highPrice (111) for red mother and lowPrice (108) for green mother
  const yRedTip = full.priceToY(mRed.highPrice);
  const yGreenTip = full.priceToY(mGreen.lowPrice);
  assert.ok(full.log.lines.some((l) => Math.abs(l.y1 - yRedTip) < 0.5 && l.dash.length > 0), 'Red tip line dashed');
  assert.ok(full.log.lines.some((l) => Math.abs(l.y1 - yGreenTip) < 0.5 && l.dash.length > 0), 'Green tip line dashed');
  // Both mother candle hitboxes and badges exist
  assert.ok(full.hits.some((h) => h.target?.kind === 'mother' && h.target.item.id === mRed.id));
  assert.ok(full.hits.some((h) => h.target?.kind === 'mother' && h.target.item.id === mGreen.id));

  // Off-left pan: slice out bars 0..1 so mRed's mother openTime < first, decision bar 3 still visible!
  // Outline MUST NOT jump onto bar 2; band MUST clamp to x=0 and stop at bar 3!
  const panned = renderWindow(allBars.slice(2), [mRed]);
  const mcBandLines = panned.log.lines.filter(
    (l) => Math.abs(l.y1 - panned.priceToY(mRed.openPrice)) < 0.5 || Math.abs(l.y1 - panned.priceToY(mRed.lowPrice)) < 0.5,
  );
  assert.ok(mcBandLines.some((l) => l.x1 === 0 && l.x2 > 0), 'Off-left band clamps to x=0');
  // No candle outline should be drawn at x=0 when mother openTime is off-screen
  const candleOutlineRects = panned.log.roundRects.filter((r) => r.h > 25);
  assert.equal(candleOutlineRects.length, 0, 'Mother candle outline does not move onto first visible bar when scrolled off-left');

  // Hide switch & Step 2 check mode hide mother candles cleanly
  const hiddenBySwitch = renderWindow(allBars, [mRed, mGreen], { ...BASE_OVERLAYS, showMotherCandles: false });
  assert.equal(hiddenBySwitch.hits.filter((h) => h.target?.kind === 'mother').length, 0);
  const hiddenByParentOnly = renderWindow(allBars, [mRed, mGreen], { ...BASE_OVERLAYS, step2CheckMode: true });
  assert.equal(hiddenByParentOnly.hits.filter((h) => h.target?.kind === 'mother').length, 0);

  // Inspector renders all required fields + both readings + provenance note
  const inspHtml = renderToStaticMarkup(
    createElement(WhyMarkInspectorPanel, {
      selectedMark: { kind: 'mother', item: mGreen },
      codebookRules: [],
      onClearSelection: () => {},
    }),
  );
  assert.match(inspHtml, /15m/);
  assert.match(inspHtml, /L03 case unresolved/);
  assert.match(inspHtml, /Open Reading/);
  assert.match(inspHtml, /Tip Reading/);
  assert.match(inspHtml, /Decision Candle \(UTC\)/);
  assert.match(inspHtml, /\[App wording — not a lecture rule\]/);
});

const examplesPath = process.env.MS_EXAMPLES_FIXTURE_PATH ?? resolve(process.cwd(), 'public/assets/aistudio/example-candles_40b637b5.json');
test('Batch 1 §2: 18 example candles from the private attachment', { skip: !existsSync(examplesPath) && 'Set MS_EXAMPLES_FIXTURE_PATH to run the examples' }, () => {
    const examplesJson = JSON.parse(readFileSync(examplesPath, 'utf8')) as {
      examples: {
        sheet: number;
        row: number;
        impulse: 'up' | 'down';
        labels: string[];
        ohlc: [number, number, number, number][];
        illustrated: string;
      }[];
    };
    assert.equal(examplesJson.examples.length, 18);

    for (const ex of examplesJson.examples) {
      if (!ex.labels[0].startsWith('Mother')) continue;
      const dir = ex.impulse === 'up' ? 'bullish' : 'bearish';
      const [mOhlc, insideOhlc, decOhlc] = ex.ohlc;
      const mBar = makeBar(0, ...mOhlc);
      const inBar = makeBar(1, ...insideOhlc);
      const decBar = makeBar(2, ...decOhlc);

      // Note Inside* candle is teaching-only (in Sheet 3, Inside* may have low < F without closing beyond F/T),
      // verify Inside* stays pending ('active') first, then Decision bar produces exact illustrated Decision 4 status.
      const stepInside = evaluateMotherCandleStep(mBar, inBar, dir, 'active', PINNED_BATCH1_SETTINGS);
      assert.equal(stepInside.status, 'active', `Sheet ${ex.sheet} row ${ex.row} (${ex.impulse}) inside* must remain pending`);

      const stepDec = evaluateMotherCandleStep(mBar, decBar, dir, stepInside.status, PINNED_BATCH1_SETTINGS);
      const expectedMap: Record<string, string> = {
        'MOTHER + INSIDE': 'qualified',
        QUALIFIED: 'qualified',
        PENDING: 'active',
        INVALID: 'cancelled',
        'UNRESOLVED (a)': 'unresolved',
        'UNRESOLVED (b)': 'unresolved',
      };
      assert.equal(
        stepDec.status,
        expectedMap[ex.illustrated],
        `Sheet ${ex.sheet} row ${ex.row} (${ex.impulse}) expected ${ex.illustrated}, got ${stepDec.status}`,
      );
      if (ex.illustrated === 'UNRESOLVED (a)') assert.equal(stepDec.subcase, 'a');
      if (ex.illustrated === 'UNRESOLVED (b)') assert.equal(stepDec.subcase, 'b');
    }
});

test('Batch 1 §2: exact Decision 4 boundaries, no revival, forming bar isolation & mirrors', () => {
  // Exact boundary checks & mirrors
  const redMother = makeBar(1, 110, 111, 106, 107);
  // Wick < 106 with close back inside (106.5) -> pending
  assert.equal(evaluateMotherCandleStep(redMother, makeBar(2, 107, 108, 104.5, 106.5), 'bullish', 'active', PINNED_BATCH1_SETTINGS).status, 'active');
  // Close exactly on far line (106) -> pending
  assert.equal(evaluateMotherCandleStep(redMother, makeBar(2, 107, 108, 105, 106), 'bullish', 'active', PINNED_BATCH1_SETTINGS).status, 'active');
  // High > 110 AND close < 106 on same bar -> case (a) wins!
  const aWins = evaluateMotherCandleStep(redMother, makeBar(2, 109, 111.5, 104, 105.5), 'bullish', 'active', PINNED_BATCH1_SETTINGS);
  assert.equal(aWins.status, 'unresolved');
  assert.equal(aWins.subcase, 'a');
  // bInvalidates=true invalidates (b) only and NEVER changes (a)
  const bInvSettings: LiveStudySettings = { ...PINNED_BATCH1_SETTINGS, bInvalidates: true };
  assert.equal(evaluateMotherCandleStep(redMother, makeBar(2, 108, 111, 107, 110.5), 'bullish', 'active', bInvSettings).status, 'cancelled');
  assert.equal(evaluateMotherCandleStep(redMother, makeBar(2, 109, 111.5, 104, 105.5), 'bullish', 'active', bInvSettings).status, 'unresolved');
  // Once unresolved, no auto-confirm/cancel; once invalid, later close < 106 cannot revive!
  assert.equal(evaluateMotherCandleStep(redMother, makeBar(3, 107, 108, 104, 104.5), 'bullish', 'unresolved', PINNED_BATCH1_SETTINGS).status, 'unresolved');
  assert.equal(evaluateMotherCandleStep(redMother, makeBar(3, 107, 108, 104, 104.5), 'bullish', 'cancelled', PINNED_BATCH1_SETTINGS).status, 'cancelled');

  // After invalidation, a fresh RT-2 with a new mother qualifies cleanly (avoiding RT-1/RT-3)
  const afterInvalidBars = [
    makeBar(0, 100, 110.5, 99.5, 110),
    redMother,
    makeBar(2, 109, 112.5, 108.5, 111.5), // Invalidates redMother (close > 111), sets new high 112.5
    makeBar(3, 111.5, 112, 108, 109), // Fresh red mother: Om=111.5, T=112, F=108
    makeBar(4, 109, 110, 107, 109.5), // Inside green bar -> pending
    makeBar(5, 109.5, 109.8, 106.5, 107.5), // Closes < 108 (F) while >= 107 (prior low) -> RT-2 qualifies!
  ];
  const afterInvalidRes = evaluateTimeframeStructure(afterInvalidBars, '15m', PINNED_BATCH1_SETTINGS);
  assert.equal(afterInvalidRes.motherCandles.find((m) => m.openTime === redMother.openTime)?.status, 'cancelled');
  assert.equal(afterInvalidRes.motherCandles.find((m) => m.openTime === afterInvalidBars[3].openTime)?.status, 'qualified');

  // Forming candle never confirms, cancels, or flips an unresolved mother; emits pending/conditional note only
  const formingTest = evaluateTimeframeStructure(
    [makeBar(0, 100, 110.5, 99.5, 110), redMother, makeBar(2, 107, 109, 104, 104.5, false)],
    '15m',
    PINNED_BATCH1_SETTINGS,
  );
  assert.equal(formingTest.counts.confirmedParentPoints, 0);
  const activeMc = formingTest.motherCandles.find((m) => m.openTime === redMother.openTime);
  assert.equal(activeMc?.status, 'active');
  assert.match(activeMc?.formingNote ?? '', /Conditional on unclosed forming bar/);

  const unresWithForming = evaluateTimeframeStructure(
    [
      makeBar(0, 100, 111, 99.5, 110),
      redMother,
      makeBar(2, 108, 110.5, 107, 109.5, true), // unresolved (a)
      makeBar(3, 109, 110, 104, 105, false), // forming bar below far line must never confirm/flip
    ],
    '15m',
    PINNED_BATCH1_SETTINGS,
  );
  assert.equal(unresWithForming.counts.confirmedParentPoints, 0);
  const unresMc = unresWithForming.motherCandles.find((m) => m.openTime === redMother.openTime);
  assert.equal(unresMc?.status, 'unresolved');
  assert.match(unresMc?.formingNote ?? '', /forming candle cannot flip/);

  // 220 - price mirror on boundaries
  const greenMother = mirrorBar220(redMother); // Om=110, tip=109, far=114
  assert.equal(evaluateMotherCandleStep(greenMother, mirrorBar220(makeBar(2, 107, 108, 105, 106)), 'bearish', 'active', PINNED_BATCH1_SETTINGS).status, 'active');
  const mAWins = evaluateMotherCandleStep(greenMother, mirrorBar220(makeBar(2, 109, 111.5, 104, 105.5)), 'bearish', 'active', PINNED_BATCH1_SETTINGS);
  assert.equal(mAWins.status, 'unresolved');
  assert.equal(mAWins.subcase, 'a');
});

const replayPath = process.env.MS_REPLAY_FIXTURE_PATH ?? resolve(process.cwd(), 'public/assets/aistudio/engine-replay-cases_cbf8de41.json');
test('Batch 1 §3: private engine replay cases', { skip: !existsSync(replayPath) && 'Set MS_REPLAY_FIXTURE_PATH to run replay cases' }, () => {
    const replayJson = JSON.parse(readFileSync(replayPath, 'utf8')) as {
      cases: {
        scenario: string;
        direction: 'up' | 'down';
        closed_bars_OHLC: [number, number, number, number][];
        mother_index_zero_based: number;
        unresolved_after_bar_count: number;
        final_bar_count: number;
        observed_same_mother: string;
        observed_confirmed_P1: number;
        rule: string;
      }[];
    };
    assert.equal(replayJson.cases.length, 4);

    for (const c of replayJson.cases) {
      const bars = c.closed_bars_OHLC.map((ohlc, idx) => makeBar(idx, ...ohlc));
      const mid = evaluateTimeframeStructure(bars.slice(0, c.unresolved_after_bar_count), '15m', PINNED_BATCH1_SETTINGS);
      const motherTime = bars[c.mother_index_zero_based].openTime;
      const mcMid = mid.motherCandles.find((m) => m.openTime === motherTime);
      assert.equal(mcMid?.status, c.observed_same_mother);
      assert.equal(mid.counts.confirmedParentPoints, 0);

      const end = evaluateTimeframeStructure(bars.slice(0, c.final_bar_count), '15m', PINNED_BATCH1_SETTINGS);
      const mcEnd = end.motherCandles.find((m) => m.openTime === motherTime);
      // Original mother MUST stay unresolved and never get relabeled 'qualified'
      assert.equal(mcEnd?.status, c.observed_same_mother);
      const p1 = end.points.find((p) => p.scope === 'parent' && p.pointKey === '1' && p.status === 'confirmed');
      assert.ok(p1, `${c.scenario} ${c.direction} confirms P1`);
      assert.equal(p1.price, c.observed_confirmed_P1);
      assert.equal(p1.rule.ruleId, c.rule);
    }
});

test('Batch 1 §3: T2-04(e) predicate vs production tracker and Fixture A mirror', () => {
  // T2-04(e) check: Mother O110/H111/L106/C107 + Decision O109/H111.5/L104/C105.5
  const impulse = makeBar(0, 100, 110.5, 99.5, 110);
  const motherE = makeBar(1, 110, 111, 106, 107);
  const decE = makeBar(2, 109, 111.5, 104, 105.5);
  // Predicate 1: consecutive red pair satisfies RT-1 close predicate (105.5 < 106)
  assert.equal(decE.close < decE.open && motherE.close < motherE.open && decE.close < motherE.low, true);
  // Predicate 2: standalone RT-2 evaluation returns unresolved (a)
  const stepE = evaluateMotherCandleStep(motherE, decE, 'bullish', 'active', PINNED_BATCH1_SETTINGS);
  assert.equal(stepE.status, 'unresolved');
  assert.equal(stepE.subcase, 'a');
  // Production chart tracker: RT-1 (L03-R03) confirms P1=111.5 on bar 2, so motherE does not emit as RT-2 mother box
  const prodE = evaluateTimeframeStructure([impulse, motherE, decE], '15m', PINNED_BATCH1_SETTINGS);
  const p1E = prodE.points.find((p) => p.scope === 'parent' && p.pointKey === '1');
  assert.equal(p1E?.rule.ruleId, 'L03-R03');
  assert.equal(p1E?.price, 111.5);
  assert.equal(prodE.motherCandles.some((m) => m.openTime === motherE.openTime && m.status === 'qualified'), false);

  // Fixture A bearish mirror (220 - price): check P1 = 220 - 110 = 110 (OFF) vs 220 - 109 = 111 (ON)
  const fixtureACandles = [
    makeBar(0, 100, 102, 99, 101.5),
    makeBar(1, 101.5, 103, 101, 102.5),
    makeBar(2, 102.5, 105, 102, 104.5),
    makeBar(3, 104.5, 107, 104, 106.5),
    makeBar(4, 106.5, 108, 105.5, 107.5),
    makeBar(5, 107.5, 110, 105, 108),
    makeBar(6, 108, 109, 105.5, 106),
    makeBar(7, 106, 107, 103, 104),
  ];
  const mirrFixA = fixtureACandles.map(mirrorBar220);
  const mirrOff = evaluateTimeframeStructure(mirrFixA, '15m', { ...PINNED_BATCH1_SETTINGS, wickFilterEnabled: false });
  const mirrOn = evaluateTimeframeStructure(mirrFixA, '15m', { ...PINNED_BATCH1_SETTINGS, wickFilterEnabled: true });
  assert.equal(mirrOff.points.find((p) => p.pointKey === '1')?.price, 110);
  assert.equal(mirrOn.points.find((p) => p.pointKey === '1')?.price, 111);
});

test('Batch 1 / Zeela 1h BTC regression cases (cutoff 2026-12-10T22:00Z) + symmetric mirrors', (t) => {
  const zeelaPath = process.env.MS_H1_FIXTURE_PATH ?? resolve(process.cwd(), 'public/assets/aistudio/zeela-BTC-HL-1h-at-20261210T2200Z_1d6eb0f0.json');
  if (!existsSync(zeelaPath)) {
    t.skip('Optional attachment zeela-BTC-HL-1h-at-20261210T2200Z_1d6eb0f0.json removed from public/assets');
    return;
  }
  const zeelaJson = JSON.parse(readFileSync(zeelaPath, 'utf8')) as {
    candles: {
      openTimeMs: number;
      closeTimeMs: number;
      open: number;
      high: number;
      low: number;
      close: number;
      volume: number;
      isForming: boolean;
    }[];
  };
  const cutoffMs = Date.parse('2026-12-10T22:00:00.000Z');
  const bars: LiveCandle[] = zeelaJson.candles
    .filter((c) => !c.isForming && c.closeTimeMs <= cutoffMs)
    .map((c) => ({
      openTime: c.openTimeMs,
      closeTime: c.closeTimeMs - 1,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: c.volume,
      trades: 1,
      isClosed: true,
    }));
  assert.equal(bars.length, 486);

  const prefixAt = (closeIso: string) => {
    const t = Date.parse(closeIso);
    return evaluateTimeframeStructure(
      bars.filter((b) => b.closeTime + 1 <= t),
      '1h',
      DEFAULT_LIVE_STUDY_SETTINGS,
    );
  };

  // Case 1: 9 Dec 19:00 red (O:50896 H:50897 L:49025 C:49901) vs 18:00 green (L:50675).
  // L03 OR-rule precedence confirms Parent P3=51,039 at 20:00Z via L03-R06 (RT-3), so no RT-2 mother is emitted on 19:00;
  // standalone evaluateMotherCandleStep preserves pending -> qualified behavior at 10 Dec 02:00Z.
  const atDec9_20Z = prefixAt('2026-12-09T20:00:00.000Z');
  const p3 = atDec9_20Z.points.find((p) => p.scope === 'parent' && p.pointKey === '3' && p.extremeTime === Date.parse('2026-12-09T18:00:00.000Z'));
  assert.ok(p3);
  assert.equal(p3.price, 51039);
  assert.equal(p3.rule.ruleId, 'L03-R06');
  assert.equal(atDec9_20Z.motherCandles.some((m) => m.openTime === Date.parse('2026-12-09T19:00:00.000Z')), false);

  const dec9_19 = bars.find((b) => b.openTime === Date.parse('2026-12-09T19:00:00.000Z'))!;
  const dec10_00 = bars.find((b) => b.openTime === Date.parse('2026-12-10T00:00:00.000Z'))!;
  const dec10_01 = bars.find((b) => b.openTime === Date.parse('2026-12-10T01:00:00.000Z'))!;
  assert.equal(evaluateMotherCandleStep(dec9_19, dec10_00, 'bullish', 'active', DEFAULT_LIVE_STUDY_SETTINGS).status, 'active');
  assert.equal(evaluateMotherCandleStep(dec9_19, dec10_01, 'bullish', 'active', DEFAULT_LIVE_STUDY_SETTINGS).status, 'qualified');

  // Case 2: 10 Dec 00:00 & 01:00 print new low < 49,025; 02:00 green opens green mother and turns unresolved(a) at 04:00Z
  const atDec10_04Z = prefixAt('2026-12-10T04:00:00.000Z');
  const mcDec10_02 = atDec10_04Z.motherCandles.find((m) => m.openTime === Date.parse('2026-12-10T02:00:00.000Z'));
  assert.equal(mcDec10_02?.status, 'unresolved');
  assert.equal(mcDec10_02?.unresolvedSubcase, 'a');
  assert.equal(atDec10_04Z.motherCandles.some((m) => m.openTime === Date.parse('2026-12-10T01:00:00.000Z')), false);
  assert.equal(atDec10_04Z.points.filter((p) => p.scope === 'parent' && p.extremeTime === Date.parse('2026-12-10T02:00:00.000Z')).length, 0);

  // Case 3: 10 Dec 09:00..11:00 -> Wave A = 47,478 confirmed at 12:00Z via 11:00 L03-R03 (two-candle), no extra parent swing or 10:00/11:00 mother
  const atDec10_12Z = prefixAt('2026-12-10T12:00:00.000Z');
  const waveA = atDec10_12Z.points.find((p) => p.scope === 'local' && p.pointKey === 'A' && p.extremeTime === Date.parse('2026-12-10T09:00:00.000Z'));
  assert.ok(waveA);
  assert.equal(waveA.price, 47478);
  assert.equal(waveA.confirmTime, Date.parse('2026-12-10T12:00:00.000Z'));
  assert.equal(atDec10_12Z.motherCandles.some((m) => m.openTime === Date.parse('2026-12-10T10:00:00.000Z') || m.openTime === Date.parse('2026-12-10T11:00:00.000Z')), false);

  // Case 4: 10 Dec 16:00 green (O:47215 H:47730 L:47157 C:47561) opens green mother at 17:00Z,
  // stays pending at 18:00Z..21:00Z (despite 17:00 H=47731 > 47730 wick), and turns unresolved(a) at 22:00Z on 21:00 (L:47176 < 47215, C:47342 >= 47215)
  const dec10_16T = Date.parse('2026-12-10T16:00:00.000Z');
  for (const iso of ['2026-12-10T17:00:00.000Z', '2026-12-10T18:00:00.000Z', '2026-12-10T21:00:00.000Z']) {
    const snap = prefixAt(iso);
    const mc = snap.motherCandles.find((m) => m.openTime === dec10_16T);
    assert.equal(mc?.status, 'active', `10 Dec 16:00 green mother must remain pending ('active') at ${iso}`);
  }
  const atDec10_22Z = prefixAt('2026-12-10T22:00:00.000Z');
  const mc16 = atDec10_22Z.motherCandles.find((m) => m.openTime === dec10_16T);
  assert.ok(mc16);
  assert.equal(mc16.status, 'unresolved');
  assert.equal(mc16.unresolvedSubcase, 'a');
  assert.equal(mc16.decisionCandleTime, Date.parse('2026-12-10T21:00:00.000Z'));
  assert.equal(mc16.decisionClosePrice, 47342);
  assert.equal(mc16.resolvedAt, Date.parse('2026-12-10T22:00:00.000Z'));
  assert.equal(mc16.unresolvedReadings?.length, 2);
  assert.equal(atDec10_22Z.motherCandles.some((m) => m.openTime === Date.parse('2026-12-10T19:00:00.000Z')), false);

  // Symmetric mirror check (100000 - price) verifies identical Case 4 red mother behavior
  const mirroredRes = evaluateTimeframeStructure(bars.map((b) => mirrorBarAt(b, 100000)), '1h', DEFAULT_LIVE_STUDY_SETTINGS);
  const mc16Mirror = mirroredRes.motherCandles.find((m) => m.openTime === dec10_16T);
  assert.equal(mc16Mirror?.direction, 'bullish');
  assert.equal(mc16Mirror?.status, 'unresolved');
  assert.equal(mc16Mirror?.unresolvedSubcase, 'a');
});

test('Batch 1 §4: Incomplete candle replay (:00 + :14, partial LTF in HTF, mid-period 1w/1M, post-gap valid bar, forming mask)', () => {
  const MIN = 60_000;
  const start1000 = Date.UTC(2026, 11, 10, 10, 0, 0, 0);

  // Prefix: 6 complete 15m bars establishing bullish P1=110 (bar 1), P2=103 (bar 2), BOS P3?=115 (bar 3), red mother on bar 4 (Om=114, H=115, L=110, C=111), inside green bar 5 (pending mother)
  const prefix15m: LiveCandle[] = [
    makeBar(0, 100, 108, 99, 107, true, STEP_15M, start1000 - 6 * STEP_15M),
    makeBar(1, 107, 110, 106, 109, true, STEP_15M, start1000 - 6 * STEP_15M),
    makeBar(2, 109, 109.5, 103, 104, true, STEP_15M, start1000 - 6 * STEP_15M),
    makeBar(3, 104, 115, 103.5, 114, true, STEP_15M, start1000 - 6 * STEP_15M), // confirms P1=110, P2=103, BOS
    makeBar(4, 114, 115, 110, 111, true, STEP_15M, start1000 - 6 * STEP_15M), // red mother
    makeBar(5, 111, 113, 108, 112, true, STEP_15M, start1000 - 6 * STEP_15M), // inside green bar (wick < far=110, close=112 inside) -> mother stays active
  ];

  // Build 15m bucket at 10:00 from ONLY minutes :00 and :14 that drop sharply below P2=103 & mother far=110
  const m00: LiveCandle = {
    openTime: start1000,
    closeTime: start1000 + MIN - 1,
    open: 112,
    high: 112.5,
    low: 109.5,
    close: 110.2,
    volume: 10,
    trades: 2,
    isClosed: true,
  };
  const m14: LiveCandle = {
    openTime: start1000 + 14 * MIN,
    closeTime: start1000 + 15 * MIN - 1,
    open: 110.2,
    high: 110.5,
    low: 108.5,
    close: 109, // < far=110 (would confirm red mother if promoted to closed), yet >= prev.low=108 so RT-2 fires cleanly
    volume: 15,
    trades: 3,
    isClosed: true,
  };

  const nominalCloseCutoff = start1000 + STEP_15M + 60 * MIN; // well past 10:15:00Z!
  const partial15m = aggregateCandlesUtc([m00, m14], '15m', '1m', nominalCloseCutoff);
  assert.equal(partial15m.length, 1);
  assert.equal(partial15m[0].isClosed, false);
  assert.equal(partial15m[0].isPartial, true);

  // Replay beyond nominal close MUST NEVER promote the incomplete 15m bar to closed
  const seriesWithPartial = mergeCandlesByOpenTime(prefix15m, partial15m, nominalCloseCutoff);
  const replayedPartial = sliceCandlesForReplay(seriesWithPartial, nominalCloseCutoff, false);
  const partialReplayBar = replayedPartial[replayedPartial.length - 1];
  assert.equal(partialReplayBar.isClosed, false);
  assert.equal(partialReplayBar.isPartial, true);

  const basePrefixStruct = evaluateTimeframeStructure(prefix15m, '15m', PINNED_BATCH1_SETTINGS);
  const withPartialStruct = evaluateTimeframeStructure(replayedPartial, '15m', PINNED_BATCH1_SETTINGS);
  // Zero new confirmations (mother, P3, BOS, MSS) from partial 15m bucket
  assert.equal(withPartialStruct.counts.confirmedParentPoints, basePrefixStruct.counts.confirmedParentPoints);
  assert.equal(withPartialStruct.events.length, basePrefixStruct.events.length);
  assert.equal(
    withPartialStruct.motherCandles.find((m) => m.openTime === prefix15m[4].openTime)?.status,
    'active',
  );

  const partialSignals = evaluateSbtStudySignals({
    primaryTf: '15m',
    candles: replayedPartial,
    structuresByTf: { '15m': withPartialStruct },
    settings: PINNED_BATCH1_SETTINGS,
  });
  // Synthetic touch/next-open signal must neither trigger nor fill/stop on the partial 10:00 bar
  const testSig = {
    id: 'test-partial-m1',
    model: 'M1' as const,
    modelTitle: 'M1 test',
    direction: 'long' as const,
    timeframe: '15m' as const,
    htfContextTf: '4h' as const,
    time: start1000,
    candleIdx: 6,
    triggerCandleTime: prefix15m[5].openTime,
    triggerConfirmedAt: prefix15m[5].closeTime + 1,
    entryTiming: 'next-open' as const,
    entryPrice: NaN,
    entryZone: [108, 111] as [number, number],
    stopLoss: 109.5,
    tp1: 120,
    tp1Label: 'TP1',
    tp2: NaN,
    tp2Label: 'TP2',
    riskReward: null,
    planStatus: 'watch' as const,
    newsCaution: false,
    rule: { ruleId: 'SBT-M1', lecture: 'L06', summary: '', kind: 'draft' as const },
    evidence: [],
    notes: 'partial replay check',
  };
  assert.equal(
    evaluateSignalLifecycle(testSig, replayedPartial, nominalCloseCutoff).state,
    'waiting-next-open',
  );
  assert.equal(
    partialSignals.some((s) => s.triggerCandleTime === start1000),
    false,
    'Partial :00+:14 candle must never trigger M1-M8 study signals',
  );

  // Positive control: complete 15 one-minute bars (:00..:14) DO close and confirm mother + P3 + simulated fill cleanly
  const full15Bars: LiveCandle[] = Array.from({ length: 15 }, (_, k) => ({
    openTime: start1000 + k * MIN,
    closeTime: start1000 + (k + 1) * MIN - 1,
    open: k === 0 ? 112 : 110.5 - k * 0.1,
    high: k === 0 ? 112.5 : 111 - k * 0.1,
    low: k === 14 ? 108.5 : 109.5 - k * 0.05,
    close: k === 14 ? 109 : 110 - k * 0.05,
    volume: 10,
    trades: 2,
    isClosed: true,
  }));
  const complete15m = aggregateCandlesUtc(full15Bars, '15m', '1m', nominalCloseCutoff);
  assert.equal(complete15m[0].isClosed, true);
  assert.equal(complete15m[0].isPartial, false);
  const replayedComplete = sliceCandlesForReplay([...prefix15m, ...complete15m], nominalCloseCutoff, false);
  assert.equal(replayedComplete[replayedComplete.length - 1].isClosed, true);
  const completeStruct = evaluateTimeframeStructure(replayedComplete, '15m', PINNED_BATCH1_SETTINGS);
  assert.ok(completeStruct.counts.confirmedParentPoints > basePrefixStruct.counts.confirmedParentPoints);
  assert.equal(
    completeStruct.motherCandles.find((m) => m.openTime === prefix15m[4].openTime)?.status,
    'qualified',
  );
  assert.equal(
    evaluateSignalLifecycle({ ...testSig, entryPrice: 112 }, replayedComplete, nominalCloseCutoff).state,
    'stopped',
  );

  // Structure break (BOS) + model trigger gating: :00+:14 closing > P3=115 produces ZERO BOS & ZERO trigger, while complete 15m produces BOS
  const bosPartial15m = aggregateCandlesUtc(
    [
      { ...m00, open: 108, high: 111, low: 107, close: 110 },
      { ...m14, open: 110, high: 118, low: 109, close: 117 },
    ],
    '15m',
    '1m',
    nominalCloseCutoff,
  );
  const bosPartialStruct = evaluateTimeframeStructure(
    sliceCandlesForReplay([...prefix15m, ...bosPartial15m], nominalCloseCutoff, false),
    '15m',
    PINNED_BATCH1_SETTINGS,
  );
  assert.equal(bosPartialStruct.events.length, basePrefixStruct.events.length);
  const bosFull15Bars: LiveCandle[] = Array.from({ length: 15 }, (_, k) => ({
    openTime: start1000 + k * MIN,
    closeTime: start1000 + (k + 1) * MIN - 1,
    open: 108 + k * 0.6,
    high: k === 14 ? 118 : 109 + k * 0.6,
    low: 107,
    close: k === 14 ? 117 : 108.5 + k * 0.6,
    volume: 10,
    trades: 2,
    isClosed: true,
  }));
  const bosComplete15m = aggregateCandlesUtc(bosFull15Bars, '15m', '1m', nominalCloseCutoff);
  const preBosConfirmed = [
    ...prefix15m.slice(0, 5),
    makeBar(5, 111, 111.2, 107, 108, true, STEP_15M, start1000 - 6 * STEP_15M), // 2nd red closes < 110 -> confirms P3=115
  ];
  const preBosStruct = evaluateTimeframeStructure(preBosConfirmed, '15m', PINNED_BATCH1_SETTINGS);
  const bosAfterPartial = evaluateTimeframeStructure(
    sliceCandlesForReplay([...preBosConfirmed, ...bosPartial15m], nominalCloseCutoff, false),
    '15m',
    PINNED_BATCH1_SETTINGS,
  );
  assert.equal(bosAfterPartial.counts.bos, preBosStruct.counts.bos, 'Partial :00+:14 never emits BOS');
  const bosAfterComplete = evaluateTimeframeStructure(
    sliceCandlesForReplay([...preBosConfirmed, ...bosComplete15m], nominalCloseCutoff, false),
    '15m',
    PINNED_BATCH1_SETTINGS,
  );
  assert.equal(bosAfterComplete.counts.bos, preBosStruct.counts.bos + 1, 'Complete 15m positive control emits BOS');

  // Partial LTF candle inside HTF bucket (15m partial :00+:14 inside 1h bucket) keeps 1h partial & non-closed!
  const bar15_15 = makeBar(1, 108, 109, 106, 107, true, STEP_15M, start1000);
  const bar15_30 = makeBar(2, 107, 108, 105, 106, true, STEP_15M, start1000);
  const bar15_45 = makeBar(3, 106, 107, 104, 105, true, STEP_15M, start1000);
  const h1FromPartialLtf = aggregateCandlesUtc(
    [partial15m[0], bar15_15, bar15_30, bar15_45],
    '1h',
    '15m',
    start1000 + 2 * STEP_1H,
  );
  assert.equal(h1FromPartialLtf.length, 1);
  assert.equal(h1FromPartialLtf[0].isClosed, false);
  assert.equal(h1FromPartialLtf[0].isPartial, true);
  assert.equal(
    mergeCandlesByOpenTime([], h1FromPartialLtf, start1000 + 3 * STEP_1H)[0].isClosed,
    false,
  );

  // First weekly bucket whose history starts mid-week (Wed Dec 9..Sun Dec 13) stays partial/non-closed; next full week closes cleanly
  const dayMs = 24 * STEP_1H;
  const wedDec09 = Date.UTC(2026, 11, 9, 0, 0, 0, 0);
  const midWeekDaily: LiveCandle[] = Array.from({ length: 12 }, (_, d) => ({
    openTime: wedDec09 + d * dayMs,
    closeTime: wedDec09 + (d + 1) * dayMs - 1,
    open: 100 + d,
    high: 105 + d,
    low: 98 + d,
    close: 102 + d,
    volume: 10,
    trades: 5,
    isClosed: true,
  }));
  const weeklyRes = aggregateCandlesUtc(midWeekDaily, '1w', '1d', Date.UTC(2026, 11, 25));
  assert.equal(weeklyRes[0].isPartial, true);
  assert.equal(weeklyRes[0].isClosed, false);
  assert.equal(weeklyRes[1].isPartial, false);
  assert.equal(weeklyRes[1].isClosed, true);

  // Complete candle following an earlier gap can still be valid (`isClosed: true`, `isPartial: false`, `hasGap: true`)
  const gapThenValid15m: LiveCandle[] = [
    makeBar(0, 100, 102, 99, 101, true, STEP_15M, start1000),
    // skip 10:15 (gap!)
    makeBar(2, 102, 104, 101, 103, true, STEP_15M, start1000),
    makeBar(3, 103, 106, 102, 105, true, STEP_15M, start1000),
  ];
  const mergedWithGap = mergeCandlesByOpenTime([], gapThenValid15m, start1000 + 5 * STEP_15M);
  assert.equal(mergedWithGap[1].hasGap, true);
  assert.equal(mergedWithGap[1].isPartial ?? false, false);
  assert.equal(mergedWithGap[1].isClosed, true);
  const h1PostGap = aggregateCandlesUtc(
    [
      makeBar(0, 100, 102, 99, 101, true, STEP_15M, start1000),
      // entire 10:15..11:59 skipped; full 12:00..12:59 present
      ...Array.from({ length: 4 }, (_, q) =>
        makeBar(q, 105 + q, 108 + q, 104 + q, 107 + q, true, STEP_15M, start1000 + 2 * STEP_1H),
      ),
    ],
    '1h',
    '15m',
    start1000 + 4 * STEP_1H,
  );
  const completePostGap1h = h1PostGap[h1PostGap.length - 1];
  assert.equal(completePostGap1h.hasGap, true);
  assert.equal(completePostGap1h.isPartial, false);
  assert.equal(completePostGap1h.isClosed, true);

  // Forming candle sliced mid-bar in replay must never expose eventual H/L/C early
  const futureHtfBar: LiveCandle = {
    openTime: start1000,
    closeTime: start1000 + 4 * STEP_1H - 1,
    open: 50_000,
    high: 59_999,
    low: 41_111,
    close: 58_500,
    volume: 999,
    trades: 200,
    isClosed: true,
  };
  const midBarReplay = sliceCandlesForReplay([futureHtfBar], start1000 + STEP_1H, true);
  assert.equal(midBarReplay.length, 1);
  assert.equal(midBarReplay[0].isClosed, false);
  assert.equal(midBarReplay[0].high, 50_000);
  assert.equal(midBarReplay[0].low, 50_000);
  assert.equal(midBarReplay[0].close, 50_000);
});
