import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BookmarkPlus,
  CheckCircle2,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  FileUp,
  HelpCircle,
  MessageSquare,
  Pin,
  Play,
  RotateCcw,
  ShieldAlert,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  ChartMomentCandle,
  ChartMomentV1,
  ImportedChartMomentRecord,
} from '../types/exchange';
import type { MarkingPointSlot, PointMarking, StudyDeskState } from '../types/study';
import {
  evaluateChartMomentBlindMarking,
  SAMPLE_CHART_MOMENT_XAUUSD_V1,
  SAMPLE_DIAGNOSTIC_CHART_MOMENT_V1,
  validateCandidatePlan,
} from '../utils/exchangeLogic';

interface ChartMomentsViewProps {
  state: StudyDeskState;
  onImportChartMoment: (rawJsonOrObject: string | unknown) => {
    ok: boolean;
    error?: string;
    snapshotId?: string;
    primaryTimeframe?: string;
    duplicateUpdated?: boolean;
    strippedKeys?: string[];
  };
  onUpdateMomentRecord: (
    snapshotId: string,
    updater: (prev: ImportedChartMomentRecord) => ImportedChartMomentRecord,
  ) => void;
  onSaveDisagreement: (
    record: ImportedChartMomentRecord,
    timeframe: string,
    candleTimeUtc: string,
    ruleId: string,
    userNote: string,
  ) => string;
  onOpenTeacherExample: (params: {
    lectureNumber: number;
    cardId?: string;
    ruleId?: string;
    recordingName?: string;
    timestamp?: string;
    fromMomentId: string;
  }) => void;
  onAskTutorFromMoment: (
    record: ImportedChartMomentRecord,
    timeframe: string,
    questionText: string,
  ) => void;
}

const LABEL_SIZES = [8, 9, 10, 12, 14, 16] as const;

function classifyOrdinaryCandle(c: ChartMomentCandle): string {
  const range = Math.max(0.0001, c.high - c.low);
  const body = Math.abs(c.close - c.open);
  if (body / range <= 0.15) return 'Doji (small body ≤ 15% of total range)';
  return c.close > c.open ? 'Ordinary bullish candle' : 'Ordinary bearish candle';
}

function formatUtcShort(iso: string): string {
  const m = iso.match(/T(\d{2}:\d{2})/);
  return m ? `${m[1]} UTC` : iso;
}

export function ChartMomentsView({
  state,
  onImportChartMoment,
  onUpdateMomentRecord,
  onSaveDisagreement,
  onOpenTeacherExample,
  onAskTutorFromMoment,
}: ChartMomentsViewProps) {
  const moments = state.chartMoments ?? [];
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<string>(
    () => moments[0]?.snapshotId ?? '',
  );
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [importFeedback, setImportFeedback] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeRecord = useMemo(
    () =>
      moments.find((m) => m.snapshotId === selectedSnapshotId) ?? moments[0],
    [moments, selectedSnapshotId],
  );

  const availableTimeframes = useMemo(
    () => (activeRecord ? Object.keys(activeRecord.moment.timeframes) : []),
    [activeRecord],
  );

  const [activeTimeframe, setActiveTimeframe] = useState<string>('M5');
  const effectiveTf = useMemo(() => {
    if (!activeRecord) return 'M5';
    if (activeRecord.moment.timeframes[activeTimeframe]) return activeTimeframe;
    if (activeRecord.moment.timeframes[activeRecord.moment.primaryTimeframe]) {
      return activeRecord.moment.primaryTimeframe;
    }
    return availableTimeframes[0] ?? 'M5';
  }, [activeRecord, activeTimeframe, availableTimeframes]);

  const tfData = activeRecord?.moment.timeframes[effectiveTf];

  // Interactive chart state
  const [zoomBars, setZoomBars] = useState<number>(0); // 0 = fit all visible
  const [activeSlot, setActiveSlot] = useState<MarkingPointSlot>('1');
  const [selectedCandleIdx, setSelectedCandleIdx] = useState<number | null>(null);
  const [showScannerOverlay, setShowScannerOverlay] = useState(true);
  const [showPlanOverlay, setShowPlanOverlay] = useState(true);
  const [showBoxText, setShowBoxText] = useState(true);
  const [labelSize, setLabelSize] = useState<(typeof LABEL_SIZES)[number]>(10);
  const [disagreementNote, setDisagreementNote] = useState('');
  const [savedDisagreementId, setSavedDisagreementId] = useState<string | null>(null);
  const [pinRuleLessonId, setPinRuleLessonId] = useState<string>('L03-C03');

  const handleFileChange = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const text = await file.text();
    const res = onImportChartMoment(text);
    if (res.ok && res.snapshotId) {
      setSelectedSnapshotId(res.snapshotId);
      if (res.primaryTimeframe) setActiveTimeframe(res.primaryTimeframe);
      setSelectedCandleIdx(null);
      setSavedDisagreementId(null);
      setImportFeedback({
        kind: 'success',
        message: `${res.duplicateUpdated ? 'Updated existing snapshot (operator notes preserved)' : 'Imported ChartMoment v1'}: ${res.snapshotId}${
          res.strippedKeys && res.strippedKeys.length > 0
            ? ` · Stripped sensitive fields: ${res.strippedKeys.join(', ')}`
            : ''
        }`,
      });
    } else {
      setImportFeedback({
        kind: 'error',
        message: res.error ?? 'Failed to import ChartMoment v1.',
      });
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleLoadSample = (sample: ChartMomentV1) => {
    const res = onImportChartMoment(sample);
    if (res.ok && res.snapshotId) {
      setSelectedSnapshotId(res.snapshotId);
      setActiveTimeframe(sample.primaryTimeframe);
      setSelectedCandleIdx(null);
      setSavedDisagreementId(null);
      setImportFeedback({
        kind: 'success',
        message: `Loaded ${sample.snapshotId} (${sample.instrument.symbol} · ${sample.provider})`,
      });
    }
  };

  const handlePasteSubmit = () => {
    const res = onImportChartMoment(pasteText);
    if (res.ok && res.snapshotId) {
      setSelectedSnapshotId(res.snapshotId);
      if (res.primaryTimeframe) setActiveTimeframe(res.primaryTimeframe);
      setPasteText('');
      setPasteOpen(false);
      setImportFeedback({
        kind: 'success',
        message: `${res.duplicateUpdated ? 'Updated snapshot (notes preserved)' : 'Imported ChartMoment v1'}: ${res.snapshotId}`,
      });
    } else {
      setImportFeedback({
        kind: 'error',
        message: res.error ?? 'Invalid ChartMoment v1 JSON.',
      });
    }
  };

  const allCandlesInTf = useMemo(() => {
    if (!tfData || !activeRecord) return [];
    const base = tfData.visibleCandles;
    if (activeRecord.futureRevealed && tfData.futureCandles) {
      return [...base, ...tfData.futureCandles];
    }
    return base;
  }, [activeRecord, tfData]);

  const visibleSlice = useMemo(() => {
    if (zoomBars <= 0 || zoomBars >= allCandlesInTf.length) return allCandlesInTf;
    return allCandlesInTf.slice(allCandlesInTf.length - zoomBars);
  }, [allCandlesInTf, zoomBars]);

  const planValidation = useMemo(() => {
    if (!activeRecord) return null;
    return validateCandidatePlan(
      activeRecord.moment,
      state,
      activeRecord.pinnedLesson,
    );
  }, [activeRecord, state]);

  const markingEvaluation = useMemo(() => {
    if (!activeRecord || !tfData) return null;
    return evaluateChartMomentBlindMarking(
      activeRecord.userBlindMarks,
      tfData.visibleCandles,
      tfData.observedMarks,
    );
  }, [activeRecord, tfData]);

  const selectedCandle =
    selectedCandleIdx !== null ? visibleSlice[selectedCandleIdx] : visibleSlice[visibleSlice.length - 1];

  const handleCandleClick = (candle: ChartMomentCandle, idx: number) => {
    setSelectedCandleIdx(idx);
    if (!activeRecord || activeRecord.scannerRevealed) return;
    if (
      activeRecord.futureRevealed &&
      tfData?.futureCandles?.some((fc) => fc.timeUtc === candle.timeUtc)
    ) {
      return;
    }
    const nextMarks: Record<MarkingPointSlot, PointMarking> = {
      ...activeRecord.userBlindMarks,
      [activeSlot]: {
        slot: activeSlot,
        status: 'marked',
        candleId: candle.timeUtc,
        label: `C${idx + 1} (${formatUtcShort(candle.timeUtc)})`,
      },
    };
    onUpdateMomentRecord(activeRecord.snapshotId, (prev) => ({
      ...prev,
      userBlindMarks: nextMarks,
    }));
    setActiveSlot(activeSlot === '1' ? '2' : activeSlot === '2' ? '3' : '3');
  };

  const handleMarkUnconfirmed = (slot: MarkingPointSlot) => {
    if (!activeRecord || activeRecord.scannerRevealed) return;
    onUpdateMomentRecord(activeRecord.snapshotId, (prev) => ({
      ...prev,
      userBlindMarks: {
        ...prev.userBlindMarks,
        [slot]: { slot, status: 'unconfirmed' },
      },
    }));
  };

  const handleDownloadSample = () => {
    const blob = new Blob(
      [JSON.stringify(SAMPLE_CHART_MOMENT_XAUUSD_V1, null, 2)],
      { type: 'application/json' },
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sample-chart-moment-xauusd.v1.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // Chart SVG Geometry
  const svgW = 860;
  const svgH = 340;
  const padL = 18;
  const padR = 76;
  const padT = 24;
  const padB = 34;

  const { minPrice, maxPrice } = useMemo(() => {
    if (visibleSlice.length === 0) return { minPrice: 0, maxPrice: 1 };
    let lo = Math.min(...visibleSlice.map((c) => c.low));
    let hi = Math.max(...visibleSlice.map((c) => c.high));
    const plan = activeRecord?.moment.candidatePlan;
    if (showPlanOverlay && plan) {
      const levels = [
        plan.planningReferencePrice,
        plan.entryPrice,
        plan.stopPrice,
        plan.tp1Price,
        planValidation?.validatedRunnerTarget,
      ].filter((v): v is number => typeof v === 'number');
      for (const lv of levels) {
        lo = Math.min(lo, lv);
        hi = Math.max(hi, lv);
      }
    }
    const pad = Math.max(0.5, (hi - lo) * 0.12);
    return { minPrice: lo - pad, maxPrice: hi + pad };
  }, [activeRecord?.moment.candidatePlan, planValidation?.validatedRunnerTarget, showPlanOverlay, visibleSlice]);

  const priceToY = (p: number) => {
    const usableH = svgH - padT - padB;
    const ratio = (p - minPrice) / Math.max(0.0001, maxPrice - minPrice);
    return svgH - padB - ratio * usableH;
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* Header & Import Bar */}
      <section className="rounded-lg border border-ivory-line bg-surface p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
              <span className="font-mono font-semibold text-teal">
                ChartMoment v1 Exchange
              </span>
              <span aria-hidden="true">·</span>
              <span>Frozen Trady Snapshot Inspection</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{moments.length} imported</span>
            </div>
            <h1 className="mt-1.5 font-display text-2xl font-semibold tracking-tight text-ink">
              Import Chart Moment &amp; Blind Structure Study
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
              Reopen a frozen <span className="font-mono text-xs text-ink">ChartMoment v1</span> exported from Trady La Desk, mark points 1–2–3 blind on the frozen candles, compare against scanner marks, inspect plan &amp; Fib guardrails, and jump directly to the cited teacher recording.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              data-testid="chart-moment-file-input"
              onChange={(e) => void handleFileChange(e.target.files)}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded bg-teal px-3.5 py-2 text-xs font-semibold text-accent-fg whitespace-nowrap hover:opacity-90"
            >
              <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Import chart moment (.json)</span>
            </button>
            <button
              type="button"
              onClick={() => setPasteOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded border border-ivory-line bg-ivory px-3 py-2 text-xs font-semibold text-ink whitespace-nowrap hover:bg-ivory-muted"
            >
              <span>Paste JSON</span>
            </button>
            <button
              type="button"
              onClick={() => handleLoadSample(SAMPLE_CHART_MOMENT_XAUUSD_V1)}
              className="inline-flex items-center gap-1.5 rounded border border-teal/50 bg-teal-soft/45 px-3 py-2 text-xs font-semibold text-teal whitespace-nowrap hover:bg-teal-soft"
            >
              <span>Load XAU/USD sample</span>
            </button>
            <button
              type="button"
              onClick={() => handleLoadSample(SAMPLE_DIAGNOSTIC_CHART_MOMENT_V1)}
              className="inline-flex items-center gap-1.5 rounded border border-amber/50 bg-amber-soft/50 px-3 py-2 text-xs font-semibold text-amber whitespace-nowrap hover:bg-amber-soft"
            >
              <span>Load diagnostic sample</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadSample}
              className="inline-flex items-center gap-1.5 rounded border border-ivory-line bg-surface px-3 py-2 text-xs font-medium text-ink-muted whitespace-nowrap hover:text-ink"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sample .json</span>
            </button>
          </div>
        </div>

        {pasteOpen && (
          <div className="mt-4 space-y-2 rounded-lg border border-ivory-line bg-ivory p-3.5">
            <label htmlFor="chart-moment-paste" className="block text-xs font-semibold text-ink">
              Paste ChartMoment v1 JSON from Trady La Desk
            </label>
            <textarea
              id="chart-moment-paste"
              rows={5}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder='{"schemaVersion": "chart-moment.v1", ...}'
              className="w-full rounded border border-ivory-line bg-surface p-2.5 font-mono text-xs text-ink focus:border-teal focus:outline-none"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPasteOpen(false)}
                className="rounded border border-ivory-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink-muted hover:text-ink"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handlePasteSubmit}
                className="rounded bg-teal px-4 py-1.5 text-xs font-semibold text-accent-fg hover:opacity-90"
              >
                Validate &amp; Import
              </button>
            </div>
          </div>
        )}

        {importFeedback && (
          <div
            className={`mt-4 flex items-start gap-2 rounded border px-3.5 py-2.5 text-xs ${
              importFeedback.kind === 'error'
                ? 'border-amber/50 bg-amber-soft/50 text-ink'
                : 'border-teal/40 bg-teal-soft/50 text-ink'
            }`}
          >
            {importFeedback.kind === 'error' ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal" />
            )}
            <span>{importFeedback.message}</span>
          </div>
        )}

        {moments.length > 1 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-ivory-line pt-3 text-xs">
            <span className="font-semibold text-ink-muted">Saved snapshots:</span>
            {moments.map((m) => (
              <button
                key={m.snapshotId}
                type="button"
                onClick={() => {
                  setSelectedSnapshotId(m.snapshotId);
                  setSelectedCandleIdx(null);
                  setSavedDisagreementId(null);
                }}
                className={`rounded border px-2.5 py-1 font-mono text-[11px] whitespace-nowrap transition-colors ${
                  activeRecord?.snapshotId === m.snapshotId
                    ? 'border-active-tab-border bg-active-tab text-active-tab-fg'
                    : 'border-ivory-line bg-ivory text-ink hover:border-teal'
                }`}
              >
                {m.moment.instrument.symbol} · {m.snapshotId}
              </button>
            ))}
          </div>
        )}
      </section>

      {!activeRecord ? (
        <section className="rounded-lg border border-ivory-line bg-surface p-8 text-center">
          <Crosshair className="mx-auto h-7 w-7 text-teal" aria-hidden="true" />
          <h2 className="mt-2 font-display text-lg font-semibold text-ink">
            No frozen ChartMoment imported yet
          </h2>
          <p className="mx-auto mt-1 max-w-lg text-xs leading-relaxed text-ink-muted">
            Import a <span className="font-mono text-ink">ChartMoment v1</span> JSON exported from Trady La Desk, or load the included <span className="font-semibold text-ink">XAU/USD sample</span> above to practice blind 1–2–3 marking and verify plan &amp; lesson guardrails.
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Main Frozen Chart Stage */}
          <div className="space-y-4 lg:col-span-8">
            <section className="overflow-hidden rounded-lg border border-charcoal-soft bg-charcoal text-[#f2ede4]">
              {/* Top Stage Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2.5">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono font-semibold text-[#57c2b3]">
                    {activeRecord.moment.instrument.symbol}
                  </span>
                  <span className="text-[#9aa3ad]">·</span>
                  <span className="font-mono font-semibold text-white">{effectiveTf}</span>
                  <span className="text-[#9aa3ad]">·</span>
                  <span>
                    Provider: <strong className="font-mono text-white">{activeRecord.moment.provider}</strong>
                  </span>
                  <span className="text-[#9aa3ad]">·</span>
                  <span className="font-mono tabular-nums text-[#cbd2d9]">
                    Decision {activeRecord.moment.decisionTimeUtc}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {availableTimeframes.map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => {
                        setActiveTimeframe(tf);
                        setSelectedCandleIdx(null);
                      }}
                      className={`rounded px-2.5 py-1 font-mono text-xs font-semibold transition-colors ${
                        effectiveTf === tf
                          ? 'bg-teal text-accent-fg'
                          : 'bg-charcoal-deep text-[#cbd2d9] hover:text-white'
                      }`}
                    >
                      {tf}
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={() =>
                      setZoomBars((z) => {
                        const base = z > 0 ? z : allCandlesInTf.length;
                        return Math.max(4, base - 2);
                      })
                    }
                    aria-label="Zoom in candles"
                    className="rounded border border-white/15 p-1.5 text-[#cbd2d9] hover:text-white"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setZoomBars((z) => {
                        if (z <= 0) return 0;
                        const next = z + 2;
                        return next >= allCandlesInTf.length ? 0 : next;
                      })
                    }
                    aria-label="Zoom out candles"
                    className="rounded border border-white/15 p-1.5 text-[#cbd2d9] hover:text-white"
                  >
                    <ZoomOut className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoomBars(0)}
                    className="rounded border border-white/15 px-2 py-1 text-[11px] font-medium text-[#cbd2d9] hover:text-white"
                  >
                    Fit
                  </button>
                </div>
              </div>

              {/* Overlay & Blind Marking Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-charcoal-deep px-4 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#9aa3ad]">
                    Blind Mark:
                  </span>
                  {(['1', '2', '3'] as MarkingPointSlot[]).map((slot) => {
                    const mark = activeRecord.userBlindMarks[slot];
                    return (
                      <button
                        key={slot}
                        type="button"
                        onClick={() => setActiveSlot(slot)}
                        className={`rounded border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                          activeSlot === slot
                            ? 'border-[#57c2b3] bg-[#57c2b3]/20 font-semibold text-white'
                            : 'border-white/15 bg-charcoal text-[#cbd2d9]'
                        }`}
                      >
                        Pt {slot}: {mark.status === 'marked' ? mark.label ?? 'Marked' : 'Unconfirmed'}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    disabled={activeRecord.scannerRevealed}
                    onClick={() => handleMarkUnconfirmed(activeSlot)}
                    className="rounded border border-white/15 px-2 py-1 text-[11px] text-[#f6c47e] hover:border-[#eba24b] disabled:opacity-45"
                  >
                    Still unconfirmed
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <label className="inline-flex items-center gap-1 text-[#cbd2d9]">
                    <input
                      type="checkbox"
                      checked={showPlanOverlay}
                      onChange={(e) => setShowPlanOverlay(e.target.checked)}
                      className="accent-[#57c2b3]"
                    />
                    <span>Plan levels</span>
                  </label>
                  <label className="inline-flex items-center gap-1 text-[#cbd2d9]">
                    <input
                      type="checkbox"
                      checked={showBoxText}
                      onChange={(e) => setShowBoxText(e.target.checked)}
                      className="accent-[#57c2b3]"
                    />
                    <span>Box text</span>
                  </label>
                  <select
                    aria-label="Overlay label size"
                    value={labelSize}
                    onChange={(e) =>
                      setLabelSize(Number(e.target.value) as (typeof LABEL_SIZES)[number])
                    }
                    className="rounded border border-white/15 bg-charcoal px-1.5 py-0.5 font-mono text-[11px] text-white"
                  >
                    {LABEL_SIZES.map((sz) => (
                      <option key={sz} value={sz}>
                        {sz}px
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* SVG Candlestick Canvas */}
              <div className="bg-charcoal-deep p-3">
                <svg
                  viewBox={`0 0 ${svgW} ${svgH}`}
                  className="h-[320px] w-full select-none"
                  role="img"
                  aria-label={`Frozen ${activeRecord.moment.instrument.symbol} ${effectiveTf} candlestick chart`}
                >
                  {/* Price grid lines */}
                  {[0.2, 0.4, 0.6, 0.8].map((frac) => {
                    const price = minPrice + (maxPrice - minPrice) * frac;
                    const y = priceToY(price);
                    return (
                      <g key={frac}>
                        <line
                          x1={padL}
                          x2={svgW - padR}
                          y1={y}
                          y2={y}
                          stroke="rgba(255,255,255,0.08)"
                          strokeDasharray="3 3"
                        />
                        <text
                          x={svgW - padR + 6}
                          y={y + 4}
                          fill="#9aa3ad"
                          fontSize={10}
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {price.toFixed(2)}
                        </text>
                      </g>
                    );
                  })}

                  {/* Candidate Plan Lines */}
                  {showPlanOverlay && activeRecord.moment.candidatePlan && planValidation && (
                    <>
                      {(activeRecord.moment.candidatePlan.planningReferencePrice ??
                        activeRecord.moment.candidatePlan.entryPrice) !== undefined && (
                        <g>
                          <line
                            x1={padL}
                            x2={svgW - padR}
                            y1={priceToY(
                              (activeRecord.moment.candidatePlan.planningReferencePrice ??
                                activeRecord.moment.candidatePlan.entryPrice)!,
                            )}
                            y2={priceToY(
                              (activeRecord.moment.candidatePlan.planningReferencePrice ??
                                activeRecord.moment.candidatePlan.entryPrice)!,
                            )}
                            stroke="#57c2b3"
                            strokeDasharray="5 3"
                          />
                        </g>
                      )}
                      {activeRecord.moment.candidatePlan.stopPrice !== undefined && (
                        <g>
                          <line
                            x1={padL}
                            x2={svgW - padR}
                            y1={priceToY(activeRecord.moment.candidatePlan.stopPrice)}
                            y2={priceToY(activeRecord.moment.candidatePlan.stopPrice)}
                            stroke="#e06c75"
                            strokeDasharray="4 4"
                          />
                        </g>
                      )}
                      {activeRecord.moment.candidatePlan.tp1Price !== undefined && (
                        <g>
                          <line
                            x1={padL}
                            x2={svgW - padR}
                            y1={priceToY(activeRecord.moment.candidatePlan.tp1Price)}
                            y2={priceToY(activeRecord.moment.candidatePlan.tp1Price)}
                            stroke="#eba24b"
                            strokeDasharray="4 4"
                          />
                        </g>
                      )}
                    </>
                  )}

                  {/* Candles */}
                  {visibleSlice.map((c, idx) => {
                    const plotW = svgW - padL - padR;
                    const step = plotW / Math.max(1, visibleSlice.length);
                    const cx = padL + step * idx + step / 2;
                    const bodyW = Math.max(3, Math.min(28, step * 0.6));
                    const labelStride = Math.max(1, Math.ceil(visibleSlice.length / 8));
                    const showXAxisLabel =
                      idx % labelStride === 0 ||
                      (idx === visibleSlice.length - 1 &&
                        (idx % labelStride >= Math.ceil(labelStride / 2) || visibleSlice.length <= 8));
                    const isBull = c.close >= c.open;
                    const isFuture = Boolean(
                      tfData?.futureCandles?.some((fc) => fc.timeUtc === c.timeUtc),
                    );
                    const yHigh = priceToY(c.high);
                    const yLow = priceToY(c.low);
                    const yOpen = priceToY(c.open);
                    const yClose = priceToY(c.close);
                    const topBody = Math.min(yOpen, yClose);
                    const bodyH = Math.max(2, Math.abs(yClose - yOpen));
                    const isSelected = selectedCandle?.timeUtc === c.timeUtc;

                    // User blind mark badge on this candle
                    const userSlot = (['1', '2', '3'] as MarkingPointSlot[]).find(
                      (s) =>
                        activeRecord.userBlindMarks[s].status === 'marked' &&
                        activeRecord.userBlindMarks[s].candleId === c.timeUtc,
                    );

                    const scannerMark =
                      activeRecord.scannerRevealed && showScannerOverlay
                        ? tfData?.observedMarks.find((m) => m.candleTimeUtc === c.timeUtc)
                        : undefined;

                    return (
                      <g
                        key={`${c.timeUtc}-${idx}`}
                        onClick={() => handleCandleClick(c, idx)}
                        style={{ cursor: 'pointer' }}
                      >
                        {isSelected && (
                          <rect
                            x={cx - step / 2 + 1}
                            y={padT}
                            width={Math.max(3, step - 2)}
                            height={svgH - padT - padB}
                            fill="rgba(87,194,179,0.08)"
                            stroke="rgba(87,194,179,0.35)"
                          />
                        )}
                        <line
                          x1={cx}
                          x2={cx}
                          y1={yHigh}
                          y2={yLow}
                          stroke={isFuture ? '#9aa3ad' : isBull ? '#4ec9b0' : '#e06c75'}
                          strokeWidth={visibleSlice.length > 40 ? 1.1 : 1.6}
                          strokeDasharray={isFuture ? '2 2' : undefined}
                        />
                        <rect
                          x={cx - bodyW / 2}
                          y={topBody}
                          width={bodyW}
                          height={bodyH}
                          fill={
                            isFuture
                              ? 'rgba(154,163,173,0.4)'
                              : isBull
                                ? '#2fa88d'
                                : '#d95b66'
                          }
                          stroke={c.isForming ? '#f6c47e' : 'none'}
                          strokeWidth={c.isForming ? 1.5 : 0}
                        />
                        {showXAxisLabel && (
                          <text
                            x={cx}
                            y={svgH - 12}
                            textAnchor="middle"
                            fill="#9aa3ad"
                            fontSize={9}
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {formatUtcShort(c.timeUtc).replace(' UTC', '')}
                          </text>
                        )}

                        {userSlot && (
                          <text
                            x={cx}
                            y={Math.max(14, yHigh - 6)}
                            textAnchor="middle"
                            fill="#57c2b3"
                            fontSize={labelSize + 1}
                            fontWeight="bold"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            U{userSlot}
                          </text>
                        )}

                        {scannerMark && (
                          <text
                            x={cx}
                            y={Math.min(svgH - padB - 4, yLow + labelSize + 4)}
                            textAnchor="middle"
                            fill="#f6c47e"
                            fontSize={labelSize}
                            fontWeight="bold"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            S:{scannerMark.kind}
                          </text>
                        )}
                      </g>
                    );
                  })}

                  {/* Level Label Chips (rendered above candles with dark backdrop) */}
                  {showPlanOverlay &&
                    showBoxText &&
                    activeRecord.moment.candidatePlan &&
                    planValidation && (
                      <g pointerEvents="none">
                        {(activeRecord.moment.candidatePlan.planningReferencePrice ??
                          activeRecord.moment.candidatePlan.entryPrice) !== undefined && (() => {
                            const val = (
                              activeRecord.moment.candidatePlan.planningReferencePrice ??
                              activeRecord.moment.candidatePlan.entryPrice
                            )!;
                            const text = `${planValidation.priceFieldLabel}: ${val.toFixed(2)}`;
                            const yPos = priceToY(val);
                            const boxW = text.length * (labelSize * 0.62) + 10;
                            const boxH = labelSize + 6;
                            return (
                              <g>
                                <rect
                                  x={padL + 4}
                                  y={yPos - boxH - 2}
                                  width={boxW}
                                  height={boxH}
                                  rx={3}
                                  fill="#0f1417"
                                  fillOpacity={0.92}
                                  stroke="rgba(87,194,179,0.45)"
                                  strokeWidth={0.8}
                                />
                                <text
                                  x={padL + 9}
                                  y={yPos - 5}
                                  fill="#57c2b3"
                                  fontSize={labelSize}
                                  fontFamily="JetBrains Mono, monospace"
                                >
                                  {text}
                                </text>
                              </g>
                            );
                          })()}
                        {activeRecord.moment.candidatePlan.stopPrice !== undefined && (() => {
                          const text = `Stop: ${activeRecord.moment.candidatePlan.stopPrice.toFixed(2)}`;
                          const yPos = priceToY(activeRecord.moment.candidatePlan.stopPrice);
                          const boxW = text.length * (labelSize * 0.62) + 10;
                          const boxH = labelSize + 6;
                          return (
                            <g>
                              <rect
                                x={padL + 4}
                                y={yPos - boxH - 2}
                                width={boxW}
                                height={boxH}
                                rx={3}
                                fill="#0f1417"
                                fillOpacity={0.92}
                                stroke="rgba(224,108,117,0.45)"
                                strokeWidth={0.8}
                              />
                              <text
                                x={padL + 9}
                                y={yPos - 5}
                                fill="#f398a0"
                                fontSize={labelSize}
                                fontFamily="JetBrains Mono, monospace"
                              >
                                {text}
                              </text>
                            </g>
                          );
                        })()}
                        {activeRecord.moment.candidatePlan.tp1Price !== undefined && (() => {
                          const text = `TP1: ${activeRecord.moment.candidatePlan.tp1Price.toFixed(2)}`;
                          const yPos = priceToY(activeRecord.moment.candidatePlan.tp1Price);
                          const boxW = text.length * (labelSize * 0.62) + 10;
                          const boxH = labelSize + 6;
                          return (
                            <g>
                              <rect
                                x={padL + 4}
                                y={yPos + 2}
                                width={boxW}
                                height={boxH}
                                rx={3}
                                fill="#0f1417"
                                fillOpacity={0.92}
                                stroke="rgba(235,162,75,0.45)"
                                strokeWidth={0.8}
                              />
                              <text
                                x={padL + 9}
                                y={yPos + labelSize + 4}
                                fill="#f6c47e"
                                fontSize={labelSize}
                                fontFamily="JetBrains Mono, monospace"
                              >
                                {text}
                              </text>
                            </g>
                          );
                        })()}
                      </g>
                    )}
                </svg>

                {/* Selected Candle OHLC Readout */}
                {selectedCandle && (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded border border-white/10 bg-charcoal px-3 py-2 text-xs">
                    <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-[#e8eaed]">
                      <span className="text-[#57c2b3]">
                        {effectiveTf} · {formatUtcShort(selectedCandle.timeUtc)}
                      </span>
                      <span>O {selectedCandle.open.toFixed(2)}</span>
                      <span>H {selectedCandle.high.toFixed(2)}</span>
                      <span>L {selectedCandle.low.toFixed(2)}</span>
                      <span>C {selectedCandle.close.toFixed(2)}</span>
                      <span className="text-[#f6c47e]">
                        {selectedCandle.isClosed ? 'Closed' : 'Forming'}
                      </span>
                    </div>
                    <span className="text-[11px] text-[#cbd2d9]">
                      {classifyOrdinaryCandle(selectedCandle)}
                    </span>
                  </div>
                )}
              </div>

              {/* Reveal & Future-Candle Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-charcoal px-4 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateMomentRecord(activeRecord.snapshotId, (prev) => ({
                        ...prev,
                        scannerRevealed: !prev.scannerRevealed,
                      }))
                    }
                    className="inline-flex items-center gap-1.5 rounded bg-teal px-3 py-1.5 font-semibold text-accent-fg hover:opacity-90"
                  >
                    {activeRecord.scannerRevealed ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {activeRecord.scannerRevealed
                        ? 'Hide Trady scanner marks'
                        : 'Reveal Trady scanner marks'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onUpdateMomentRecord(activeRecord.snapshotId, (prev) => ({
                        ...prev,
                        scannerRevealed: false,
                        userBlindMarks: {
                          '1': { slot: '1', status: 'unconfirmed' },
                          '2': { slot: '2', status: 'unconfirmed' },
                          '3': { slot: '3', status: 'unconfirmed' },
                        },
                      }))
                    }
                    className="inline-flex items-center gap-1 rounded border border-white/20 px-2.5 py-1.5 text-[#cbd2d9] hover:text-white"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Reset blind marks</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono text-[11px] text-[#cbd2d9] tabular-nums">
                    Observed marks: <strong className="text-white">{tfData?.observedMarks?.length ?? 0}</strong> · Future candles:{' '}
                    <strong className="text-[#f6c47e]">
                      {activeRecord.futureRevealed ? 'Revealed' : 'Hidden'}
                    </strong>{' '}
                    ({tfData?.futureCandles?.length ?? 0} in snapshot)
                  </span>

                  {tfData?.futureCandles && tfData.futureCandles.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateMomentRecord(activeRecord.snapshotId, (prev) => ({
                          ...prev,
                          futureRevealed: !prev.futureRevealed,
                        }))
                      }
                      className={`inline-flex items-center gap-1.5 rounded border px-3 py-1.5 font-semibold ${
                        activeRecord.futureRevealed
                          ? 'border-[#eba24b] bg-[#eba24b]/20 text-[#f6c47e]'
                          : 'border-white/20 bg-charcoal-deep text-[#cbd2d9] hover:border-[#eba24b]'
                      }`}
                    >
                      {activeRecord.futureRevealed ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {activeRecord.futureRevealed
                          ? `Hide ${tfData.futureCandles.length} future candle(s)`
                          : `Reveal ${tfData.futureCandles.length} future candle(s)`}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </section>

            {/* Scanner Comparison & Save Disagreement */}
            {activeRecord.scannerRevealed && markingEvaluation && (
              <section className="rounded-lg border border-ivory-line bg-surface p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ivory-line pb-3">
                  <div>
                    <h2 className="font-display text-lg font-semibold text-ink">
                      Blind Marks vs. Trady Scanner Marks ({effectiveTf})
                    </h2>
                    <p className="text-xs text-ink-muted">
                      {markingEvaluation.firstDisagreement.summary}
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-xs text-ink">
                    <input
                      type="checkbox"
                      checked={showScannerOverlay}
                      onChange={(e) => setShowScannerOverlay(e.target.checked)}
                      className="accent-teal"
                    />
                    <span>Show S: marks on chart</span>
                  </label>
                </div>

                {tfData?.observedMarks && tfData.observedMarks.length > 0 ? (
                  <ul className="space-y-2 text-xs">
                    {tfData.observedMarks.map((mark) => (
                      <li
                        key={mark.id}
                        className="rounded border border-ivory-line bg-ivory p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-ink">
                            {mark.label} ·{' '}
                            <span className="font-mono text-teal tabular-nums">
                              {mark.price.toFixed(2)}
                            </span>
                          </span>
                          <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                            {formatUtcShort(mark.candleTimeUtc)}
                            {mark.ruleId ? ` · ${mark.ruleId} v${mark.ruleVersion ?? 1}` : ''}
                          </span>
                        </div>
                        {mark.evidenceText && (
                          <p className="mt-1 text-ink-muted">{mark.evidenceText}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-ink-muted">
                    No confirmed scanner marks recorded on {effectiveTf} at decision time (confirmation pending or unconfirmed).
                  </p>
                )}

                <div className="rounded border border-amber/40 bg-amber-soft/35 p-3.5 space-y-2">
                  <label
                    htmlFor="cm-disagreement-note"
                    className="block text-xs font-semibold text-ink"
                  >
                    Save disagreement against candle{' '}
                    <span className="font-mono text-teal">
                      {selectedCandle ? formatUtcShort(selectedCandle.timeUtc) : formatUtcShort(activeRecord.moment.decisionTimeUtc)}
                    </span>{' '}
                    and rule{' '}
                    <span className="font-mono text-teal">
                      {activeRecord.moment.linkedRuleIds?.[0]?.ruleId ?? 'L03-R03'}
                    </span>
                  </label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      id="cm-disagreement-note"
                      type="text"
                      value={disagreementNote}
                      onChange={(e) => setDisagreementNote(e.target.value)}
                      placeholder="Explain why you disagree with the scanner mark at this candle..."
                      className="min-w-0 flex-1 rounded border border-ivory-line bg-surface px-3 py-1.5 text-xs text-ink focus:border-teal focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const id = onSaveDisagreement(
                          activeRecord,
                          effectiveTf,
                          selectedCandle?.timeUtc ?? activeRecord.moment.decisionTimeUtc,
                          activeRecord.moment.linkedRuleIds?.[0]?.ruleId ?? 'L03-R03',
                          disagreementNote,
                        );
                        setSavedDisagreementId(id);
                        setDisagreementNote('');
                      }}
                      className="inline-flex items-center gap-1.5 rounded bg-amber px-3.5 py-1.5 text-xs font-semibold text-accent-fg whitespace-nowrap hover:opacity-90"
                    >
                      <BookmarkPlus className="h-3.5 w-3.5" />
                      <span>Save disagreement</span>
                    </button>
                  </div>
                  {savedDisagreementId && (
                    <p className="text-xs font-semibold text-teal">
                      Saved to Open Questions ({savedDisagreementId}). Codebook approvals remain unchanged.
                    </p>
                  )}
                </div>
              </section>
            )}
          </div>

          {/* Right Column: Plan Guardrails, Lesson Match, Notes, Teacher Jump */}
          <aside className="space-y-4 lg:col-span-4">
            {/* Operator Question & Tutor / Teacher Actions */}
            <section className="rounded-lg border border-ivory-line bg-surface p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-ivory-line pb-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-teal">
                  Operator Question &amp; Source Jump
                </span>
                <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                  {activeRecord.moment.snapshotId}
                </span>
              </div>

              <p className="text-sm font-medium leading-relaxed text-ink">
                “{activeRecord.moment.operatorQuestion}”
              </p>

              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onAskTutorFromMoment(
                      activeRecord,
                      effectiveTf,
                      activeRecord.moment.operatorQuestion,
                    )
                  }
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded border border-active-tab-border bg-active-tab px-3.5 py-2 text-xs font-semibold text-active-tab-fg hover:opacity-90"
                >
                  <MessageSquare className="h-3.5 w-3.5 text-teal" />
                  <span>Ask tutor about frozen {effectiveTf} chart</span>
                </button>

                {activeRecord.moment.linkedLectureNumber && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenTeacherExample({
                        lectureNumber: activeRecord.moment.linkedLectureNumber!,
                        cardId: activeRecord.moment.linkedCardId,
                        ruleId: activeRecord.moment.linkedRuleIds?.[0]?.ruleId,
                        recordingName: activeRecord.moment.linkedRecordingName,
                        timestamp: activeRecord.moment.linkedTimestamp,
                        fromMomentId: activeRecord.snapshotId,
                      })
                    }
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded bg-teal px-3.5 py-2 text-xs font-semibold text-accent-fg hover:opacity-90"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>
                      Open teacher example (L{String(activeRecord.moment.linkedLectureNumber).padStart(2, '0')}
                      {activeRecord.moment.linkedTimestamp
                        ? ` · ${activeRecord.moment.linkedTimestamp}`
                        : ''}
                      )
                    </span>
                  </button>
                )}
              </div>
            </section>

            {/* Plan & Rule Sanity Guardrails */}
            {planValidation && (
              <section className="rounded-lg border border-ivory-line bg-surface p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between border-b border-ivory-line pb-2">
                  <h2 className="font-semibold uppercase tracking-[0.06em] text-ink-muted text-[11px]">
                    Candidate Plan &amp; Integrity Checks
                  </h2>
                  <span className="font-mono font-semibold text-ink">
                    {activeRecord.moment.candidatePlan?.status ?? 'WAIT'}
                  </span>
                </div>

                {/* Lifecycle Events */}
                <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                  {planValidation.lifecycleEvents.map((ev) => (
                    <div
                      key={ev.stage}
                      className={`rounded border px-2 py-1.5 ${
                        ev.active
                          ? 'border-teal/40 bg-teal-soft/50 text-teal'
                          : 'border-ivory-line bg-ivory text-ink-muted'
                      }`}
                    >
                      <p className="font-semibold">{ev.stage}</p>
                      <p className="mt-0.5 text-[10px]">{ev.label}</p>
                    </div>
                  ))}
                </div>

                {activeRecord.moment.candidatePlan && (
                  <dl className="grid grid-cols-2 gap-2 rounded border border-ivory-line bg-ivory p-3 font-mono tabular-nums">
                    <div>
                      <dt className="text-[10px] text-ink-muted font-sans">
                        {planValidation.priceFieldLabel}
                      </dt>
                      <dd className="font-semibold text-ink">
                        {(
                          activeRecord.moment.candidatePlan.planningReferencePrice ??
                          activeRecord.moment.candidatePlan.entryPrice ??
                          0
                        ).toFixed(2)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10px] text-ink-muted font-sans">Stop</dt>
                      <dd className="font-semibold text-ink">
                        {activeRecord.moment.candidatePlan.stopPrice?.toFixed(2) ?? '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10px] text-ink-muted font-sans">TP1</dt>
                      <dd className="font-semibold text-ink">
                        {activeRecord.moment.candidatePlan.tp1Price?.toFixed(2) ?? '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10px] text-ink-muted font-sans">
                        Runner Target
                      </dt>
                      <dd className="font-semibold text-ink">
                        {planValidation.validatedRunnerTarget !== undefined
                          ? planValidation.validatedRunnerTarget.toFixed(2)
                          : 'Blocked / None'}
                      </dd>
                    </div>
                  </dl>
                )}

                {planValidation.opposingReferenceLabel && (
                  <p className="rounded border border-ivory-line bg-ivory px-2.5 py-1.5 font-mono text-[11px] text-ink-muted">
                    {planValidation.opposingReferenceLabel}
                  </p>
                )}

                {planValidation.fibComputation && (
                  <div className="rounded border border-teal/30 bg-teal-soft/35 p-2.5">
                    <p className="font-semibold text-teal">
                      Scoped Fib ({planValidation.fibComputation.scopedToInstrument})
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-ink tabular-nums">
                      0: {planValidation.fibComputation.anchor0} → 1:{' '}
                      {planValidation.fibComputation.anchor1} · 1.618 ={' '}
                      {planValidation.fibComputation.extension1618}
                    </p>
                  </div>
                )}

                {planValidation.issues.length > 0 && (
                  <ul className="space-y-2">
                    {planValidation.issues.map((issue) => (
                      <li
                        key={issue.id}
                        className="rounded border border-amber/45 bg-amber-soft/50 p-2.5"
                      >
                        <p className="flex items-center gap-1.5 font-semibold text-amber">
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                          <span>{issue.title}</span>
                        </p>
                        <p className="mt-1 leading-relaxed text-ink">
                          {issue.detail}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {/* Matched Lesson Card & Pinned Reference Control */}
            <section className="rounded-lg border border-ivory-line bg-surface p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between border-b border-ivory-line pb-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  Active Lesson Card Match
                </span>
                {planValidation?.resolvedLessonCard?.isPinnedReference && (
                  <span className="inline-flex items-center gap-1 font-semibold text-amber">
                    <Pin className="h-3 w-3" />
                    <span>Pinned reference</span>
                  </span>
                )}
              </div>

              {planValidation?.resolvedLessonCard ? (
                <p className="font-semibold text-ink">
                  L{String(planValidation.resolvedLessonCard.lectureNumber).padStart(2, '0')} ·{' '}
                  {planValidation.resolvedLessonCard.title}
                </p>
              ) : (
                <p className="text-ink-muted">
                  No lecture card linked to this snapshot yet.
                </p>
              )}

              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Select lesson card to pin"
                  value={pinRuleLessonId}
                  onChange={(e) => setPinRuleLessonId(e.target.value)}
                  className="min-w-0 flex-1 rounded border border-ivory-line bg-ivory px-2 py-1 text-xs text-ink"
                >
                  {state.lectures
                    .filter((l) => l.status === 'imported')
                    .flatMap((l) =>
                      l.topicCards.map((c) => (
                        <option key={c.id} value={c.id}>
                          {l.code} · {c.title}
                        </option>
                      )),
                    )}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    const matchedLec = state.lectures.find((l) =>
                      l.topicCards.some((c) => c.id === pinRuleLessonId),
                    );
                    const matchedCard = matchedLec?.topicCards.find(
                      (c) => c.id === pinRuleLessonId,
                    );
                    if (!matchedLec || !matchedCard) return;
                    onUpdateMomentRecord(activeRecord.snapshotId, (prev) => ({
                      ...prev,
                      pinnedLesson: {
                        lectureNumber: matchedLec.lectureNumber,
                        cardId: matchedCard.id,
                        label: matchedCard.title,
                      },
                    }));
                  }}
                  className="inline-flex items-center gap-1 rounded border border-ivory-line bg-ivory px-2.5 py-1 font-semibold text-ink hover:border-teal hover:text-teal"
                >
                  <Pin className="h-3 w-3" />
                  <span>Pin reference</span>
                </button>
              </div>
              {activeRecord.pinnedLesson && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateMomentRecord(activeRecord.snapshotId, (prev) => {
                      const { pinnedLesson: _omit, ...rest } = prev;
                      return rest;
                    })
                  }
                  className="text-[11px] font-semibold text-teal hover:underline"
                >
                  Clear pinned reference (restore matched lesson)
                </button>
              )}
            </section>

            {/* Operator Notes (persisted across re-imports and reloads) */}
            <section className="rounded-lg border border-ivory-line bg-surface p-4 space-y-2 text-xs">
              <label
                htmlFor="cm-operator-notes"
                className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted"
              >
                Operator Study Notes (preserved on re-import)
              </label>
              <textarea
                id="cm-operator-notes"
                rows={4}
                value={activeRecord.operatorNotes}
                onChange={(e) =>
                  onUpdateMomentRecord(activeRecord.snapshotId, (prev) => ({
                    ...prev,
                    operatorNotes: e.target.value,
                  }))
                }
                placeholder="Write your chart observations, missing confirmation, or rule notes..."
                className="w-full rounded border border-ivory-line bg-ivory p-2.5 text-xs text-ink focus:border-teal focus:bg-surface focus:outline-none"
              />
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
