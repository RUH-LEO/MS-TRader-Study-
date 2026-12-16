import { useState } from 'react';
import { Model6Evidence } from './Model6Evidence';
import { displayStructureText, sweepKey } from '../utils/chartDisplayModes';
import { stopSummary } from '../utils/studyScenario';
import { requiresStopReview } from '../utils/signalsAndOverlays';
import {
  AlertTriangle,
  ArrowUpRight,
  Compass,
  ExternalLink,
  Info,
  Layers,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import {
  LIVE_TIMEFRAMES,
  type LiveStudySettings,
  type LiveTimeframe,
  type SeriesContinuityReport,
  type StructureEventMark,
  type StudyTradeSignal,
  type TimeframeCapability,
  type TimeframeStructureResult,
  type WhyMarkTarget,
} from '../types/liveMarking';
import type { StudyRule } from '../types/study';
import {
  hasNoStudyEntry,
  isSignalCurrentLifecycleState,
  resolveSignalApprovalStatus,
  validatedStudyTp2,
  type Model6HtfContext,
} from '../utils/signalsAndOverlays';
import {
  classifyMarkForInspector,
  type InspectorEvidenceBadge,
} from '../utils/chartDisplayModes';

function formatPrice(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  if (abs >= 1000) return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (abs >= 10) return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
  if (abs >= 1) return n.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 4 });
  return n.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 6 });
}

function formatUtc(ms: number | null | undefined): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  const iso = new Date(ms).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

function getSelectedMarkId(target: WhyMarkTarget | null): string | null {
  if (!target) return null;
  return target.item.id;
}

export interface WhyMarkInspectorPanelProps {
  selectedMark: WhyMarkTarget | null;
  codebookRules: readonly StudyRule[];
  recentEvents?: readonly StructureEventMark[];
  limitedHistory?: boolean;
  studySettings?: LiveStudySettings;
  selectedCoin?: string;
  onClearSelection: () => void;
  onSelectEvent?: (event: StructureEventMark) => void;
  onJumpToRule?: (ruleId: string) => void;
}

export function WhyMarkInspectorPanel({
  selectedMark,
  codebookRules,
  recentEvents = [],
  limitedHistory,
  studySettings,
  selectedCoin,
  onClearSelection,
  onSelectEvent,
  onJumpToRule,
}: WhyMarkInspectorPanelProps) {
  if (!selectedMark) {
    const lastFive = [...recentEvents].slice(-5).reverse();
    return (
      <div className="rounded-lg border border-ivory-line bg-surface p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Info className="h-4 w-4 text-teal" aria-hidden="true" />
            <h3 className="font-display text-sm font-semibold text-ink">
              Why This Mark? Inspector
            </h3>
          </div>
          {lastFive.length > 0 && (
            <span className="font-mono text-[11px] text-ink-muted">
              Last {lastFive.length} confirmed events
            </span>
          )}
        </div>
        <p className="text-xs leading-relaxed text-ink-muted">
          Click any <span className="font-mono text-ink">1-2-3</span>,{' '}
          <span className="font-mono text-ink">A–E</span>,{' '}
          <span className="font-mono text-ink">{limitedHistory ? 'roll' : '3·1'}</span>,{' '}
          <span className="font-mono text-ink">QML</span>,{' '}
          <span className="font-mono text-ink">Breaker</span>,{' '}
          <span className="font-mono text-ink">Double top/bottom</span>,{' '}
          <span className="font-mono text-ink">BOS / MSS / CHoCH</span>,{' '}
          <span className="font-mono text-ink">MC</span>, or{' '}
          <span className="font-mono text-ink">M1–M8</span> badge on the chart or pick a confirmed event below to inspect rule ID, lecture timestamp, and closed-candle OHLCV evidence.
        </p>
        {lastFive.length > 0 && (
          <div className="divide-y divide-ivory-line/60 rounded border border-ivory-line">
            {lastFive.map((evt) => (
              <button
                key={evt.id}
                type="button"
                onClick={() => onSelectEvent?.(evt)}
                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left font-mono text-[11px] hover:bg-ivory"
              >
                <span className="font-semibold text-ink">
                  [{evt.sourceTf}] {displayStructureText(evt.label, limitedHistory)} ({evt.kind})
                </span>
                <span className="text-ink-muted tabular-nums">
                  {formatPrice(evt.price)} · {formatUtc(evt.confirmationTime ?? evt.time)}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  const rule = selectedMark.item.rule;
  const evidence = selectedMark.item.evidence;
  const matchedCodebookRule = codebookRules.find((r) => r.id === rule.ruleId);
  const classified = classifyMarkForInspector(selectedMark, codebookRules, {
    selectedCoin,
    studySettings,
  });

  const evidenceBadgeTone: Record<InspectorEvidenceBadge, string> = {
    CONFIRMED: 'border-teal/40 bg-teal-soft text-teal',
    DRAFT: 'border-amber/40 bg-amber-soft text-amber',
    UNRESOLVED: 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300',
    ILLUSTRATION: 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  };

  const approvalLabel = rule.kind === 'study-setting'
    ? 'Study setting'
    : rule.kind === 'unresolved'
      ? 'Unresolved'
      : matchedCodebookRule?.approvedForCodebook ? 'Approved' : 'Provisional';
  const ruleTagLabel = approvalLabel === 'Approved'
    ? '[Lecture rule]'
    : approvalLabel === 'Study setting'
      ? '[Study setting]'
      : approvalLabel === 'Unresolved' ? '[Unresolved – evidence]' : '[Lecture rule · provisional]';
  const ruleGrade = ['TQ', 'AC', 'DR', 'MC'].includes(rule.grade ?? '') ? rule.grade : 'Unresolved';

  const formatEvidenceCandleLine = (ev: typeof evidence[number] | undefined): string | null => {
    if (!ev) return null;
    return `${formatUtc(ev.openTime)} · O ${formatPrice(ev.open)} H ${formatPrice(ev.high)} L ${formatPrice(ev.low)} C ${formatPrice(ev.close)}`;
  };

  let title = '';
  let sourceTf: LiveTimeframe = '15m';
  let scopeLabel = 'parent';
  let statusLabel = '';
  let detailRows: Array<{ label: string; value: string }> = [];

  if (selectedMark.kind === 'point') {
    const p = selectedMark.item;
    sourceTf = p.sourceTf;
    scopeLabel = p.scope;
    statusLabel = p.status;
    title = `${p.scope === 'parent' ? 'Parent' : 'Local'} Point ${p.label} · ${p.direction.toUpperCase()}`;
    const source = evidence.find(ev => ev.openTime === p.extremeTime);
    const srcLine = formatEvidenceCandleLine(source) ?? formatUtc(p.extremeTime);
    const confEv = evidence.find((item) => item.openTime === p.confirmCandleOpenTime);
    const confLine =
      p.status === 'developing'
        ? 'Pending RT confirmation'
        : confEv
          ? `Opens ${formatUtc(confEv.openTime)} · closes ${formatUtc(p.confirmTime)} · O ${formatPrice(confEv.open)} H ${formatPrice(confEv.high)} L ${formatPrice(confEv.low)} C ${formatPrice(confEv.close)}`
          : formatUtc(p.confirmTime);
    detailRows = [
      { label: 'Source TF / Scope', value: `${p.sourceTf} · scope=${p.scope}` },
      { label: 'Status', value: p.status === 'confirmed' ? 'confirmed (body close)' : 'developing (pending RT)' },
      { label: 'Marked price', value: formatPrice(p.price) },
      ...(p.rawPrice == null ? [] : [{label: 'Raw wick', value: formatPrice(p.rawPrice)}]),
      ...(p.scope === 'local' && (p.label === 'D.2' || p.pointKey === 'D') ? [{label:'Evidence note',value:'D-close reference unresolved · short-clip evidence. FU04 16:56–17:35 uses the retracement after C.'}] : []),
      { label: 'Rule / Tag / Grade', value: `${rule.ruleId} · ${ruleTagLabel} · ${ruleGrade} · ${approvalLabel}` },
      { label: 'Source Candle (open + OHLC)', value: srcLine },
      ...(p.pivotConfirmTime == null ? [] : [{ label: 'Pivot confirmed', value: formatUtc(p.pivotConfirmTime) }]),
      { label: p.pivotConfirmTime == null ? 'Confirmation Candle' : 'P1 confirmed by BOS', value: confLine },
      ...(p.scope === 'parent' && p.extremeIdx === 0
        ? [{ label: 'Evidence note', value: 'Window start · earlier trend not visible [Unresolved – evidence]' }]
        : []),
      ...(p.pointKey === '2' && source &&
          (p.direction === 'bullish' ? source.close >= source.open : source.close <= source.open)
        ? [{ label: 'Evidence note', value: 'P2 candle colour edge case [Unresolved – evidence]' }]
        : []),
    ];
  } else if (selectedMark.kind === 'box') {
    const b = selectedMark.item;
    sourceTf = b.sourceTf;
    scopeLabel = b.scope;
    statusLabel = b.status;
    title = `${b.kind === 'QML' ? 'QML (Point 1)' : 'Breaker (Point 2)'} Zone · ${b.sourcePointLabel}`;
    const srcLine = formatEvidenceCandleLine(evidence.find(ev => ev.openTime === b.sourceCandleTime)) ?? formatUtc(b.sourceCandleTime);
    const revLine =
      formatEvidenceCandleLine(evidence.find(ev => ev.closeTime != null && (ev.closeTime + 1 === b.revealTime || ev.closeTime === b.revealTime))) ?? `${formatUtc(b.revealTime)} (${b.revealTime})`;
    detailRows = [
      { label: 'Source TF / Scope', value: `${b.sourceTf} · scope=${b.scope}${b.timeBasis ? ` · ${b.timeBasis}` : ''}` },
      { label: 'Status', value: b.status },
      { label: 'Box Bottom – Top', value: `${formatPrice(b.bottom)} – ${formatPrice(b.top)}` },
      ...(b.oversizedOverrideApplied && b.ordinaryBounds
        ? [{ label: 'Ordinary Open→Wick', value: `${formatPrice(b.ordinaryBounds.bottom)} – ${formatPrice(b.ordinaryBounds.top)}` }]
        : []),
      { label: 'Rule / Tag / Grade', value: `${rule.ruleId} · ${ruleTagLabel} · ${ruleGrade} · ${approvalLabel}` },
      { label: 'Source Candle (open + OHLC)', value: srcLine },
      { label: 'Reveal candle', value: revLine + ' · closes ' + formatUtc(b.revealTime) },
      ...(b.touchedAt ? [{ label: 'First Touch', value: formatUtc(b.touchedAt) }] : []),
      ...(b.invalidatedAt ? [{
        label: 'Stopped / Historical',
        value: 'Opens ' + formatUtc(b.endTime) + ' · closes ' + formatUtc(b.invalidatedAt) +
          (b.invalidationCandle ? ' · O ' + formatPrice(b.invalidationCandle.open) +
            ' H ' + formatPrice(b.invalidationCandle.high) + ' L ' + formatPrice(b.invalidationCandle.low) +
            ' C ' + formatPrice(b.invalidationCandle.close) : '') +
          (b.invalidationReason ? ' · ' + b.invalidationReason : ''),
      }] : []),
    ];
  } else if (selectedMark.kind === 'returnArea' || selectedMark.kind === 'doubleReturn') {
    const dz = selectedMark.item;
    const origin = selectedMark.kind === 'returnArea' ? selectedMark.item.sourcePointLabel : 'P3';
    sourceTf = dz.sourceTf;
    scopeLabel = 'parent-return';
    statusLabel = dz.status;
    const name = selectedMark.kind === 'returnArea' && selectedMark.item.kind !== 'DBL' ?
      selectedMark.item.kind === 'BRK' ? 'Breaker' : 'QML' : dz.direction === 'bullish' ? 'Double top' : 'Double bottom';
    title = origin + ' ' + name + ' return · study only';
    const srcLine = formatEvidenceCandleLine(evidence.find(ev => ev.openTime === dz.sourceCandleTime)) ?? formatUtc(dz.sourceCandleTime);
    detailRows = [
      { label: 'Source TF / Scope', value: `${dz.sourceTf} · parent (post-MSS)` },
      { label: 'Status', value: dz.status },
      { label: 'Zone Bottom – Top', value: `${formatPrice(dz.bottom)} – ${formatPrice(dz.top)}` },
      ...(dz.bigCandleApplied && dz.ordinaryBounds
        ? [{ label: 'Ordinary Open→Wick', value: `${formatPrice(dz.ordinaryBounds.bottom)} – ${formatPrice(dz.ordinaryBounds.top)}` }]
        : []),
      { label: 'Bounds Rule', value: dz.bigCandleApplied ? '2× 20-bar narrowing (close → wick)' : 'Source ' + origin + ' bounds' },
      { label: 'Source ' + origin + ' Candle', value: srcLine },
      ...(dz.touchedAt ? [{label:'First touch',value:formatUtc(dz.touchedAt)}] : []),
      { label: 'Revealed At MSS', value: formatUtc(dz.revealTime) },
      ...(dz.invalidatedAt ? [{
        label: 'Stopped / Cancelled',
        value: `${formatUtc(dz.invalidatedAt)} · ${dz.invalidationReason ?? 'Retired'}`,
      }] : []),
    ];
  } else if (selectedMark.kind === 'fvg') {
    const f = selectedMark.item;
    sourceTf = f.sourceTf;
    scopeLabel = 'fvg';
    statusLabel = f.status;
    title = `${f.direction === 'bullish' ? 'Bullish' : 'Bearish'} FVG (3-Candle Imbalance)`;
    const midEv = evidence.find((ev) => ev.openTime === f.middleCandleTime);
    const rightEv = evidence.find((ev) => ev.openTime === f.rightCandleTime);
    detailRows = [
      { label: 'Source TF / Scope', value: `${f.sourceTf} · outer-wick FVG` },
      { label: 'Status', value: f.status },
      { label: 'Gap Bottom – Top', value: `${formatPrice(f.bottom)} – ${formatPrice(f.top)}` },
      { label: 'Rule / Tag / Grade', value: `${rule.ruleId} · ${ruleTagLabel} · ${ruleGrade} · ${approvalLabel}` },
      { label: 'Middle Impulse Candle', value: formatEvidenceCandleLine(midEv) ?? formatUtc(f.middleCandleTime) },
      { label: 'Confirmed (3rd Close)', value: `${formatEvidenceCandleLine(rightEv) ?? formatUtc(f.rightCandleTime)} · reveals ${formatUtc(f.revealTime)}` },
      ...(f.touchedAt ? [{ label: 'First Touch', value: formatUtc(f.touchedAt) }] : []),
      ...(f.invalidatedAt ? [{
        label: 'Mitigated / Historical',
        value: `Closes ${formatUtc(f.invalidatedAt)} · ${f.invalidationReason ?? 'mitigated'}`,
      }] : []),
    ];
  } else if (selectedMark.kind === 'event') {
    const e = selectedMark.item;
    sourceTf = e.sourceTf;
    scopeLabel = e.scope;
    statusLabel = e.kind;
    title = `Event: ${e.label} (${e.kind})`;
    const firstEv = e.firstCloseTime ? evidence.find(ev => ev.openTime === e.firstCloseTime) : undefined;
    const secondEv = e.secondCloseTime ? evidence.find(ev => ev.openTime === e.secondCloseTime) : undefined;
    const p2Ev = e.referenceTime ? evidence.find(ev => ev.openTime === e.referenceTime) : undefined;
    detailRows = [
      { label: 'Source TF / Scope', value: `${e.sourceTf} · scope=${e.scope}` },
      { label: 'Direction', value: e.direction.toUpperCase() },
      { label: 'Break reference price', value: formatPrice(e.price) },
      ...(e.assumption ? [{ label: 'Detector Assumption', value: e.assumption }] : []),
      ...(p2Ev ? [{ label: 'Protected Level Candle', value: formatEvidenceCandleLine(p2Ev) ?? formatUtc(e.referenceTime) }] : []),
      ...(e.markedReferencePrice == null ? [] : [{ label: 'Filtered mark', value: formatPrice(e.markedReferencePrice) }]),
      ...(e.referenceTime == null ? [] : [{ label: 'Reference candle opens', value: formatUtc(e.referenceTime) }]),
      ...(e.firstCloseTime ? [{ label: '1st Close Candle', value: formatEvidenceCandleLine(firstEv) ?? formatUtc(e.firstCloseTime) }] : []),
      ...(e.secondCloseTime ? [{ label: '2nd Close Candle', value: formatEvidenceCandleLine(secondEv) ?? formatUtc(e.secondCloseTime) }] : []),
      ...(e.confirmationTime == null ? [] : [{ label: 'Confirmation candle closes', value: formatUtc(e.confirmationTime) }]),
      ...(e.kind === 'HANDOFF' ? [{ label: 'Evidence note', value: 'D-close reference unresolved · short-clip evidence.' }] : []),
      { label: 'Chart candle opens', value: formatUtc(e.candleOpenTime ?? e.time) },
    ];
  } else if (selectedMark.kind === 'mother') {
    const m = selectedMark.item;
    const isRedMother = m.direction === 'bullish';
    sourceTf = m.sourceTf;
    scopeLabel = 'rt-2';
    statusLabel = m.status === 'unresolved' ? `L03 case unresolved${m.unresolvedSubcase ? ` (${m.unresolvedSubcase})` : ''}` : m.status;
    title = `Mother Candle (${isRedMother ? 'Red after rise' : 'Green after fall'}) · ${m.status === 'unresolved' ? 'L03 case unresolved' : m.status.toUpperCase()}`;
    detailRows = [
      { label: 'Source Timeframe', value: `${m.sourceTf} · ${isRedMother ? 'Bullish impulse pullback' : 'Bearish impulse pullback'}` },
      { label: 'Mother Candle (UTC)', value: `${formatUtc(m.openTime)} · O ${formatPrice(m.openPrice)} / H ${formatPrice(m.highPrice)} / L ${formatPrice(m.lowPrice)}` },
      { label: 'Band (Open → Far)', value: `${formatPrice(m.openPrice)} → ${formatPrice(m.qualifyBoundaryPrice)}` },
      { label: 'Near Wick Tip', value: formatPrice(isRedMother ? m.highPrice : m.lowPrice) },
      { label: 'Decision Candle (UTC)', value: m.resolvedAt != null
        ? `Opens ${formatUtc(m.decisionCandleTime)} · closes ${formatUtc(m.resolvedAt)} · Close ${formatPrice(m.decisionClosePrice)}`
        : 'Pending closed decision candle' },
      { label: 'Qualify / Cancel Rule', value: `${m.rule.ruleId} · ${m.status === 'unresolved' ? 'L03 case unresolved (frozen)' : m.resolutionNote ?? m.status}` },
      ...(m.unresolvedReadings ? [
        { label: 'Open Reading', value: m.unresolvedReadings[0] },
        { label: 'Tip Reading', value: m.unresolvedReadings[1] },
      ] : []),
      ...(m.formingNote ? [{ label: 'Forming Bar Note', value: m.formingNote }] : []),
      { label: 'Wording Provenance', value: 'MC / dashed tip line / L03-R05 labels: [App wording — not a lecture rule]' },
    ];
  } else {
    const s = selectedMark.item;
    const tp2 = validatedStudyTp2(s);
    const noEntry = hasNoStudyEntry(s);
    sourceTf = s.timeframe;
    scopeLabel = 'signal';
    const lifecycleState = s.lifecycleState ?? 'active';
    const approvalStatus = resolveSignalApprovalStatus(s);
    statusLabel = `${lifecycleState} · ${approvalStatus}`;
    const pipKey = selectedCoin ?? 'BTC';
    const pipSetting = studySettings?.pipSizes?.[pipKey];
    title = `${s.modelTitle} (${s.direction.toUpperCase()})`;
    detailRows = [
      { label: 'Lifecycle / Scope', value: `${lifecycleState} · ${approvalStatus} · ${s.timeBasis ?? 'provider-native'}` },
      ...(s.lifecycleReason ? [{ label: 'Lifecycle Reason', value: s.lifecycleReason }] : []),
      ...(s.resolvedAt ? [{ label: 'Resolved At', value: formatUtc(s.resolvedAt) }] : []),
      ...(s.expectedNextOpenTime != null ? [{ label:'Scheduled candle open',value:formatUtc(s.expectedNextOpenTime) }] : []),
      ...(s.ambiguousOrderReason ? [{ label: 'Intrabar Order Note', value: s.ambiguousOrderReason }] : []),
      { label: 'Plan evidence', value: s.notes },
      ...(s.triggerCandleTime != null && s.triggerConfirmedAt != null ? [
        { label: 'Trigger bar', value: formatUtc(s.triggerCandleTime) + ' · closed ' + formatUtc(s.triggerConfirmedAt) },
        { label: 'Entry reference', value: noEntry ? 'No entry' : s.entryTiming === 'next-open'
          ? !Number.isFinite(s.entryPrice) || s.lifecycleState === 'waiting-next-open'
            ? 'Scheduled next open ' + formatUtc(s.time) + ' · no verified entry'
            : 'Observed next open ' + formatUtc(s.time)
          : 'Touch known by candle close ' + formatUtc(s.triggerConfirmedAt) + ' · exact intrabar time unknown' },
      ] : []),
      { label: 'Entry Price / Zone', value: `${noEntry ? 'No entry · planned zone' : formatPrice(s.entryPrice)} (${s.entryZone[0] === s.entryZone[1] ? 'single level' : formatPrice(s.entryZone[0]) + '–' + formatPrice(s.entryZone[1])})` },
      { label: 'Stop Loss', value: formatPrice(s.stopLoss) },
      ...(s.stopEvidence ? [{ label: 'Stop source', value: stopSummary(s) },
        { label: 'Stop known', value: formatUtc(s.stopEvidence.revealTime) },
        { label: 'Stop evidence', value: s.stopEvidence.reviewReason ?? s.stopEvidence.statusAtTrigger }] : []),
      { label: 'Pip Setting', value: pipSetting != null ? `${pipSetting} (${pipKey} · ${studySettings?.stopBufferPips ?? 3} pips)` : `Structural stop · ${pipKey} pip not set` },
      { label: 'TP1 / TP2', value: `${formatPrice(s.tp1)} (${s.tp1Label}) · ${tp2 !== undefined ? `${formatPrice(tp2)} (${s.tp2Label})` : 'TP2 pending'}` },
      { label: 'R:R & HTF', value: requiresStopReview(s) ? 'Stop unverified · R withheld' : noEntry ? `Not scored · Context ${s.htfContextTf}` : s.planReason ?? `${s.riskReward ?? '—'}:1 · Context ${s.htfContextTf}` },
    ];
  }

  const sweeps = selectedMark.kind === 'event' && selectedMark.item.kind === 'SWEEP'
    ? recentEvents.filter(e => sweepKey(e) === sweepKey(selectedMark.item)) : [];
  return (
    <div className="rounded-lg border border-ivory-line bg-surface p-4 space-y-3">
      {sweeps.length > 1 && <div className="flex flex-wrap items-center gap-2 text-xs">
        <strong>Same reference · sweep opens</strong>
        {sweeps.map(e => <button key={e.id} type="button" className="rounded border px-2 py-1"
          aria-pressed={e.id === selectedMark.item.id} onClick={() => onSelectEvent?.(e)}>{formatUtc(e.time)}</button>)}
      </div>}
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
            <span className="rounded border border-active-tab-border bg-active-tab px-1.5 py-0.5 font-semibold text-active-tab-fg">
              {sourceTf} · scope={scopeLabel}
            </span>
            <span
              className={`rounded border px-1.5 py-0.5 font-semibold ${evidenceBadgeTone[classified.evidenceBadge]}`}
            >
              {classified.evidenceBadge}
            </span>
            <span className="font-semibold text-teal">{rule.ruleId}</span>
            <span className="text-ink-muted">{rule.lecture}</span>
            <span
              className={
                rule.kind === 'teacher-rule'
                  ? 'text-teal font-semibold'
                  : 'text-amber font-semibold'
              }
            >
              {ruleTagLabel} · Grade: {ruleGrade} · {statusLabel}
            </span>
          </div>
          <h3 className="mt-1 font-display text-sm font-semibold text-ink">
            {displayStructureText(title, limitedHistory)}
          </h3>
          {limitedHistory && <p className="text-xs text-amber">Limited history · roll count unavailable</p>}
        </div>
        <button
          type="button"
          onClick={onClearSelection}
          className="rounded border border-ivory-line p-1 text-ink-muted hover:bg-ivory-muted hover:text-ink"
          aria-label="Close mark inspector"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <p className="rounded border border-ivory-line bg-ivory/70 px-3 py-2 text-xs leading-relaxed text-ink">
        {displayStructureText(rule.summary, limitedHistory)}
      </p>

      {/* §5 Grounded Why-This-Mark Structure */}
      <div className="grid grid-cols-1 gap-1.5 rounded-md border border-ivory-line/80 bg-ivory/40 p-2.5 text-xs sm:grid-cols-2">
        <div className="sm:col-span-2">
          <span className="font-semibold text-ink-muted">Meaning &amp; Trigger: </span>
          <span className="text-ink">{displayStructureText(classified.meaning, limitedHistory)} {displayStructureText(classified.triggerReason, limitedHistory)}</span>
        </div>
        <div>
          <span className="font-semibold text-ink-muted">Origin: </span>
          <span className="font-mono text-[11px] text-ink">{displayStructureText(classified.originDescription, limitedHistory)}</span>
        </div>
        <div>
          <span className="font-semibold text-ink-muted">Exact Bounds: </span>
          <span className="font-mono text-[11px] text-ink tabular-nums">{classified.exactBounds}</span>
        </div>
        <div>
          <span className="font-semibold text-ink-muted">
            {selectedMark.kind === 'mother' ? 'Mother / Decision close' : 'Formation / Confirmation'}: </span>
          <span className="font-mono text-[11px] text-ink tabular-nums">
            {classified.formationUtc ?? '—'} → {classified.confirmationUtc ?? 'Pending'}
          </span>
        </div>
        <div>
          <span className="font-semibold text-ink-muted">Grounded Lecture Ref: </span>
          <span className="font-mono text-[11px] text-ink">
            {classified.groundedLectureRef ?? 'Unverified / app setting (timestamp omitted)'}
          </span>
        </div>
        <div className="sm:col-span-2">
          <span className="font-semibold text-ink-muted">Validity / Invalidation: </span>
          <span className="text-ink">{classified.validityStatus} — {classified.invalidationCondition}</span>
        </div>
        {classified.incompleteConditions.length > 0 && (
          <div className="sm:col-span-2 rounded border border-amber/35 bg-amber-soft/60 px-2.5 py-1.5 text-[11px] text-ink">
            <span className="font-semibold text-amber">Open / Incomplete Conditions: </span>
            {classified.incompleteConditions.join(' · ')}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {detailRows.map((row) => (
          <div
            key={row.label}
            className="flex items-center justify-between gap-2 rounded border border-ivory-line/70 px-2.5 py-1.5 text-xs"
          >
            <span className="text-ink-muted">{row.label}</span>
            <span className="font-mono font-semibold text-ink tabular-nums text-right">
              {row.value}
            </span>
          </div>
        ))}
      </div>

      {evidence.length > 0 && (
        <div className="space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
            Candle Evidence ({evidence.length})
          </div>
          <div className="max-h-40 overflow-y-auto divide-y divide-ivory-line/60 rounded border border-ivory-line">
            {evidence.map((ev, idx) => (
              <div
                key={`${ev.role}-${ev.openTime}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] font-mono tabular-nums"
              >
                <div>
                  <span className="font-semibold text-ink">{displayStructureText(ev.role, limitedHistory)}</span>{' '}
                  <span className="text-ink-muted">{formatUtc(ev.openTime)}</span>
                </div>
                <div className="text-ink-muted">
                  O {formatPrice(ev.open)} · H {formatPrice(ev.high)} · L{' '}
                  {formatPrice(ev.low)} · C{' '}
                  <span className="font-semibold text-ink">{formatPrice(ev.close)}</span>{' '}
                  <span className={ev.isClosed ? 'text-teal' : 'text-amber'}>
                    {ev.isClosed ? 'CLOSED' : 'FORMING'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {matchedCodebookRule && onJumpToRule && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => onJumpToRule(matchedCodebookRule.id)}
            className="inline-flex items-center gap-1.5 rounded border border-teal/40 bg-teal-soft px-2.5 py-1 text-xs font-semibold text-teal hover:bg-teal hover:text-accent-fg transition-colors"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>Open {matchedCodebookRule.id} in Study Desk</span>
          </button>
        </div>
      )}
    </div>
  );
}

export interface StudySignalsPanelProps {
  primaryTf: LiveTimeframe;
  model6Context: Model6HtfContext;
  signals: StudyTradeSignal[];
  currentPlan?: StudyTradeSignal | null;
  signalsHiddenBySettings?: boolean;
  continuityReport?: SeriesContinuityReport | null;
  selectedMarkId: string | null;
  onSelectSignal: (signal: StudyTradeSignal) => void;
}

export function StudySignalsPanel({
  primaryTf,
  model6Context,
  signals,
  currentPlan,
  signalsHiddenBySettings = false,
  continuityReport,
  selectedMarkId,
  onSelectSignal,
}: StudySignalsPanelProps) {
  const recentSignals = [...signals].reverse();

  return (
    <div className="rounded-lg border border-ivory-line bg-surface p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-teal" aria-hidden="true" />
          <h3 className="font-display text-sm font-semibold text-ink">
            Model 6 Context &amp; Study/Paper Signals ({primaryTf})
          </h3>
        </div>
        <span className="font-mono text-[11px] font-semibold text-amber">
          PAPER STUDY ONLY · NO ORDERS
        </span>
      </div>

      {/* Model 6 Context Only Banner — Never emits an entry signal */}
      <div className="rounded-md border border-ivory-line bg-ivory px-3 py-2 text-xs space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono font-semibold text-ink">
            Model 6 · HTF Context Only ({model6Context.htfTf})
          </span>
          <span
            className={`font-mono text-[11px] font-semibold ${
              model6Context.direction === 'bullish'
                ? 'text-teal'
                : model6Context.direction === 'bearish'
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-ink-muted'
            }`}
          >
            Bias · {model6Context.available===false ? 'Unavailable' : model6Context.direction.toUpperCase()}
          </span>
        </div>
        <p className="text-ink-muted leading-relaxed">{model6Context.summary}</p>
        <p className="font-mono text-[10px] text-amber">
          {model6Context.h4CancelRuleLabel}
        </p>
        <Model6Evidence context={model6Context} />
      </div>

      {continuityReport && (continuityReport.gapCount > 0 || continuityReport.incompleteBarCount > 0) && (
        <div className="rounded-md border border-amber/35 bg-amber-soft px-3 py-1.5 font-mono text-[11px] text-ink">
          Series continuity ({continuityReport.timeframe} · {continuityReport.timeBasis}): {continuityReport.gapCount} gap(s), {continuityReport.incompleteBarCount} partial/incomplete bar(s) kept non-confirmed.
          {Boolean(continuityReport.conflictBarCount) && ` Conflicting closed prices: ${continuityReport.conflictBarCount} bar(s) withheld.`}
        </div>
      )}

      {signalsHiddenBySettings && (
        <div className="rounded-md border border-ivory-line bg-ivory px-3 py-1.5 font-mono text-[11px] text-ink-muted">
          Signal pins &amp; Entry/SL/TP chart lines are currently hidden by display settings ({primaryTf}) — study plans below remain computed.
        </div>
      )}

      {recentSignals.length === 0 ? (
        <div className="rounded-md border border-dashed border-ivory-line px-3 py-5 text-center text-xs text-ink-muted">
          No eligible M1–M5, M7, or M8 study setups confirmed on closed {primaryTf} candles yet.
          Forming candles never trigger study signals.
        </div>
      ) : (
        <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
          {recentSignals.map((sig) => {
            const isSelected = selectedMarkId === sig.id;
            const isLong = sig.direction === 'long';
            const lifecycleState = sig.lifecycleState ?? 'active';
            const approval = resolveSignalApprovalStatus(sig);
            const isCurrent = currentPlan?.id === sig.id && isSignalCurrentLifecycleState(lifecycleState);
            const lifecycleLabel = isCurrent
              ? lifecycleState === 'waiting-next-open' ? 'Waiting Next Open'
                : sig.planStatus === 'watch' ? 'Current · Watch' : 'Current · Active'
              : isSignalCurrentLifecycleState(lifecycleState) ? 'Review only' : `Historical · ${lifecycleState}`;
            return (
              <button
                key={sig.id}
                type="button"
                onClick={() => onSelectSignal(sig)}
                className={`w-full rounded-md border p-2.5 text-left transition-colors ${
                  isSelected
                    ? 'border-teal bg-ivory'
                    : isCurrent
                      ? 'border-teal/50 bg-teal-soft/20 hover:bg-ivory/60'
                      : 'border-ivory-line bg-surface hover:bg-ivory/60'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`font-mono text-xs font-bold ${
                        !isCurrent ? 'text-ink-muted' : isLong ? 'text-teal' : 'text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {sig.model} {isLong ? 'LONG' : 'SHORT'}
                      {sig.planStatus === 'invalid' ? ' · INVALID' : isCurrent && sig.planStatus === 'watch' && lifecycleState !== 'waiting-next-open' ? ' · WATCH' : ''}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                        isCurrent && lifecycleState === 'waiting-next-open'
                          ? 'bg-amber-soft text-amber'
                          : isCurrent
                            ? 'bg-teal-soft text-teal'
                            : 'bg-ivory-muted text-ink-muted'
                      }`}
                    >
                      {lifecycleLabel}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                        approval === 'provisional'
                          ? 'border border-amber/35 bg-amber-soft text-amber'
                          : approval === 'approved'
                            ? 'border border-teal/35 bg-teal-soft text-teal'
                            : 'bg-ivory text-ink-muted'
                      }`}
                    >
                      {approval === 'provisional' ? 'Provisional · Draft' : approval}
                    </span>
                    <span className="text-xs font-semibold text-ink">
                      {sig.modelTitle}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                    {sig.newsCaution && (
                      <span className="inline-flex items-center gap-1 rounded bg-amber-soft px-1.5 py-0.5 font-semibold text-amber">
                        <AlertTriangle className="h-3 w-3" />
                        L18 News Window
                      </span>
                    )}
                    <span className="text-ink-muted">{formatUtc(sig.time)}</span>
                  </div>
                </div>

                <div className="mt-1.5 grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums sm:grid-cols-4">
                  <div>
                    <span className="text-ink-muted">Entry </span>
                    <span className="font-semibold text-ink">
                      {hasNoStudyEntry(sig) ? 'No entry' : formatPrice(sig.entryPrice)}
                    </span>
                  </div>
                  <div>
                    <span className="text-ink-muted">SL </span>
                    <span className="font-semibold text-rose-700 dark:text-rose-400">
                      {formatPrice(sig.stopLoss)}
                    </span>
                  </div>
                  <div>
                    <span className="text-ink-muted">TP1 </span>
                    <span className="font-semibold text-teal">
                      {Number.isFinite(sig.tp1) ? formatPrice(sig.tp1) : sig.tp1Label || 'TP1 pending'}
                    </span>
                  </div>
                  <div>
                    <span className="text-ink-muted">R:R </span>
                    <span className="font-semibold text-ink">{requiresStopReview(sig) ? 'Stop unverified' : sig.riskReward == null ? '—' : `${sig.riskReward}:1`}</span>
                  </div>
                </div>

                <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
                  <span>
                    {sig.lifecycleReason ?? sig.planReason ?? sig.rule.summary}
                    {sig.resolvedAt ? ` · Closed ${formatUtc(sig.resolvedAt)}` : ''}
                  </span>
                  <span className="font-mono shrink-0 text-teal">
                    {sig.rule.ruleId} · {sig.rule.lecture}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export interface CrossTfMatrixPanelProps {
  selectedTimeframe: LiveTimeframe;
  capabilities: Record<LiveTimeframe, TimeframeCapability>;
  structuresByTf: Partial<Record<LiveTimeframe, TimeframeStructureResult>>;
  signalsByTf: Partial<Record<LiveTimeframe, StudyTradeSignal[]>>;
  continuityByTf?: Partial<Record<LiveTimeframe, SeriesContinuityReport>>;
  syncingMatrix: boolean;
  onSelectTimeframe: (tf: LiveTimeframe) => void;
  onSyncAllMatrix: () => void;
}

export function CrossTfMatrixPanel({
  selectedTimeframe,
  capabilities,
  structuresByTf,
  signalsByTf,
  continuityByTf,
  syncingMatrix,
  onSelectTimeframe,
  onSyncAllMatrix,
}: CrossTfMatrixPanelProps) {
  return (
    <div className="rounded-lg border border-ivory-line bg-surface p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-teal" aria-hidden="true" />
          <h3 className="font-display text-sm font-semibold text-ink">
            Cross-TF Event Matrix (1m – 1M)
          </h3>
        </div>
        <button
          type="button"
          onClick={onSyncAllMatrix}
          disabled={syncingMatrix}
          className="inline-flex items-center gap-1.5 rounded border border-ivory-line bg-ivory px-2.5 py-1 text-xs font-semibold text-ink hover:bg-ivory-muted disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3 w-3 ${syncingMatrix ? 'animate-spin text-teal' : ''}`}
          />
          <span>{syncingMatrix ? 'Syncing matrix...' : 'Sync all 11 TFs'}</span>
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left font-mono text-[11px] tabular-nums">
          <thead>
            <tr className="border-b border-ivory-line text-ink-muted">
              <th className="py-1.5 pr-2 font-semibold">TF</th>
              <th className="py-1.5 px-2 font-semibold">Source</th>
              <th className="py-1.5 px-2 font-semibold">Bias</th>
              <th className="py-1.5 px-2 font-semibold">1-2-3</th>
              <th className="py-1.5 px-2 font-semibold">A–E</th>
              <th className="py-1.5 px-2 font-semibold">QML / BRK</th>
              <th className="py-1.5 px-2 font-semibold">BOS / MSS / CHoCH</th>
              <th className="py-1.5 px-2 font-semibold">Study records</th>
              <th className="py-1.5 pl-2 font-semibold">Last closed UTC</th>
              <th className="py-1.5 pl-2 font-semibold">Latest Event</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ivory-line/60">
            {LIVE_TIMEFRAMES.map((tf) => {
              const cap = capabilities[tf];
              const res = structuresByTf[tf];
              const cont = continuityByTf?.[tf];
              const sigCount = signalsByTf[tf]?.length ?? 0;
              const isCurrent = tf === selectedTimeframe;
              const latestEvt = res?.events[res.events.length - 1];
              const unavailable = cap.mode === 'unavailable';
              const basisLabel = res?.timeBasis ?? (cap.mode === 'aggregated' ? 'calendar-resampled' : 'provider-native');

              return (
                <tr
                  key={tf}
                  onClick={() => {
                    if (!unavailable) onSelectTimeframe(tf);
                  }}
                  className={
                    unavailable
                      ? 'text-ink-muted/45 cursor-not-allowed'
                      : isCurrent
                        ? 'bg-teal-soft/50 cursor-pointer'
                        : 'hover:bg-ivory cursor-pointer'
                  }
                >
                  <td className="py-1.5 pr-2 font-bold text-ink">
                    <span className="inline-flex items-center gap-1">
                      <span>{tf}</span>
                      {isCurrent && (
                        <ArrowUpRight className="h-3 w-3 text-teal" aria-hidden="true" />
                      )}
                    </span>
                  </td>
                  <td className="py-1.5 px-2 text-ink-muted">
                    {unavailable
                      ? 'unavailable'
                      : cap.mode === 'aggregated'
                        ? `agg ${cap.sourceTimeframe} (${basisLabel})`
                        : `native (${basisLabel})`}
                    {cont && (cont.gapCount > 0 || cont.incompleteBarCount > 0)
                      ? ` · ${cont.gapCount}g/${cont.incompleteBarCount}p`
                      : ''}
                  </td>
                  <td className="py-1.5 px-2">
                    {res ? (
                      <span
                        className={
                          res.parentDirection === 'bullish'
                            ? 'font-semibold text-teal'
                            : res.parentDirection === 'bearish'
                              ? 'font-semibold text-rose-700 dark:text-rose-400'
                              : 'text-ink-muted'
                        }
                      >
                        {res.parentDirection.toUpperCase()}
                        {res.history?.limited && <span className="block text-amber">Limited history</span>}
                        {res.pendingMss && <span className="block text-amber">{res.pendingMss.direction} MSS pending 1/2</span>}
                      </span>
                    ) : (
                      <span className="text-ink-muted">lazy</span>
                    )}
                  </td>
                  <td className="py-1.5 px-2">
                    {res ? res.counts.confirmedParentPoints : '—'}
                  </td>
                  <td className="py-1.5 px-2">{res ? res.counts.aePoints : '—'}</td>
                  <td className="py-1.5 px-2">
                    {res ? `${res.counts.activeQml}/${res.counts.activeBreaker}` : '—'}
                  </td>
                  <td className="py-1.5 px-2">
                    {res ? `${res.counts.bos}/${res.counts.mss}/${res.counts.choch ?? 0}` : '—'}
                  </td>
                  <td className="py-1.5 px-2 font-semibold text-ink">
                    {res ? sigCount : '—'}
                  </td>
                  <td className="py-1.5 pl-2 text-ink-muted">{res?.lastClosedTime ? formatUtc(res.lastClosedTime) : '—'}</td>
                  <td className="py-1.5 pl-2 text-ink-muted max-w-[200px] truncate">
                    {latestEvt
                      ? `${displayStructureText(latestEvt.label, res?.history?.limited)} · ${formatPrice(latestEvt.price)}`
                      : res?.emptyReason ?? (res ? 'No events yet' : 'Click TF to load')}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export interface StudySettingsDrawerProps {
  settings: LiveStudySettings;
  newsWindowsInput: string;
  onUpdateSettings: (patch: Partial<LiveStudySettings>) => void;
  onUpdateNewsWindowsInput: (value: string) => void;
  onResetDefaults: () => void;
}

export function StudySettingsDrawer({
  settings,
  newsWindowsInput,
  onUpdateSettings,
  onUpdateNewsWindowsInput,
  onResetDefaults,
}: StudySettingsDrawerProps) {
  const [showNote, setShowNote] = useState(false);

  return (
    <div className="border-t border-ivory-line pt-3 text-xs space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Compass className="h-3.5 w-3.5 text-amber" aria-hidden="true" />
          <span className="font-semibold text-ink">
            Open-Question &amp; Study Rule Settings
          </span>
          <span className="font-mono text-[11px] font-semibold text-amber">
            user setting – not a teacher rule
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowNote((n) => !n)}
            className="text-[11px] font-medium text-teal hover:underline"
          >
            {showNote ? 'Hide provenance note' : 'Why these toggles exist'}
          </button>
          <button
            type="button"
            onClick={onResetDefaults}
            className="rounded border border-ivory-line bg-ivory px-2 py-0.5 text-[11px] font-medium text-ink hover:bg-ivory-muted"
          >
            Reset defaults
          </button>
        </div>
      </div>

      {showNote && (
        <div className="rounded border border-amber/30 bg-amber-soft px-3 py-2 text-[11px] leading-relaxed text-ink">
          Every choice below corresponds to an unresolved Open Question or study-only filter in the MS Trader Course Codebook (e.g., OQ-01 Inside Bar cancel boundary, OQ-02 boundary equality, L17 oversized wick filter, L10 TP1 priority, and L18 news caution window). None of these invent a teacher rule.
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="space-y-1">
          <span className="block font-medium text-ink-muted">
            RT Confirmation Mode <span className="text-amber">(study setting)</span>
          </span>
          <select
            value={settings.rtRuleMode}
            onChange={(e) =>
              onUpdateSettings({
                rtRuleMode: e.target.value as LiveStudySettings['rtRuleMode'],
              })
            }
            className="w-full rounded border border-ivory-line bg-ivory px-2 py-1 text-xs text-ink"
          >
            <option value="codebook-l03">L03 Codebook OR Rules (2c / Mom / Engulf)</option>
            <option value="two-candle-only">Strict 2-Candle Close Only</option>
          </select>
        </label>

        <label className="space-y-1">
          <span className="block font-medium text-ink-muted">
            OQ-01 Mother Candle Cancel <span className="text-amber">(unresolved)</span>
          </span>
          <select
            value={settings.motherCancelBoundary}
            onChange={(e) =>
              onUpdateSettings({
                motherCancelBoundary: e.target.value as LiveStudySettings['motherCancelBoundary'],
              })
            }
            className="w-full rounded border border-ivory-line bg-ivory px-2 py-1 text-xs text-ink"
          >
            <option value="open">Optional open cancel (Decision 4 keeps unresolved)</option>
            <option value="extreme-wick">Close beyond Mother Near Wick Tip</option>
          </select>
        </label>

        <label className="space-y-1">
          <span className="block font-medium text-ink-muted">
            OQ-02 Exact Boundary Touch <span className="text-amber">(unresolved)</span>
          </span>
          <select
            value={settings.equalBoundaryCounts ? 'include' : 'strict'}
            onChange={(e) =>
              onUpdateSettings({ equalBoundaryCounts: e.target.value === 'include' })
            }
            className="w-full rounded border border-ivory-line bg-ivory px-2 py-1 text-xs text-ink"
          >
            <option value="strict">Strict &lt; / &gt; required (default)</option>
            <option value="include">Exact equality &lt;= / &gt;= counts</option>
          </select>
        </label>

        <label className="space-y-1">
          <span className="block font-medium text-ink-muted">
            L10 First TP Priority <span className="text-amber">(study setting)</span>
          </span>
          <select
            value={settings.firstTpRule}
            onChange={(e) =>
              onUpdateSettings({
                firstTpRule: e.target.value as LiveStudySettings['firstTpRule'],
              })
            }
            className="w-full rounded border border-ivory-line bg-ivory px-2 py-1 text-xs text-ink"
          >
            <option value="h4-p3">H4 Point 3 (L10 default)</option>
            <option value="h1-area">H1 Opposing Area first</option>
          </select>
        </label>

        <div className="space-y-1 text-xs">
          <strong>L10 confirmation</strong>
          <p>At an opposing H4 level, the setup watches for an M5 CHoCH in the H4 direction. Entry then follows the qualifying M5 model.</p>
          <p>One H4 close beyond the area before CHoCH cancels that pending setup. Two consecutive H4 closes through protected H4 P2 confirm H4 MSS.</p>
        </div>

        <div className="space-y-1.5">
        <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-ink">
            <input
              type="checkbox"
              checked={settings.wickFilterEnabled}
              onChange={(e) =>
                onUpdateSettings({ wickFilterEnabled: e.target.checked })
              }
            />
            <span>L17 Oversized Wick Filter</span>
          </label>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={10}
              step={0.5}
              disabled={!settings.wickFilterEnabled}
              value={settings.wickMaxMultipleOfBody}
              onChange={(e) =>
                onUpdateSettings({
                  wickMaxMultipleOfBody: Math.max(1, Number(e.target.value) || 2.5),
                })
              }
              className="w-20 rounded border border-ivory-line bg-ivory px-2 py-1 font-mono text-xs disabled:opacity-50"
            />
            <span className="text-[11px] text-ink-muted">× candle body max</span>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="space-y-1 block">
            <span className="block font-medium text-ink-muted">
              L10 CHoCH Detector Mode <span className="text-amber">(unresolved · study setting)</span>
            </span>
            <select
              value={settings.chochDetector ?? 'unselected'}
              onChange={(e) =>
                onUpdateSettings({
                  chochDetector: e.target.value as LiveStudySettings['chochDetector'],
                })
              }
              className="w-full rounded border border-ivory-line bg-ivory px-2 py-1 text-xs text-ink"
            >
              <option value="unselected">Unselected (default · emits no CHoCH)</option>
              <option value="assume-two-close">Assumption: 2 consecutive closes</option>
              <option value="assume-one-close">Assumption: 1 close beyond P2</option>
            </select>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-ink">
            <input
              type="checkbox"
              checked={settings.boxInvalidation}
              onChange={(e) =>
                onUpdateSettings({ boxInvalidation: e.target.checked })
              }
            />
            <span>Box Invalidation [Study setting]</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-ink">
            <input
              type="checkbox"
              checked={settings.bInvalidates}
              onChange={(e) =>
                onUpdateSettings({ bInvalidates: e.target.checked })
              }
            />
            <span>L03 Mother (b) Invalidates [Study setting]</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-ink">
            <input
              type="checkbox"
              checked={Boolean(settings.doubleTopTwoWickDetector)}
              onChange={(e) =>
                onUpdateSettings({ doubleTopTwoWickDetector: e.target.checked })
              }
            />
            <span>Two-Wick Double Top/Bottom [Study setting, off]</span>
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-ink">
            <input
              type="checkbox"
              checked={settings.oversizedZoneOverride !== false}
              onChange={(e) =>
                onUpdateSettings({ oversizedZoneOverride: e.target.checked })
              }
            />
            <span>2× 20-bar Oversized Zone Narrowing [Research assumption]</span>
          </label>
        </div>

        <div className="space-y-1">
          <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-ink">
            <input
              type="checkbox"
              checked={settings.newsFilterEnabled}
              onChange={(e) =>
                onUpdateSettings({ newsFilterEnabled: e.target.checked })
              }
            />
            <ShieldAlert className="h-3.5 w-3.5 text-amber" />
            <span>L18 News Caution Window</span>
          </label>
          <input
            type="text"
            disabled={!settings.newsFilterEnabled}
            value={newsWindowsInput}
            onChange={(e) => onUpdateNewsWindowsInput(e.target.value)}
            placeholder="UTC ISO e.g. 2026-12-08T13:30Z"
            className="w-full rounded border border-ivory-line bg-ivory px-2 py-1 font-mono text-[11px] text-ink disabled:opacity-50"
          />
        </div>
      </div>
    </div>
  );
}

export { getSelectedMarkId };
