import type { ChartAppearance } from '../components/chartAppearance';
import type {
  AutoFib,
  LiveCandle,
  CrossTfOverlayItem,
  StructureEventMark,
  LiveDisplayMode,
  LiveOverlayVisibility,
  LiveStudySettings,
  LiveTimeframe,
  StructureBoxZone,
  StudyTradeSignal,
  TimeframeStructureResult,
  WhyMarkTarget,
} from '../types/liveMarking';
import type { StudyRule } from '../types/study';
import { getCloseBoundaryTimeMs, isCompleteStudyEvidenceBar } from './timeframeAggregator';
import { LIVE_TIMEFRAMES } from '../types/liveMarking';
import { enabledFibKinds, fibLevels } from './autoFibs';
import { eligibleStudyPlanLines, hasNoStudyEntry, requiresStopReview, resolveSignalApprovalStatus, validatedStudyTp2 } from './signalsAndOverlays';

export interface DisplayModeConfig {
  id: LiveDisplayMode;
  label: string;
  shortLabel: string;
  description: string;
}

export const DISPLAY_MODE_CONFIGS: readonly DisplayModeConfig[] = [
  {
    id: 'clean-chart',
    label: 'Clean chart',
    shortLabel: 'Clean',
    description: 'Candlesticks, volume, and your own manual drawings only.',
  },
  {
    id: 'core-structure',
    label: 'Core structure',
    shortLabel: 'Core',
    description: 'Parent 1-2-3 swings, active QML/Breaker zones, and BOS/MSS structure.',
  },
  {
    id: 'teacher-marking',
    label: 'Teacher marking',
    shortLabel: 'Teacher',
    description: 'Parent 1-2-3, Local A–E, QML/Breaker, BOS/MSS, Sweeps, Mother Candles, and Double Return.',
  },
  {
    id: 'setup-analysis',
    label: 'Setup analysis',
    shortLabel: 'Setup',
    description: 'Core structure plus Entry, SL, TP1/TP2 study plans, FVG context, and Auto-Fibs.',
  },
  {
    id: 'full-research',
    label: 'Full research',
    shortLabel: 'Research',
    description: 'All structural layers, historical zones, FVG, Double Return, Mother Candles, Cross-TF, and Fibs.',
  },
] as const;

const VALID_DISPLAY_MODES = new Set<LiveDisplayMode>(DISPLAY_MODE_CONFIGS.map((m) => m.id));

export function isLiveDisplayMode(value: unknown): value is LiveDisplayMode {
  return typeof value === 'string' && VALID_DISPLAY_MODES.has(value as LiveDisplayMode);
}

export function getCoreStructureOverlays(
  crossTfSources: readonly LiveTimeframe[],
): LiveOverlayVisibility {
  return {
    step2CheckMode: false,
    showParent123: true,
    showLocalAE: false,
    showQmlBoxes: true,
    showBreakerBoxes: true,
    showHistoricalBoxes: false,
    showBos: true,
    showMss: true,
    showSweepsAndFailedMss: false,
    showMotherCandles: false,
    showCrossTfOverlays: false,
    crossTfSources: [...crossTfSources],
    showSignals: false,
    showFibs: false,
  };
}

export function resolveInitialDisplayMode(
  storedDisplayMode: unknown,
  hasStoredOverlays: boolean,
): LiveDisplayMode {
  if (isLiveDisplayMode(storedDisplayMode)) {
    return storedDisplayMode;
  }
  if (hasStoredOverlays) {
    return 'full-research';
  }
  return 'teacher-marking';
}

export function applyDisplayModeToOverlays(
  mode: LiveDisplayMode,
  prev: LiveOverlayVisibility,
): LiveOverlayVisibility {
  const crossTfSources = [...prev.crossTfSources];
  switch (mode) {
    case 'clean-chart':
      return {
        step2CheckMode: false,
        showParent123: false,
        showLocalAE: false,
        showQmlBoxes: false,
        showBreakerBoxes: false,
        showHistoricalBoxes: false,
        showBos: false,
        showMss: false,
        showSweepsAndFailedMss: false,
        showMotherCandles: false,
        showCrossTfOverlays: false,
        crossTfSources,
        showSignals: false,
        showFibs: false,
      };
    case 'core-structure':
      return getCoreStructureOverlays(crossTfSources);
    case 'teacher-marking':
      return {
        step2CheckMode: false,
        showParent123: true,
        showLocalAE: true,
        showQmlBoxes: true,
        showBreakerBoxes: true,
        showHistoricalBoxes: false,
        showBos: true,
        showMss: true,
        showSweepsAndFailedMss: true,
        showMotherCandles: true,
        showCrossTfOverlays: true,
        crossTfSources,
        showSignals: false,
        showFibs: false,
      };
    case 'setup-analysis':
      return {
        step2CheckMode: false,
        showParent123: true,
        showLocalAE: true,
        showQmlBoxes: true,
        showBreakerBoxes: true,
        showHistoricalBoxes: false,
        showBos: true,
        showMss: true,
        showSweepsAndFailedMss: true,
        showMotherCandles: false,
        showCrossTfOverlays: false,
        crossTfSources,
        showSignals: true,
        showFibs: true,
      };
    case 'full-research':
      return {
        step2CheckMode: false,
        showParent123: true,
        showLocalAE: true,
        showQmlBoxes: true,
        showBreakerBoxes: true,
        showHistoricalBoxes: true,
        showBos: true,
        showMss: true,
        showSweepsAndFailedMss: true,
        showMotherCandles: true,
        showCrossTfOverlays: true,
        crossTfSources,
        showSignals: true,
        showFibs: true,
      };
  }
}

export function applyDisplayModeToAppearance(
  mode: LiveDisplayMode,
  prev: ChartAppearance,
): ChartAppearance {
  const showFvg = mode === 'setup-analysis' || mode === 'full-research';
  const showDoubleReturn = mode === 'teacher-marking' || mode === 'full-research';
  const showAll = mode !== 'clean-chart';
  const nextLayers = { ...prev.layers };
  for (const key of Object.keys(nextLayers) as Array<keyof ChartAppearance['layers']>) {
    if (key === 'fvg') {
      nextLayers[key] = { ...nextLayers[key], visible: showFvg };
    } else if (key === 'doubleReturn') {
      nextLayers[key] = { ...nextLayers[key], visible: showDoubleReturn };
    } else {
      nextLayers[key] = { ...nextLayers[key], visible: showAll };
    }
  }
  return {
    ...prev,
    layers: nextLayers,
  };
}

export type InspectorEvidenceBadge = 'CONFIRMED' | 'DRAFT' | 'UNRESOLVED' | 'ILLUSTRATION';

export interface ClassifiedInspectorSummary {
  evidenceBadge: InspectorEvidenceBadge;
  meaning: string;
  triggerReason: string;
  originDescription: string;
  exactBounds: string;
  sourceTf: LiveTimeframe;
  formationUtc: string | null;
  confirmationUtc: string | null;
  groundedLectureRef: string | null;
  validityStatus: string;
  invalidationCondition: string;
  incompleteConditions: string[];
}

function fmtUtc(ms: number | null | undefined): string | null {
  if (ms == null || !Number.isFinite(ms)) return null;
  const iso = new Date(ms).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

function fmtNum(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  if (abs >= 1000) return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (abs >= 10) return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
  if (abs >= 1) return n.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 4 });
  return n.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 6 });
}

function resolveGroundedLectureRef(
  ruleId: string,
  ruleKind: string,
  codebookRules: readonly StudyRule[],
): string | null {
  if (ruleKind === 'unresolved' || ruleKind === 'study-setting' || ruleKind === 'draft') {
    return null;
  }
  const matched = codebookRules.find((r) => r.id === ruleId);
  if (!matched || !Number.isFinite(matched.lectureNumber)) {
    return null;
  }
  const lecLabel = `Lecture ${String(matched.lectureNumber).padStart(2, '0')}`;
  const ts = matched.timestampVerified !== false ? matched.timestamp?.trim() : '';
  return ts ? `${matched.id} · ${lecLabel} (${ts})` : `${matched.id} · ${lecLabel}`;
}

export function classifyMarkForInspector(
  target: WhyMarkTarget,
  codebookRules: readonly StudyRule[],
  options?: { selectedCoin?: string; studySettings?: LiveStudySettings },
): ClassifiedInspectorSummary {
  const rule = target.item.rule;
  const groundedLectureRef = resolveGroundedLectureRef(rule.ruleId, rule.kind, codebookRules);

  if (target.kind === 'point') {
    const p = target.item;
    const isUnresolvedD = p.scope === 'local' && (p.pointKey === 'D' || p.label === 'D.2');
    const isDeveloping = p.status === 'developing';
    const isWindowStartEdge = p.scope === 'parent' && p.extremeIdx === 0;
    const evidenceBadge: InspectorEvidenceBadge =
      rule.kind === 'unresolved' || isUnresolvedD || isWindowStartEdge
        ? 'UNRESOLVED'
        : isDeveloping || rule.kind !== 'teacher-rule'
          ? 'DRAFT'
          : 'CONFIRMED';

    const incompleteConditions: string[] = [];
    if (isDeveloping) {
      incompleteConditions.push('Awaiting closed RT confirmation candle to lock pivot.');
    }
    if (isUnresolvedD) {
      incompleteConditions.push('D-close reference boundary remains open to short-clip interpretation.');
    }
    if (isWindowStartEdge) {
      incompleteConditions.push('Originates at chart history window start; prior swing trend is out of window.');
    }

    return {
      evidenceBadge,
      meaning:
        p.scope === 'parent'
          ? `Parent ${p.direction} structure pivot ${p.label} anchoring trend leg & zone origin.`
          : `Local ${p.direction} wave pivot ${p.label} tracking internal retracement or handoff.`,
      triggerReason: p.pivotConfirmTime == null
        ? rule.summary
        : `${rule.summary}. Pivot confirmed at ${fmtUtc(p.pivotConfirmTime)}. The later break of structure established P1.`,
      originDescription: `${p.sourceTf} closed extreme candle (${fmtUtc(p.extremeTime) ?? 'n/a'})`,
      exactBounds:
        p.rawPrice != null
          ? `Marked ${fmtNum(p.price)} (raw wick ${fmtNum(p.rawPrice)})`
          : `Price ${fmtNum(p.price)}`,
      sourceTf: p.sourceTf,
      formationUtc: fmtUtc(p.extremeTime),
      confirmationUtc: fmtUtc(p.confirmTime),
      groundedLectureRef,
      validityStatus: p.status === 'confirmed' ? 'Confirmed by closed candle' : 'Developing (pending confirmation)',
      invalidationCondition:
        p.scope === 'parent'
          ? 'Superseded if two consecutive closes confirm MSS or new BOS/rollover advances sequence.'
          : 'Voided if first variation fails or trend hands off to Parent 3.',
      incompleteConditions,
    };
  }

  if (target.kind === 'box') {
    const b = target.item;
    const evidenceBadge: InspectorEvidenceBadge =
      rule.kind === 'unresolved'
        ? 'UNRESOLVED'
        : rule.kind === 'teacher-rule'
          ? 'CONFIRMED'
          : 'DRAFT';
    const incompleteConditions: string[] = [];
    if (rule.kind === 'study-setting') {
      incompleteConditions.push('Zone retirement uses configurable study setting (strict beyond far edge).');
    }
    if (b.oversizedOverrideApplied && b.ordinaryBounds) {
      incompleteConditions.push('2× 20-bar oversized candle narrowing applied (research assumption; toggle in Study Rules).');
    }
    const ordinaryNote =
      b.oversizedOverrideApplied && b.ordinaryBounds
        ? ` (ordinary open→wick ${fmtNum(b.ordinaryBounds.bottom)} – ${fmtNum(b.ordinaryBounds.top)})`
        : '';
    return {
      evidenceBadge,
      meaning:
        b.kind === 'QML'
          ? `${b.direction} Quasimodo Level (Point 1) liquidity & reversal supply/demand zone.`
          : `${b.direction} Breaker (Point 2) protected flip zone.`,
      triggerReason: `${b.scope} ${b.kind} zone derived from ${b.sourcePointLabel} and revealed at closed break.`,
      originDescription: `Source ${b.sourcePointLabel} candle (${fmtUtc(b.sourceCandleTime) ?? 'n/a'})`,
      exactBounds: `${fmtNum(b.bottom)} – ${fmtNum(b.top)}${ordinaryNote}`,
      sourceTf: b.sourceTf,
      formationUtc: fmtUtc(b.sourceCandleTime),
      confirmationUtc: fmtUtc(b.revealTime),
      groundedLectureRef,
      validityStatus: b.status === 'historical' ? `Historical (${b.invalidationReason ?? 'retired'})` : `Active · ${b.status}`,
      invalidationCondition: b.invalidatedAt
        ? `Closed beyond far edge at ${fmtUtc(b.invalidatedAt) ?? 'n/a'}.`
        : 'Retires to historical if a closed candle resolves strictly beyond the far boundary.',
      incompleteConditions,
    };
  }

  if (target.kind === 'returnArea') {
    const area = target.item;
    const title = area.kind === 'DBL' ? area.direction === 'bullish' ? 'Double top' : 'Double bottom'
      : area.kind === 'BRK' ? 'Breaker' : 'QML';
    return {
      evidenceBadge: rule.kind === 'teacher-rule' ? 'CONFIRMED' : rule.kind === 'unresolved' ? 'UNRESOLVED' : 'DRAFT',
      meaning: title + ' return · teaching area only',
      triggerReason: ['C','D'].includes(area.sourcePointLabel) ? 'Five-wave C/D handoff at MSS.' : 'Revealed at the confirmed parent shift.',
      originDescription: 'Source ' + area.sourcePointLabel + ' candle · ' + fmtUtc(area.sourceCandleTime),
      exactBounds: area.top === area.bottom ? 'Level ' + fmtNum(area.top) : fmtNum(area.bottom) + ' – ' + fmtNum(area.top),
      sourceTf: area.sourceTf, formationUtc: fmtUtc(area.sourceCandleTime), confirmationUtc: fmtUtc(area.revealTime),
      groundedLectureRef, validityStatus: area.status + (area.touchedAt ? ' · touched ' + fmtUtc(area.touchedAt) : ''),
      invalidationCondition: area.invalidationReason ?? 'Inspect post-shift touches and same-scope replacement.',
      incompleteConditions: [],
    };
  }
  if (target.kind === 'doubleReturn') {
    const dz = target.item;
    const evidenceBadge: InspectorEvidenceBadge =
      rule.kind === 'teacher-rule' ? 'CONFIRMED' : rule.kind === 'unresolved' ? 'UNRESOLVED' : 'DRAFT';
    const ordinaryNote =
      dz.bigCandleApplied && dz.ordinaryBounds
        ? ` (ordinary open→wick ${fmtNum(dz.ordinaryBounds.bottom)} – ${fmtNum(dz.ordinaryBounds.top)})`
        : '';
    return {
      evidenceBadge,
      meaning: `Course ${dz.direction === 'bullish' ? 'Double Top' : 'Double Bottom'} post-MSS return zone.`,
      triggerReason: dz.bigCandleApplied
        ? 'Revealed at MSS using big-candle exception bounds (close → wick).'
        : 'Revealed at MSS using standard P3 return bounds (open → wick).',
      originDescription: `Source P3 candle (${fmtUtc(dz.sourceCandleTime) ?? 'n/a'})`,
      exactBounds: `${fmtNum(dz.bottom)} – ${fmtNum(dz.top)}${ordinaryNote}`,
      sourceTf: dz.sourceTf,
      formationUtc: fmtUtc(dz.sourceCandleTime),
      confirmationUtc: fmtUtc(dz.revealTime),
      groundedLectureRef,
      validityStatus: dz.status === 'historical' ? 'Historical / cancelled' : `Active · ${dz.status}`,
      invalidationCondition: dz.invalidationReason ?? 'Cancels on two consecutive closed candles beyond zone.',
      incompleteConditions: [],
    };
  }

  if (target.kind === 'fvg') {
    const f = target.item;
    const evidenceBadge: InspectorEvidenceBadge =
      rule.kind === 'teacher-rule' ? 'CONFIRMED' : rule.kind === 'unresolved' ? 'UNRESOLVED' : 'DRAFT';
    return {
      evidenceBadge,
      meaning: `${f.sourceTf} ${f.direction} Fair Value Gap (FVG) 3-candle outer-wick imbalance.`,
      triggerReason: rule.summary,
      originDescription: `3-candle sequence ${fmtUtc(f.leftCandleTime) ?? 'n/a'} → ${fmtUtc(f.rightCandleTime) ?? 'n/a'}`,
      exactBounds: `${fmtNum(f.bottom)} – ${fmtNum(f.top)}`,
      sourceTf: f.sourceTf,
      formationUtc: fmtUtc(f.middleCandleTime),
      confirmationUtc: fmtUtc(f.revealTime),
      groundedLectureRef,
      validityStatus:
        f.status === 'historical'
          ? `Historical (${f.invalidationReason ?? 'mitigated'})`
          : f.status === 'tested'
            ? 'Active · tested'
            : 'Active',
      invalidationCondition: f.invalidatedAt
        ? `Mitigated through far gap edge at ${fmtUtc(f.invalidatedAt) ?? 'n/a'}.`
        : 'Retires to historical when a later closed candle trades through the full gap range.',
      incompleteConditions: [],
    };
  }

  if (target.kind === 'event') {
    const e = target.item;
    const isUnresolved =
      rule.kind === 'unresolved' || e.kind === 'HANDOFF' || Boolean(e.assumption);
    const evidenceBadge: InspectorEvidenceBadge = isUnresolved
      ? 'UNRESOLVED'
      : rule.kind === 'teacher-rule'
        ? 'CONFIRMED'
        : 'DRAFT';
    const incompleteConditions: string[] = [];
    if (e.assumption) {
      incompleteConditions.push(`Detector assumption: ${e.assumption}.`);
    }
    if (e.kind === 'HANDOFF') {
      incompleteConditions.push('D-close boundary follows short-clip evidence until finalized.');
    }
    return {
      evidenceBadge,
      meaning: `${e.sourceTf} ${e.direction} ${e.kind} (${e.label}) structural event.`,
      triggerReason: rule.summary,
      originDescription: e.referenceTime
        ? `Protected reference candle (${fmtUtc(e.referenceTime) ?? 'n/a'})`
        : `${e.sourceTf} structure break candle`,
      exactBounds:
        e.markedReferencePrice != null
          ? `Break ref ${fmtNum(e.price)} (filtered mark ${fmtNum(e.markedReferencePrice)})`
          : `Break level ${fmtNum(e.price)}`,
      sourceTf: e.sourceTf,
      formationUtc: fmtUtc(e.firstCloseTime ?? e.candleOpenTime ?? e.time),
      confirmationUtc: fmtUtc(e.confirmationTime ?? e.time),
      groundedLectureRef,
      validityStatus: `${e.kind} confirmed on closed candle`,
      invalidationCondition:
        e.kind === 'MSS'
          ? 'Flipped parent direction requires two closes against new protected P2 to reverse again.'
          : 'Recorded structural state on closed candle history.',
      incompleteConditions,
    };
  }

  if (target.kind === 'mother') {
    const m = target.item;
    const isRedMother = m.direction === 'bullish';
    const tipPrice = isRedMother ? m.highPrice : m.lowPrice;
    const evidenceBadge: InspectorEvidenceBadge =
      m.status === 'unresolved'
        ? 'UNRESOLVED'
        : m.status === 'qualified'
          ? 'CONFIRMED'
          : 'DRAFT';
    const incompleteConditions: string[] = [];
    if (m.status === 'active') {
      incompleteConditions.push(m.formingNote ?? 'Awaiting a subsequent closed candle to close past far edge or near wick tip.');
    }
    if (m.status === 'unresolved' && m.unresolvedReadings) {
      incompleteConditions.push(...m.unresolvedReadings);
    }
    return {
      evidenceBadge,
      meaning: `Mother candle (${isRedMother ? 'first red after rise' : 'first green after fall'}) tracking RT-2 qualification.`,
      triggerReason: m.resolutionNote ?? rule.summary,
      originDescription: `Mother bar (${fmtUtc(m.openTime) ?? 'n/a'}) · O ${fmtNum(m.openPrice)} H ${fmtNum(m.highPrice)} L ${fmtNum(m.lowPrice)}`,
      exactBounds: `Open→Far ${fmtNum(m.openPrice)} → ${fmtNum(m.qualifyBoundaryPrice)} · Near Tip ${fmtNum(tipPrice)}`,
      sourceTf: m.sourceTf,
      formationUtc: fmtUtc(m.openTime),
      confirmationUtc: fmtUtc(m.resolvedAt),
      groundedLectureRef,
      validityStatus:
        m.status === 'unresolved'
          ? `L03 case unresolved${m.unresolvedSubcase ? ` (${m.unresolvedSubcase})` : ''}`
          : m.status.toUpperCase(),
      invalidationCondition: `Cancels if a closed candle crosses near wick tip ${fmtNum(tipPrice)} before far close.`,
      incompleteConditions,
    };
  }

  // Signal / Study Plan
  const sig = target.item;
  const approvalStatus = resolveSignalApprovalStatus(sig);
  const evidenceBadge: InspectorEvidenceBadge =
    approvalStatus === 'unresolved'
      ? 'UNRESOLVED'
      : approvalStatus === 'provisional' || approvalStatus === 'study-setting'
        ? 'DRAFT'
        : 'CONFIRMED';
  const incompleteConditions: string[] = [];
  if (approvalStatus === 'provisional') {
    incompleteConditions.push('Provisional signal: full teacher model rule chain requires verification.');
  }
  const tp2 = validatedStudyTp2(sig);
  if (tp2 === undefined) {
    incompleteConditions.push('TP2 pending · confirmed extension and structure overlap required.');
  }
  if (requiresStopReview(sig)) incompleteConditions.push('Stop unverified · ' + sig.stopEvidence?.reviewReason);
  if (sig.ambiguousOrderReason) {
    incompleteConditions.push(sig.ambiguousOrderReason);
  }
  const pipKey = options?.selectedCoin ?? 'BTC';
  const pipSetting = options?.studySettings?.pipSizes?.[pipKey];

  return {
    evidenceBadge,
    meaning: `${sig.modelTitle} (${sig.direction.toUpperCase()}) study plan anchored to ${sig.timeframe} closed structure.`,
    triggerReason: sig.lifecycleReason ?? sig.planReason ?? sig.notes,
    originDescription: `${sig.timeframe} trigger (${fmtUtc(sig.triggerCandleTime ?? sig.time) ?? 'n/a'}) · Context ${sig.htfContextTf}`,
    exactBounds: `${hasNoStudyEntry(sig) ? 'No entry' : 'Entry ' + fmtNum(sig.entryPrice)} · SL ${fmtNum(sig.stopLoss)} · TP1 ${fmtNum(sig.tp1)}${tp2 !== undefined ? ` · TP2 ${fmtNum(tp2)}` : ''}`,
    sourceTf: sig.timeframe,
    formationUtc: fmtUtc(sig.triggerCandleTime ?? sig.time),
    confirmationUtc: fmtUtc(sig.triggerConfirmedAt ?? sig.time),
    groundedLectureRef,
    validityStatus: `${sig.lifecycleState ?? 'active'} · ${approvalStatus}${pipSetting != null ? ` · ${pipKey} pip ${pipSetting}` : ''}`,
    invalidationCondition: requiresStopReview(sig) ? 'Stop unverified · inspect source before using this level.' : `Study stop invalidation at ${fmtNum(sig.stopLoss)}.`,
    incompleteConditions,
  };
}

/**
 * Resolves the currently selected inspector target by deterministic ID against the structure & signals
 * computed at the active chart/replay cutoff, returning null if not yet confirmed or revealed.
 */
export function resolveSelectedMarkAtCutoff(
  selectedMark: WhyMarkTarget | null,
  structure: TimeframeStructureResult | null | undefined,
  signals: readonly StudyTradeSignal[],
  currentPlan?: StudyTradeSignal | null,
): WhyMarkTarget | null {
  if (!selectedMark) return null;
  const id = selectedMark.item.id;
  switch (selectedMark.kind) {
    case 'point': {
      const item = structure?.points.find((p) => p.id === id);
      return item ? { kind: 'point', item } : null;
    }
    case 'box': {
      const item = structure?.boxes.find((b) => b.id === id);
      return item ? { kind: 'box', item } : null;
    }
    case 'returnArea': {
      const item = structure?.courseReturnGroups?.flatMap(g=>g.areas).find(a=>a.id === id);
      return item ? {kind:'returnArea', item} : null;
    }
    case 'doubleReturn': {
      const item = structure?.courseDoubleReturns?.find((d) => d.id === id);
      return item ? { kind: 'doubleReturn', item } : null;
    }
    case 'fvg': {
      const item = structure?.fvgs?.find((f) => f.id === id);
      return item ? { kind: 'fvg', item } : null;
    }
    case 'event': {
      const item = structure?.events.find((e) => e.id === id);
      return item ? { kind: 'event', item } : null;
    }
    case 'mother': {
      const item = structure?.motherCandles?.find((m) => m.id === id);
      return item ? { kind: 'mother', item } : null;
    }
    case 'signal': {
      if (currentPlan && currentPlan.id === id) {
        return { kind: 'signal', item: currentPlan };
      }
      const item = signals.find((s) => s.id === id);
      return item ? { kind: 'signal', item } : null;
    }
  }
}

/** Resolve imported selections against the same-cutoff source, never the active chart's same-ID mark. */
export function resolveSelectedMarkFromSourcesAtCutoff(
  selectedMark: WhyMarkTarget | null,
  structuresByTf: Partial<Record<LiveTimeframe, TimeframeStructureResult>>,
  signalsByTf: Partial<Record<LiveTimeframe, readonly StudyTradeSignal[]>>,
  currentPlan?: StudyTradeSignal | null,
): WhyMarkTarget | null {
  if (!selectedMark) return null;
  const sourceTf = selectedMark.kind === 'signal' ? selectedMark.item.timeframe : selectedMark.item.sourceTf;
  return resolveSelectedMarkAtCutoff(
    selectedMark,
    structuresByTf[sourceTf],
    signalsByTf[sourceTf] ?? [],
    currentPlan?.timeframe === sourceTf ? currentPlan : null,
  );
}

export type EffectiveOverlayStatus =
  | 'off'
  | 'enabled'
  | 'hidden-by-layers'
  | 'no-trigger'
  | 'waiting-for-close'
  | 'waiting-next-open'
  | 'waiting-for-anchors'
  | 'outside-viewport';

export interface EffectiveOverlayDescriptor {
  status: EffectiveOverlayStatus;
  label: 'off' | 'enabled' | 'historical' | 'history hidden' | 'limited history' | 'hidden by Layers' | 'waiting for anchors' | 'no current trigger' | 'waiting next open' | 'waiting for close' | 'levels pending' | 'outside viewport';
  detail: string;
}

export interface EffectiveOverlayStates {
  autoFib: EffectiveOverlayDescriptor;
  entrySlTp: EffectiveOverlayDescriptor;
}

export interface OverlayViewport {
  firstOpen: number;
  lastClose: number;
  atLatest: boolean;
}

export function selectNativeAutoFib(
  fibs: readonly AutoFib[],
  timeframe: LiveTimeframe,
  appearance: ChartAppearance,
  showHistory: boolean,
  lastClose: number,
  cutoff: number,
): AutoFib | undefined {
  const kinds = enabledFibKinds(appearance.fibKinds);
  const selection = appearance.fibSelection ?? 'auto';
  const eligible = fibs.filter((fib) =>
    fib.sourceTf === timeframe &&
    (fib.validUntil == null || cutoff < fib.validUntil || showHistory) &&
    (!fib.historical || showHistory || fib.validUntil != null && cutoff < fib.validUntil) &&
    kinds.includes(fib.kind) && (selection === 'auto' || fib.kind === selection) &&
    fib.triggerTime <= cutoff &&
    (fib.confirmedTime == null || fib.confirmedTime <= cutoff) &&
    fib.anchors.length >= 2 &&
    fib.anchors.every((anchor) => anchor.time <= lastClose),
  );
  const current = (fib: AutoFib) => !fib.historical || (fib.validUntil != null && cutoff < fib.validUntil);
  return eligible.sort((a, b) => Number(current(b)) - Number(current(a)) ||
    b.triggerTime - a.triggerTime || Number(b.kind === 'FIB-P3') - Number(a.kind === 'FIB-P3'))
    .map(fib => fib.historical === !current(fib) ? fib : { ...fib, historical: !current(fib) })[0];
}

const utcDay = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Keep the structural role and measured prices even when the roll count has no verified origin. */
export function displayStructureText(text: string, limited?: boolean) {
  if (!limited) return text;
  return text.replace(/\bP?3·\d+\b/g, 'roll')
    .replace(/(^|\bBOS [<>] |\bQML |→ |\[\w+\] )P?3\.\d+\b/g, '$1roll');
}

export function importedStructureLabels(items: CrossTfOverlayItem[],
  sources: Partial<Record<LiveTimeframe, TimeframeStructureResult>>) {
  return items.map(item => sources[item.sourceTf]?.history?.limited
    ? { ...item, label: displayStructureText(item.label, true) + ' · limited history' }
    : item);
}

export function canFollowH1(tf: LiveTimeframe) {
  return LIVE_TIMEFRAMES.indexOf(tf) < LIVE_TIMEFRAMES.indexOf('1h');
}

/** allMids is a venue reference, not a timestamped two-sided quote. */
export const MARKET_REFERENCE_LABEL = 'Ref price';
export const MARKET_REFERENCE_DESCRIPTION = 'Hyperliquid reference price: book midpoint or last trade if the book is empty. Not a bid/ask quote or fill.';

export function chartPrices(replay: boolean, reference?: number, feed?: number, lastClosed?: LiveCandle) {
  return {
    reference: !replay && Number.isFinite(reference) ? reference : undefined,
    feed: !replay && Number.isFinite(feed) ? feed : undefined,
    lastClosed: lastClosed?.close,
  };
}

export function chartAxisPrice(replay: boolean, atLatest: boolean, visible: LiveCandle | undefined, feed?: number) {
  if (!visible) return undefined;
  if (!atLatest) return { price: visible.close, label: visible.isClosed ? 'View close' : 'View forming' };
  if (replay) return { price: visible.close, label: visible.isClosed ? 'Replay close' : 'Replay preview' };
  if (feed !== undefined && Number.isFinite(feed)) return { price: feed, label: 'Feed candle' };
  return { price: visible.close, label: visible.isClosed ? 'Last closed' : 'Forming' };
}

export function zoneHistory(area: StructureBoxZone, cycleStart = -Infinity) {
  if (!Number.isFinite(area.revealTime)) return '';
  return [
    area.revealTime < cycleStart ? 'Prior cycle' : '',
    'Known ' + utcDay.format(area.revealTime),
    area.touchedAt == null ? '' : 'tested ' + utcDay.format(area.touchedAt),
    area.oversizedOverrideApplied ? 'research bounds' : '',
  ].filter(Boolean).join(' · ');
}

export function fibOverlap(fib: AutoFib, boxes: readonly StructureBoxZone[], bottom: number, top: number, cutoff: number) {
  if (fib.historical || fib.status !== 'confirmed') return;
  return boxes.find(box => box.status !== 'historical' && box.revealTime <= cutoff &&
    box.sourceTf === fib.sourceTf && box.direction === fib.direction && box.top >= bottom && box.bottom <= top);
}

export function overlapSource(zone: StructureBoxZone) {
  return `${zone.sourceTf} ${zone.scope} ${zone.kind === 'BRK' ? 'breaker' : 'QML'} ${referencePrice.format(zone.bottom)}–${referencePrice.format(zone.top)}`;
}

export function autoFibPurpose(fib: Pick<AutoFib, 'kind'>) {
  return fib.kind === 'FIB-02' ? 'Deep post-MSS retracement'
    : fib.kind === 'FIB-03' ? 'Shallow continuation retracement'
    : fib.kind === 'FIB-P3' ? 'Possible P3 projection' : 'Three-anchor local handoff extension';
}

export function fibBandCaption(fib: Pick<AutoFib, 'kind' | 'status' | 'historical'>) {
  const purpose = autoFibPurpose(fib);
  return fib.historical ? 'Historical · ' + purpose
    : fib.status === 'developing' ? 'Preview · anchor not confirmed'
    : purpose;
}

export function describeAutoFib(fib: AutoFib, appearance: ChartAppearance,
  structure: Pick<TimeframeStructureResult, 'boxes' | 'parentDirection'> | null | undefined, cutoff: number) {
  const prior = structure?.parentDirection && structure.parentDirection !== 'neutral' && fib.direction !== structure.parentDirection;
  const source = fib.kind === 'FIB-02' ? 'shift' : fib.kind === 'FIB-03' ? 'continuation' : fib.kind === 'FIB-P3' ? 'after BOS' : 'extension';
  const date = utcDay.format(fib.triggerTime);
  const time = ['1w', '1d', '1M'].includes(fib.sourceTf) ? '' : ' ' + new Date(fib.triggerTime).toISOString().slice(11, 16) + ' UTC';
  const parts = [
    fib.historical ? 'Historical' : prior ? 'Prior cycle' : '',
    `${fib.sourceTf} ${fib.scope} ${fib.kind} · ${fib.direction} ${source} · ${date}${time}`,
    fib.anchors.map(a => referencePrice.format(a.price)).join(' → '),
    autoFibPurpose(fib),
    fib.kind === 'FIB-P3' ? 'P1/P2 confirmed · projected P3 is not a target' : fib.status === 'developing' ? 'Preview: anchor not confirmed' : 'Anchors confirmed',
  ];
  const ratios = fib.kind === 'FIB-02' && appearance.fibDeepBand ? [0.5, 0.618]
    : fib.kind === 'FIB-03' && appearance.fibShallowBand ? [0.236, 0.382] : [];
  if (appearance.fibBands && ratios.length && fib.anchors.length === 2) {
    const prices = fibLevels(fib.anchors, ratios).map(level => level.price);
    const zone = fibOverlap(fib, structure?.boxes ?? [], Math.min(...prices), Math.max(...prices), cutoff);
    if (zone) parts.push((fib.status === 'developing' ? 'Provisional overlap with ' : 'Overlap with ') + overlapSource(zone));
  }
  return parts.filter(Boolean).join(' · ');
}

export function autoFibIntersectsViewport(
  fib: AutoFib, firstOpen: number, extend: boolean,
): boolean {
  const start = Math.min(...fib.anchors.map((anchor) => anchor.time));
  return extend || fib.anchors[fib.anchors.length - 1].time > Math.max(firstOpen, start);
}

export function resolveEffectiveOverlayStates(params: {
  overlays: LiveOverlayVisibility;
  appearance: ChartAppearance;
  timeframe: LiveTimeframe;
  structure: TimeframeStructureResult | null | undefined;
  cutoff: number;
  lastCandleCloseTime?: number;
  missingClose?: string;
  freshPlan?: StudyTradeSignal | null;
  viewport?: OverlayViewport;
}): EffectiveOverlayStates {
  const { overlays, appearance, timeframe, structure, cutoff, lastCandleCloseTime, freshPlan, viewport } = params;

  let autoFib: EffectiveOverlayDescriptor;
  if (!overlays.showFibs) {
    autoFib = {
      status: 'off',
      label: 'off',
      detail: 'Auto Fib is turned off in the Mode bar.',
    };
  } else {
    const enabledKinds = enabledFibKinds(appearance.fibKinds);
    const selection = appearance.fibSelection ?? 'auto';
    const fibKinds = selection === 'auto' ? enabledKinds : enabledKinds.filter(kind => kind === selection);
    const fibLayerBlocked =
      overlays.step2CheckMode ||
      !appearance.layers.fib.visible ||
      !appearance.layers.fib.sources.includes(timeframe) ||
      fibKinds.length === 0;
    if (fibLayerBlocked) {
      autoFib = {
        status: 'hidden-by-layers',
        label: 'hidden by Layers',
        detail: overlays.step2CheckMode
          ? `Hidden while Step 2 check mode (Parent only) is active on ${timeframe}.`
          : `Hidden by Layers (${timeframe} Auto Fib layer, source, or fib kinds disabled).`,
      };
    } else {
      const fibs = structure?.history?.limited ? [] : structure?.autoFibs ?? [];
      const currentFib = selectNativeAutoFib(
        fibs, timeframe, appearance, overlays.showHistoricalBoxes,
        lastCandleCloseTime ?? cutoff, cutoff,
      );
      const frameFib = viewport
        ? selectNativeAutoFib(
            fibs, timeframe, appearance, overlays.showHistoricalBoxes,
            viewport.lastClose, Math.min(cutoff, viewport.lastClose + 1),
          )
        : currentFib;
      if (viewport && currentFib && (!frameFib || !autoFibIntersectsViewport(frameFib, viewport.firstOpen, appearance.fibExtend))) {
        autoFib = {
          status: 'outside-viewport',
          label: 'outside viewport',
          detail: `Auto Fib anchors exist on ${timeframe} but are outside the visible chart range.`,
        };
      } else if (frameFib) {
        autoFib = {
          status: 'enabled',
          label: frameFib.historical ? 'historical' : frameFib.status === 'developing' ? 'levels pending' : 'enabled',
          detail: describeAutoFib(frameFib, appearance, structure, Math.min(cutoff, (viewport?.lastClose ?? cutoff) + 1)),
        };
      } else if (structure?.history?.limited) {
        autoFib = {
          status: 'waiting-for-anchors', label: 'limited history',
          detail: 'Limited history · Auto Fib needs a verified starting structure.',
        };
      } else if (!overlays.showHistoricalBoxes &&
          selectNativeAutoFib(fibs, timeframe, appearance, true, lastCandleCloseTime ?? cutoff, cutoff)) {
        autoFib = {
          status: 'waiting-for-anchors', label: 'history hidden',
          detail: `No current ${timeframe} ${fibKinds.join(' / ')} · enable history to see an older leg.`,
        };
      } else {
        autoFib = {
          status: 'waiting-for-anchors',
          label: 'waiting for anchors',
          detail: selection !== 'auto' ? 'No ' + autoFibPurpose({kind:selection}) + ' at this cutoff.' : `Waiting for confirmed ${timeframe} 3·1 roll, MSS, or A–E handoff anchors.`,
        };
      }
    }
  }

  let entrySlTp: EffectiveOverlayDescriptor;
  if (!overlays.showSignals) {
    entrySlTp = {
      status: 'off',
      label: 'off',
      detail: 'Entry / SL / TP is turned off in the Mode bar.',
    };
  } else {
    const signalsLayerOk =
      appearance.layers.signals.visible && appearance.layers.signals.sources.includes(timeframe);
    const anyPlanLineOk = (['entry', 'sl', 'tp1', 'tp2'] as const).some(
      (k) => appearance.layers[k].visible && appearance.layers[k].sources.includes(timeframe),
    );
    if (overlays.step2CheckMode || !signalsLayerOk || !anyPlanLineOk) {
      entrySlTp = {
        status: 'hidden-by-layers',
        label: 'hidden by Layers',
        detail: overlays.step2CheckMode
          ? `Hidden while Step 2 check mode (Parent only) is active on ${timeframe}.`
          : `Hidden by Layers (${timeframe} Model entries or Entry/SL/TP layer/source disabled).`,
      };
    } else if (params.missingClose) {
      entrySlTp = { status: 'waiting-for-close', label: 'waiting for close', detail: params.missingClose };
    } else if (freshPlan?.lifecycleState === 'waiting-next-open') {
      entrySlTp = {
        status: 'waiting-next-open', label: 'waiting next open',
        detail: 'The trigger closed. Waiting for the contiguous next open.',
      };
    } else if (freshPlan && eligibleStudyPlanLines(freshPlan).some(
      ({ key }) => appearance.layers[key].visible && appearance.layers[key].sources.includes(timeframe),
    )) {
      const stateTag = freshPlan.planStatus === 'watch' ? 'Watch' : 'Active';
      entrySlTp = {
        status: 'enabled',
        label: 'enabled',
        detail: `${timeframe} ${freshPlan.model} ${freshPlan.direction.toUpperCase()} (${stateTag}) · study only.`,
      };
    } else {
      entrySlTp = freshPlan ? {
        status: 'waiting-for-anchors',
        label: 'levels pending',
        detail: `No eligible ${timeframe} prices for the selected layers yet.`,
      } : {
        status: 'no-trigger',
        label: 'no current trigger',
        detail: `No current ${timeframe} setup meets the study display criteria at this cutoff.`,
      };
    }
  }

  return { autoFib, entrySlTp };
}

// A shared price alone cannot identify the owner of a sweep.
export function sweepKey(e: StructureEventMark) {
  return [e.kind, e.sourceTf, e.scope, e.direction, e.price, e.label, e.referenceTime ?? e.id].join('|');
}

export function visibleImportedMarks(items: CrossTfOverlayItem[], overlays: LiveOverlayVisibility, appearance: ChartAppearance) {
  if (overlays.step2CheckMode || !overlays.showCrossTfOverlays || !appearance.layers.imports.visible) return [];
  const visible = { parent: overlays.showParent123, local: overlays.showLocalAE, bos: overlays.showBos,
    mss: overlays.showMss, choch: true, sweep: overlays.showSweepsAndFailedMss,
    qml: overlays.showQmlBoxes, breaker: overlays.showBreakerBoxes };
  return items.filter(({ sourceTf, chartLayer, status }) =>
    overlays.crossTfSources.includes(sourceTf) && appearance.layers.imports.sources.includes(sourceTf) &&
    (status !== 'historical' || (overlays.showHistoricalBoxes && appearance.layers.historical.visible &&
      appearance.layers.historical.sources.includes(sourceTf))) &&
    (!chartLayer || (visible[chartLayer] && appearance.layers[chartLayer].visible &&
      appearance.layers[chartLayer].sources.includes(sourceTf))));
}

export function visibleContextAreas(areas: StructureBoxZone[], overlays: LiveOverlayVisibility, appearance: ChartAppearance) {
  return areas.filter(area => {
    const layer = appearance.layers[area.kind === 'QML' ? 'qml' : 'breaker'];
    const local = appearance.layers.local;
    return layer.visible && layer.sources.includes(area.sourceTf) &&
      (area.kind === 'QML' ? overlays.showQmlBoxes : overlays.showBreakerBoxes) &&
      (area.scope !== 'local' || (overlays.showLocalAE && local.visible && local.sources.includes(area.sourceTf)));
  });
}

/** Display the nearest edge of a known zone without inventing a time or price path. */
export function zoneStudyReference(area: Pick<StructureBoxZone, 'bottom' | 'top'>, close: number | undefined) {
  if (close == null || !Number.isFinite(close) || close <= 0 ||
      !Number.isFinite(area.bottom) || !Number.isFinite(area.top) || area.top < area.bottom) return undefined;
  const price = Math.max(area.bottom, Math.min(close, area.top));
  const delta = price - close;
  const percent = Math.abs(delta) / close * 100;
  const distance = delta === 0 ? (area.bottom === area.top ? 'at level' : 'inside zone')
    : `${percent < 0.01 ? '<0.01' : percent.toFixed(2)}% ${delta > 0 ? 'above' : 'below'}`;
  return { price, distance };
}

export function isReferenceCandle(c: LiveCandle, cutoff = Infinity) {
  return isCompleteStudyEvidenceBar(c) && getCloseBoundaryTimeMs(c.closeTime) <= cutoff &&
    (c.firstKnownTime == null || c.firstKnownTime <= cutoff);
}

/** A changing midpoint or an unfinished bar must never change the selected reference. */
export function lastReferenceCandle(candles: readonly LiveCandle[], cutoff = Infinity) {
  for (let i = candles.length - 1; i >= 0; i--) {
    const c = candles[i];
    if (isReferenceCandle(c, cutoff)) return c;
  }
}

const referencePrice = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 15 });

export function describeZoneReference(area?: StructureBoxZone, candle?: LiveCandle, cycleStart?: number) {
  if (!area || !candle || !isReferenceCandle(candle)) return;
  const ref = zoneStudyReference(area, candle.close);
  if (!ref) return;
  const level = area.top === area.bottom;
  const kind = area.kind === 'QML' ? 'QML' : 'breaker';
  const name = `${area.sourceTf} ${kind}${level ? ' level' : ''}`;
  const qualifier = `${area.status} ${name}`;
  const location = ref.price === candle.close ? (level ? 'at' : 'inside') : undefined;
  const price = referencePrice.format(candle.close);
  const closeUtc = new Date(getCloseBoundaryTimeMs(candle.closeTime)).toISOString().slice(11, 16) + ' UTC';
  const relation = location ? `${location} ${qualifier}` : `· ${qualifier} ${ref.distance}`;
  const bounds = level ? referencePrice.format(area.bottom)
    : `${referencePrice.format(area.bottom)}–${referencePrice.format(area.top)}`;
  return {
    price: ref.price,
    summary: `Chart context only · Last close ${price} ${relation} · ${closeUtc} · no entry`,
    caption: location ? `Last close ${location} ${name}` : `${name} ${ref.distance} last close`,
    details: [area.scope, bounds, area.direction, zoneHistory(area, cycleStart)].filter(Boolean).join(' · '),
  };
}

export function selectContextScenario(params: {
  showProjection: boolean;
  atLatest: boolean;
  step2CheckMode?: boolean;
  currentPlan: StudyTradeSignal | null | undefined;
  contextAreas: readonly StructureBoxZone[];
  parentDirection?: 'bullish' | 'bearish' | 'neutral';
  lastPrice?: number;
}): StructureBoxZone | undefined {
  const {
    showProjection,
    atLatest,
    step2CheckMode = false,
    currentPlan,
    contextAreas,
    parentDirection,
    lastPrice,
  } = params;
  if (!showProjection || !atLatest || step2CheckMode) return undefined;
  // A watch owns its scenario even while TP1 is pending or its stop is under review.
  if (currentPlan) return undefined;
  const expectedDir = parentDirection && parentDirection !== 'neutral' ? parentDirection : undefined;
  // Match the chart distance to the nearest visible boundary. A containing zone
  // has distance zero. Preserve the previous midpoint preference only for ties.
  if (lastPrice == null || !Number.isFinite(lastPrice) || lastPrice <= 0) return undefined;
  const gap = (area: StructureBoxZone) => Math.max(area.bottom - lastPrice, lastPrice - area.top, 0);
  const midpointGap = (area: StructureBoxZone) => Math.abs((area.top + area.bottom) / 2 - lastPrice);
  return contextAreas
    .filter(area => (!expectedDir || area.direction === expectedDir) &&
      Number.isFinite(area.bottom) && Number.isFinite(area.top) && area.bottom <= area.top)
    .sort((a, b) => gap(a) - gap(b) || midpointGap(a) - midpointGap(b))[0];
}

