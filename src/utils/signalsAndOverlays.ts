import type {
  CandleEvidence,
  CrossTfOverlayItem,
  LiveCandle,
  LiveStudySettings,
  LiveTimeframe,
  StructureBoxZone,
  StructureDirection,
  StudyTradeSignal,
  TimeframeStructureResult,
} from '../types/liveMarking';

function toEv(role: string, c: LiveCandle): CandleEvidence {
  return {
    role,
    openTime: c.openTime,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
    isClosed: c.isClosed,
  };
}

/**
 * Slices candles safely for Replay mode up to `replayCutoffMs`:
 * - Only bars whose `closeTime <= replayCutoffMs` are treated as closed in Replay,
 *   eliminating any future-candle or unclosed-HTF lookahead leakage.
 * - For the primary chart TF, the bar containing `replayCutoffMs` may optionally be visible
 *   with `isClosed: false` if `replayCutoffMs >= openTime`, otherwise strictly closed bars only.
 */
export function sliceCandlesForReplay(
  candles: readonly LiveCandle[],
  replayCutoffMs: number,
  allowFormingAtCutoff: boolean = false,
): LiveCandle[] {
  const out: LiveCandle[] = [];
  for (const c of candles) {
    if (c.closeTime <= replayCutoffMs) {
      out.push({ ...c, isClosed: true });
    } else if (allowFormingAtCutoff && c.openTime <= replayCutoffMs) {
      out.push({ ...c, isClosed: false });
    }
  }
  return out;
}

/**
 * Collects source-tagged overlays from enabled cross-TF structures onto the receiving chart
 * without modifying the receiving chart's own Parent/Local structure.
 */
export function buildCrossTfOverlays(
  primaryTf: LiveTimeframe,
  structuresByTf: Partial<Record<LiveTimeframe, TimeframeStructureResult>>,
  enabledSources: readonly LiveTimeframe[],
  includeHistoricalBoxes: boolean = false,
): CrossTfOverlayItem[] {
  const overlays: CrossTfOverlayItem[] = [];

  for (const srcTf of enabledSources) {
    if (srcTf === primaryTf) continue;
    const res = structuresByTf[srcTf];
    if (!res) continue;

    // 1. Active / tested (and optionally historical) boxes tagged with [srcTf]
    const relevantBoxes = res.boxes
      .filter((b) => includeHistoricalBoxes || b.status !== 'historical')
      .slice(-6);

    for (const box of relevantBoxes) {
      overlays.push({
        id: `XTF-BOX-${box.id}`,
        sourceTf: srcTf,
        category: 'box',
        label: `[${srcTf}] ${box.kind} ${box.sourcePointLabel}`,
        time: box.sourceCandleTime,
        endTime: box.endTime,
        top: box.top,
        bottom: box.bottom,
        direction: box.direction,
        status: box.status,
        rule: box.rule,
        evidence: box.evidence,
      });
    }

    // 2. Recent confirmed BOS / MSS / HANDOFF events tagged with [srcTf]
    const recentEvents = res.events
      .filter(
        (e) =>
          e.kind === 'MSS' ||
          e.kind === 'BOS' ||
          e.kind === 'HANDOFF',
      )
      .slice(-5);

    for (const evt of recentEvents) {
      overlays.push({
        id: `XTF-EVT-${evt.id}`,
        sourceTf: srcTf,
        category: 'event',
        label: `[${srcTf}] ${evt.label}`,
        time: evt.time,
        price: evt.price,
        direction: evt.direction,
        status: 'confirmed',
        rule: evt.rule,
        evidence: evt.evidence,
      });
    }

    // 3. Key recent parent points (latest 1, 2, 3 / 3.1)
    const recentParentPts = res.points
      .filter((p) => p.scope === 'parent' && p.status === 'confirmed')
      .slice(-4);
    for (const pt of recentParentPts) {
      overlays.push({
        id: `XTF-PT-${pt.id}`,
        sourceTf: srcTf,
        category: 'point',
        label: `[${srcTf}] P${pt.label}`,
        time: pt.extremeTime,
        price: pt.price,
        direction: pt.direction,
        status: pt.status,
        rule: pt.rule,
        evidence: pt.evidence,
      });
    }
  }

  return overlays;
}

export interface Model6HtfContext {
  htfTf: LiveTimeframe;
  direction: StructureDirection | 'neutral';
  summary: string;
  keyQmlPrice: number | null;
  keyBreakerPrice: number | null;
  h4CancelRuleLabel: string;
}

export function evaluateModel6Context(
  structuresByTf: Partial<Record<LiveTimeframe, TimeframeStructureResult>>,
  settings: LiveStudySettings,
): Model6HtfContext {
  const h4 = structuresByTf['4h'];
  const h1 = structuresByTf['1h'];
  const driver =
    h4 && h4.parentDirection !== 'neutral'
      ? { tf: '4h' as LiveTimeframe, res: h4 }
      : h1 && h1.parentDirection !== 'neutral'
        ? { tf: '1h' as LiveTimeframe, res: h1 }
        : { tf: '4h' as LiveTimeframe, res: h4 ?? h1 };

  const activeQml = driver.res?.boxes
    .filter((b) => b.kind === 'QML' && b.status !== 'historical')
    .slice(-1)[0];
  const activeBrk = driver.res?.boxes
    .filter((b) => b.kind === 'BRK' && b.status !== 'historical')
    .slice(-1)[0];

  const dir = driver.res?.parentDirection ?? 'neutral';
  const h4CancelRuleLabel =
    settings.htfCancelCloses === 1
      ? 'Cancel HTF bias on 1 H4 close (study setting default – unresolved)'
      : 'Cancel HTF bias on 2 H4 closes (study setting – unresolved)';

  return {
    htfTf: driver.tf,
    direction: dir,
    keyQmlPrice: activeQml ? (activeQml.top + activeQml.bottom) / 2 : null,
    keyBreakerPrice: activeBrk ? (activeBrk.top + activeBrk.bottom) / 2 : null,
    h4CancelRuleLabel,
    summary:
      dir === 'neutral'
        ? `Model 6 (Context Only): Awaiting ${driver.tf} confirmed 1-2-3 structure. ${h4CancelRuleLabel}.`
        : `Model 6 (Context Only · No Entry Signal): ${driver.tf} parent bias is ${dir.toUpperCase()}${
            activeQml
              ? ` · active QML ${activeQml.bottom.toFixed(2)}–${activeQml.top.toFixed(2)}`
              : ''
          }${
            activeBrk
              ? ` · Breaker ${activeBrk.bottom.toFixed(2)}–${activeBrk.top.toFixed(2)}`
              : ''
          }.`,
  };
}

function isInNewsWindow(
  candleOpenMs: number,
  newsTimestampsMs: readonly number[],
  cooldownMinutes: number,
): boolean {
  if (newsTimestampsMs.length === 0) return false;
  const halfWindow = cooldownMinutes * 60_000;
  return newsTimestampsMs.some((t) => Math.abs(candleOpenMs - t) <= halfWindow);
}

function buildTradeTargets(params: {
  direction: 'long' | 'short';
  entry: number;
  stopLoss: number;
  primaryStruct: TimeframeStructureResult;
  h1Struct?: TimeframeStructureResult;
  h4Struct?: TimeframeStructureResult;
  settings: LiveStudySettings;
}): {
  tp1: number;
  tp1Label: string;
  tp2: number;
  tp2Label: string;
  rr: number;
} {
  const { direction, entry, stopLoss, primaryStruct, h1Struct, h4Struct, settings } =
    params;
  const risk = Math.max(entry * 0.001, Math.abs(entry - stopLoss));

  let tp1 =
    direction === 'long' ? entry + risk * 2 : entry - risk * 2;
  let tp1Label = '1:2 Structural R:R (L02)';

  if (
    settings.firstTpRule === 'h4-p3' &&
    h4Struct?.activeParentP3 &&
    ((direction === 'long' && h4Struct.activeParentP3 > entry) ||
      (direction === 'short' && h4Struct.activeParentP3 < entry))
  ) {
    tp1 = h4Struct.activeParentP3;
    tp1Label = 'H4 P3 (L10 default)';
  } else if (
    settings.firstTpRule === 'h1-area' &&
    h1Struct &&
    h1Struct.boxes.length > 0
  ) {
    const oppBox = h1Struct.boxes.find(
      (b) =>
        b.status !== 'historical' &&
        ((direction === 'long' && b.bottom > entry) ||
          (direction === 'short' && b.top < entry)),
    );
    if (oppBox) {
      tp1 = direction === 'long' ? oppBox.bottom : oppBox.top;
      tp1Label = 'H1 Opposing Area (study setting)';
    }
  } else if (
    primaryStruct.activeParentP3 &&
    ((direction === 'long' && primaryStruct.activeParentP3 > entry + risk * 0.5) ||
      (direction === 'short' && primaryStruct.activeParentP3 < entry - risk * 0.5))
  ) {
    tp1 = primaryStruct.activeParentP3;
    tp1Label = 'Parent P3 External Liquidity';
  }

  const tp2 =
    direction === 'long'
      ? entry + Math.max(risk * 3, Math.abs(tp1 - entry) * 1.414)
      : entry - Math.max(risk * 3, Math.abs(entry - tp1) * 1.414);
  const tp2Label = '1.414–1.618 Extension (L15-Q01)';

  const reward = Math.abs(tp1 - entry);
  const rr = Number((reward / risk).toFixed(2));

  return { tp1, tp1Label, tp2, tp2Label, rr };
}

function hasCompetingZoneAtPrice(
  price: number,
  boxes: readonly StructureBoxZone[],
  tolerancePct: number = 0.002,
): boolean {
  return boxes.some((b) => {
    if (b.status === 'historical') return false;
    const pad = price * tolerancePct;
    return price >= b.bottom - pad && price <= b.top + pad;
  });
}

/**
 * Generates read-only STUDY / PAPER signals for Models M1, M2, M3, M4, M5, M7, and M8.
 * Model 6 is strictly Context Only (never emits an entry signal). No Model 9 exists.
 */
export function evaluateSbtStudySignals(params: {
  primaryTf: LiveTimeframe;
  candles: readonly LiveCandle[];
  structuresByTf: Partial<Record<LiveTimeframe, TimeframeStructureResult>>;
  settings: LiveStudySettings;
  newsWindowsUtc?: readonly number[];
}): StudyTradeSignal[] {
  const { primaryTf, candles, structuresByTf, settings, newsWindowsUtc = [] } = params;
  const primary = structuresByTf[primaryTf];
  if (!primary) return [];

  const closed = candles.filter((c) => c.isClosed);
  if (closed.length < 10) return [];

  const h1Struct = structuresByTf['1h'];
  const h4Struct = structuresByTf['4h'];
  const htfCtx = evaluateModel6Context(structuresByTf, settings);
  const signals: StudyTradeSignal[] = [];
  const dedupe = new Set<string>();

  const pushSignal = (sig: StudyTradeSignal) => {
    const key = `${sig.model}-${sig.time}`;
    if (dedupe.has(key)) return;
    dedupe.add(key);
    signals.push(sig);
  };

  // Helper to check HTF directional alignment (when HTF is non-neutral)
  const isAlignedWithHtf = (dir: 'long' | 'short'): boolean => {
    if (htfCtx.direction === 'neutral') return true;
    return (
      (dir === 'long' && htfCtx.direction === 'bullish') ||
      (dir === 'short' && htfCtx.direction === 'bearish')
    );
  };

  // 1. M1 (QML Reaction) & M4 (Shallow BOS Retrace 0.236–0.382 into QML/BRK)
  for (const box of primary.boxes) {
    if (box.status === 'historical') continue;
    const dir: 'long' | 'short' = box.direction === 'bullish' ? 'long' : 'short';
    if (!isAlignedWithHtf(dir)) continue;

    // Look for first closed bar after reveal that touches the zone and closes in impulse direction
    for (let i = box.revealIdx + 1; i < closed.length; i += 1) {
      const c = closed[i];
      if (box.endIdx !== null && i > box.endIdx) break;
      const touches = c.low <= box.top && c.high >= box.bottom;
      const rejects = dir === 'long' ? c.close > c.open && c.close >= box.bottom : c.close < c.open && c.close <= box.top;
      if (!touches || !rejects) continue;

      const sl =
        dir === 'long'
          ? Math.min(box.bottom, c.low) * 0.9985
          : Math.max(box.top, c.high) * 1.0015;
      const targets = buildTradeTargets({
        direction: dir,
        entry: c.close,
        stopLoss: sl,
        primaryStruct: primary,
        h1Struct,
        h4Struct,
        settings,
      });

      const isShallowBosZone = box.sourcePointLabel.includes('3·') || box.kind === 'BRK';
      const model = isShallowBosZone ? 'M4' : 'M1';

      pushSignal({
        id: `SIG-${model}-${primaryTf}-${c.openTime}`,
        model,
        modelTitle:
          model === 'M1'
            ? 'Model 1 · QML Reaction'
            : 'Model 4 · Shallow BOS Continuation',
        direction: dir,
        timeframe: primaryTf,
        htfContextTf: htfCtx.htfTf,
        time: c.openTime,
        candleIdx: i,
        entryPrice: c.close,
        entryZone: [box.bottom, box.top],
        stopLoss: sl,
        tp1: targets.tp1,
        tp1Label: targets.tp1Label,
        tp2: targets.tp2,
        tp2Label: targets.tp2Label,
        riskReward: targets.rr,
        newsCaution:
          settings.newsFilterEnabled &&
          isInNewsWindow(c.openTime, newsWindowsUtc, settings.newsCooldownMinutes),
        rule: {
          ruleId: model === 'M1' ? 'SBT-M1' : 'SBT-M4',
          lecture: model === 'M1' ? 'Part 11 (Draft – audio pending)' : 'Part 12 / L15 0.236–0.382',
          summary:
            model === 'M1'
              ? `Closed candle reacted inside active ${box.scope} ${box.kind} (${box.bottom.toFixed(2)}–${box.top.toFixed(2)}) aligned with ${htfCtx.htfTf}.`
              : `Shallow continuation reaction at ${box.kind} (${box.sourcePointLabel}) aligned with BOS trend.`,
          kind: 'draft',
        },
        evidence: [
          ...box.evidence,
          toEv(`${model} Confirm Candle`, c),
        ],
        notes: `${model} paper setup · R:R ${targets.rr}:1 · ${htfCtx.htfTf} context ${htfCtx.direction}.`,
      });
      break;
    }
  }

  // 2. M2 (MSS 2-Close Confirmation) & M3 (Deep 0.50–0.618 Retrace after MSS)
  for (const evt of primary.events) {
    if (evt.kind !== 'MSS') continue;
    const dir: 'long' | 'short' = evt.direction === 'bullish' ? 'long' : 'short';
    const c = closed[evt.candleIdx];
    if (!c) continue;

    // M2 directly on MSS + HTF zone alignment (or study confirmation)
    const sl =
      dir === 'long' ? c.low * 0.9975 : c.high * 1.0025;
    const targets = buildTradeTargets({
      direction: dir,
      entry: c.close,
      stopLoss: sl,
      primaryStruct: primary,
      h1Struct,
      h4Struct,
      settings,
    });

    pushSignal({
      id: `SIG-M2-${primaryTf}-${c.openTime}`,
      model: 'M2',
      modelTitle: 'Model 2 · MSS Shift Confirmation',
      direction: dir,
      timeframe: primaryTf,
      htfContextTf: htfCtx.htfTf,
      time: c.openTime,
      candleIdx: evt.candleIdx,
      entryPrice: c.close,
      entryZone: [Math.min(c.open, c.close), Math.max(c.open, c.close)],
      stopLoss: sl,
      tp1: targets.tp1,
      tp1Label: targets.tp1Label,
      tp2: targets.tp2,
      tp2Label: targets.tp2Label,
      riskReward: targets.rr,
      newsCaution:
        settings.newsFilterEnabled &&
        isInNewsWindow(c.openTime, newsWindowsUtc, settings.newsCooldownMinutes),
      rule: {
        ruleId: 'SBT-M2',
        lecture: 'Lecture 10 (02:28) / Part 11',
        summary: `2 consecutive body closes confirmed ${evt.label} past protected P2 (${evt.price.toFixed(2)}).`,
        kind: 'teacher-rule',
      },
      evidence: evt.evidence,
      notes: `M2 paper shift · MSS timeframe rule: ${settings.mssTimeframeRule}.`,
    });

    // M3: Watch up to 16 bars after MSS for deep 0.50–0.618 retracement back toward impulse origin
    const legAnchor = evt.price;
    const legExtreme = dir === 'long' ? c.high : c.low;
    const fib50 = legExtreme - (legExtreme - legAnchor) * 0.5;
    const fib618 = legExtreme - (legExtreme - legAnchor) * 0.618;
    const zoneLow = Math.min(fib50, fib618);
    const zoneHigh = Math.max(fib50, fib618);

    for (let j = evt.candleIdx + 2; j < Math.min(closed.length, evt.candleIdx + 18); j += 1) {
      const rc = closed[j];
      const inDeepZone = rc.low <= zoneHigh && rc.high >= zoneLow;
      const bounce = dir === 'long' ? rc.close > rc.open : rc.close < rc.open;
      if (!inDeepZone || !bounce) continue;

      const m3Sl =
        dir === 'long' ? zoneLow * 0.997 : zoneHigh * 1.003;
      const m3Targets = buildTradeTargets({
        direction: dir,
        entry: rc.close,
        stopLoss: m3Sl,
        primaryStruct: primary,
        h1Struct,
        h4Struct,
        settings,
      });

      pushSignal({
        id: `SIG-M3-${primaryTf}-${rc.openTime}`,
        model: 'M3',
        modelTitle: 'Model 3 · Deep Fib (0.50–0.618) Post-MSS',
        direction: dir,
        timeframe: primaryTf,
        htfContextTf: htfCtx.htfTf,
        time: rc.openTime,
        candleIdx: j,
        entryPrice: rc.close,
        entryZone: [zoneLow, zoneHigh],
        stopLoss: m3Sl,
        tp1: m3Targets.tp1,
        tp1Label: m3Targets.tp1Label,
        tp2: m3Targets.tp2,
        tp2Label: m3Targets.tp2Label,
        riskReward: m3Targets.rr,
        newsCaution:
          settings.newsFilterEnabled &&
          isInNewsWindow(rc.openTime, newsWindowsUtc, settings.newsCooldownMinutes),
        rule: {
          ruleId: 'SBT-M3',
          lecture: 'Lecture 15 (13:49) / Part 11',
          summary: `Deep 0.50–0.618 retracement (${zoneLow.toFixed(2)}–${zoneHigh.toFixed(2)}) after MSS · H1 entry setting: ${settings.h1LevelEntryRule}.`,
          kind: 'draft',
        },
        evidence: [...evt.evidence, toEv('M3 Deep Fib Bounce', rc)],
        notes: `M3 deep Fib setup (${settings.h1LevelEntryRule}).`,
      });
      break;
    }
  }

  // 3. M5 (Local A-E Handoff C->1 / D->2 BOS)
  for (const evt of primary.events) {
    if (evt.kind !== 'HANDOFF') continue;
    const c = closed[evt.candleIdx];
    if (!c) continue;
    const dir: 'long' | 'short' = evt.direction === 'bullish' ? 'long' : 'short';
    const sl = dir === 'long' ? c.low * 0.998 : c.high * 1.002;
    const targets = buildTradeTargets({
      direction: dir,
      entry: c.close,
      stopLoss: sl,
      primaryStruct: primary,
      h1Struct,
      h4Struct,
      settings,
    });

    pushSignal({
      id: `SIG-M5-${primaryTf}-${c.openTime}`,
      model: 'M5',
      modelTitle: 'Model 5 · Local A–E Handoff (C→1, D→2)',
      direction: dir,
      timeframe: primaryTf,
      htfContextTf: htfCtx.htfTf,
      time: c.openTime,
      candleIdx: evt.candleIdx,
      entryPrice: c.close,
      entryZone: [Math.min(c.open, c.close), Math.max(c.open, c.close)],
      stopLoss: sl,
      tp1: targets.tp1,
      tp1Label: targets.tp1Label,
      tp2: targets.tp2,
      tp2Label: targets.tp2Label,
      riskReward: targets.rr,
      newsCaution:
        settings.newsFilterEnabled &&
        isInNewsWindow(c.openTime, newsWindowsUtc, settings.newsCooldownMinutes),
      rule: {
        ruleId: 'SBT-M5',
        lecture: 'Lecture 05 / Part 12 (Draft – audio pending)',
        summary: 'Body close through Wave C promoted C→1 (QML) & D→2 (Breaker) with E? developing.',
        kind: 'draft',
      },
      evidence: evt.evidence,
      notes: 'M5 handoff setup into Local P3 (E?).',
    });
  }

  // 4. M7 (Nested HTF Zone + LTF Confirmation Overlap)
  const htfBoxes = [
    ...(h4Struct?.boxes ?? []),
    ...(h1Struct?.boxes ?? []),
  ].filter((b) => b.status !== 'historical');

  if (htfBoxes.length > 0) {
    for (const hBox of htfBoxes) {
      const nestedLtf = primary.boxes.find(
        (lBox) =>
          lBox.status !== 'historical' &&
          lBox.direction === hBox.direction &&
          lBox.bottom <= hBox.top &&
          lBox.top >= hBox.bottom,
      );
      if (!nestedLtf) continue;
      const rc = closed[nestedLtf.revealIdx];
      if (!rc) continue;
      const dir: 'long' | 'short' = hBox.direction === 'bullish' ? 'long' : 'short';
      const sl = dir === 'long' ? hBox.bottom * 0.998 : hBox.top * 1.002;
      const targets = buildTradeTargets({
        direction: dir,
        entry: rc.close,
        stopLoss: sl,
        primaryStruct: primary,
        h1Struct,
        h4Struct,
        settings,
      });

      pushSignal({
        id: `SIG-M7-${primaryTf}-${rc.openTime}`,
        model: 'M7',
        modelTitle: 'Model 7 · Nested HTF + LTF Zone',
        direction: dir,
        timeframe: primaryTf,
        htfContextTf: hBox.sourceTf,
        time: rc.openTime,
        candleIdx: nestedLtf.revealIdx,
        entryPrice: rc.close,
        entryZone: [
          Math.max(hBox.bottom, nestedLtf.bottom),
          Math.min(hBox.top, nestedLtf.top),
        ],
        stopLoss: sl,
        tp1: targets.tp1,
        tp1Label: targets.tp1Label,
        tp2: targets.tp2,
        tp2Label: targets.tp2Label,
        riskReward: targets.rr,
        newsCaution:
          settings.newsFilterEnabled &&
          isInNewsWindow(rc.openTime, newsWindowsUtc, settings.newsCooldownMinutes),
        rule: {
          ruleId: 'SBT-M7',
          lecture: 'Part 13 · Level 2 Nested (Draft – audio pending)',
          summary: `${primaryTf} ${nestedLtf.kind} (${nestedLtf.sourcePointLabel}) is nested directly inside active ${hBox.sourceTf} ${hBox.kind}.`,
          kind: 'draft',
        },
        evidence: [...hBox.evidence.slice(0, 1), ...nestedLtf.evidence],
        notes: `M7 nested confluence (${hBox.sourceTf} + ${primaryTf}).`,
      });
    }
  }

  // 5. M8 (L13 Audio Verified 35:40–37:19): Clean Level 1 Sweep (1-candle wick OR 2-candle close-out + close-in)
  // Must have NO competing OB/QML/Breaker box at the swept level; TP1 = ERL, SL = beyond sweep wick.
  const confirmedLevels = primary.points.filter(
    (p) => p.scope === 'parent' && p.status === 'confirmed' && (p.pointKey === '1' || p.pointKey === '2' || p.pointKey === '3'),
  );
  for (const lvlPt of confirmedLevels) {
    if (hasCompetingZoneAtPrice(lvlPt.price, primary.boxes)) continue;
    const isHighLevel =
      (lvlPt.direction === 'bullish' && (lvlPt.pointKey === '1' || lvlPt.pointKey === '3')) ||
      (lvlPt.direction === 'bearish' && lvlPt.pointKey === '2');

    for (let i = (lvlPt.confirmIdx ?? lvlPt.extremeIdx) + 2; i < closed.length; i += 1) {
      const prev = closed[i - 1];
      const curr = closed[i];

      if (isHighLevel) {
        // 1-candle wick sweep above high closing back below
        const oneCandleSweep = curr.high > lvlPt.price && curr.close < lvlPt.price;
        // 2-candle close-out above then close-back-below
        const twoCandleReclaim = prev.close > lvlPt.price && curr.close < lvlPt.price;
        if (!oneCandleSweep && !twoCandleReclaim) continue;

        const sweepExtreme = Math.max(prev.high, curr.high);
        const sl = sweepExtreme * 1.0012;
        const oppErl = primary.activeParentP2 && primary.activeParentP2 < curr.close
          ? primary.activeParentP2
          : curr.close - (sl - curr.close) * 2.2;
        const rr = Number((Math.abs(curr.close - oppErl) / Math.max(1e-6, sl - curr.close)).toFixed(2));

        pushSignal({
          id: `SIG-M8-${primaryTf}-${curr.openTime}`,
          model: 'M8',
          modelTitle: 'Model 8 · Clean Level 1 Sweep (Short)',
          direction: 'short',
          timeframe: primaryTf,
          htfContextTf: htfCtx.htfTf,
          time: curr.openTime,
          candleIdx: i,
          entryPrice: curr.close,
          entryZone: [curr.close, sweepExtreme],
          stopLoss: sl,
          tp1: oppErl,
          tp1Label: 'External Range Liquidity (ERL · L13)',
          tp2: curr.close - Math.abs(curr.close - oppErl) * 1.414,
          tp2Label: 'Extended ERL (1.414)',
          riskReward: rr,
          newsCaution:
            settings.newsFilterEnabled &&
            isInNewsWindow(curr.openTime, newsWindowsUtc, settings.newsCooldownMinutes),
          rule: {
            ruleId: 'L13-M8',
            lecture: 'Lecture 13 (35:40–37:19 Verified Audio)',
            summary: `${oneCandleSweep ? '1-candle wick sweep' : '2-candle close-out + close-in'} at clean Level 1 high ${lvlPt.price.toFixed(2)} with zero competing QML/Breaker zones.`,
            kind: 'teacher-rule',
          },
          evidence: [
            toEv('Clean Level 1 Extreme', closed[lvlPt.extremeIdx]),
            ...(twoCandleReclaim ? [toEv('M8 Close-Out', prev)] : []),
            toEv('M8 Reclaim Close (Entry)', curr),
          ],
          notes: `L13 verified M8 · SL just beyond sweep (${sl.toFixed(2)}) · TP1 = ERL.`,
        });
        break;
      } else {
        // Low level sweep -> Long
        const oneCandleSweep = curr.low < lvlPt.price && curr.close > lvlPt.price;
        const twoCandleReclaim = prev.close < lvlPt.price && curr.close > lvlPt.price;
        if (!oneCandleSweep && !twoCandleReclaim) continue;

        const sweepExtreme = Math.min(prev.low, curr.low);
        const sl = sweepExtreme * 0.9988;
        const oppErl = primary.activeParentP3 && primary.activeParentP3 > curr.close
          ? primary.activeParentP3
          : curr.close + (curr.close - sl) * 2.2;
        const rr = Number((Math.abs(oppErl - curr.close) / Math.max(1e-6, curr.close - sl)).toFixed(2));

        pushSignal({
          id: `SIG-M8-${primaryTf}-${curr.openTime}`,
          model: 'M8',
          modelTitle: 'Model 8 · Clean Level 1 Sweep (Long)',
          direction: 'long',
          timeframe: primaryTf,
          htfContextTf: htfCtx.htfTf,
          time: curr.openTime,
          candleIdx: i,
          entryPrice: curr.close,
          entryZone: [sweepExtreme, curr.close],
          stopLoss: sl,
          tp1: oppErl,
          tp1Label: 'External Range Liquidity (ERL · L13)',
          tp2: curr.close + Math.abs(oppErl - curr.close) * 1.414,
          tp2Label: 'Extended ERL (1.414)',
          riskReward: rr,
          newsCaution:
            settings.newsFilterEnabled &&
            isInNewsWindow(curr.openTime, newsWindowsUtc, settings.newsCooldownMinutes),
          rule: {
            ruleId: 'L13-M8',
            lecture: 'Lecture 13 (35:40–37:19 Verified Audio)',
            summary: `${oneCandleSweep ? '1-candle wick sweep' : '2-candle close-out + close-in'} at clean Level 1 low ${lvlPt.price.toFixed(2)} with zero competing QML/Breaker zones.`,
            kind: 'teacher-rule',
          },
          evidence: [
            toEv('Clean Level 1 Extreme', closed[lvlPt.extremeIdx]),
            ...(twoCandleReclaim ? [toEv('M8 Close-Out', prev)] : []),
            toEv('M8 Reclaim Close (Entry)', curr),
          ],
          notes: `L13 verified M8 · SL just beyond sweep (${sl.toFixed(2)}) · TP1 = ERL.`,
        });
        break;
      }
    }
  }

  return signals.sort((a, b) => a.time - b.time);
}
