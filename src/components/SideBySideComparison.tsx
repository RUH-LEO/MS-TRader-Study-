import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  EyeOff,
  FileText,
  Image as ImageIcon,
  PenTool,
  Play,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import type {
  CandlePoint,
  ComparisonPanelSpec,
  SideBySideComparisonSpec,
} from '../types/study';

interface SideBySideComparisonProps {
  comparison: SideBySideComparisonSpec;
  hasOriginalFrame: boolean;
  originalFrameLabel?: string;
  originalImageUrl?: string;
  originalImageName?: string;
  personalNote?: string;
  zoomScale?: number;
  compact?: boolean;
  onWatchExample?: (timestamp: string) => void;
}

function ComparisonPanelCard({
  panel,
  stepNumber,
  decisionCandleClosed,
  zoomScale = 1,
  compact = false,
  onWatchExample,
}: {
  panel: ComparisonPanelSpec;
  stepNumber: number;
  decisionCandleClosed: boolean;
  zoomScale?: number;
  compact?: boolean;
  onWatchExample?: (timestamp: string) => void;
}) {
  const [hoveredCandle, setHoveredCandle] = useState<CandlePoint | null>(null);

  const snapshot =
    panel.stepSnapshots.find((s) => s.stepNumber === stepNumber) ??
    panel.stepSnapshots[panel.stepSnapshots.length - 1];

  useEffect(() => {
    setHoveredCandle(null);
  }, [panel.id, stepNumber]);

  const candles = snapshot.candles;
  const levels = snapshot.levels;
  const annotations = snapshot.annotations;

  const width = 490;
  const height = compact ? 255 : 285;
  const padLeft = 42;
  const padRight = 158;
  const padTop = 34;
  const padBottom = 38;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const prices = [
    ...candles.flatMap((c) => [c.high, c.low]),
    ...levels.map((l) => l.price),
  ];
  const minRaw = Math.min(...prices);
  const maxRaw = Math.max(...prices);
  const span = Math.max(maxRaw - minRaw, 2);
  const minP = minRaw - span * 0.2;
  const maxP = maxRaw + span * 0.22;

  const yOf = (price: number) =>
    padTop + ((maxP - price) / (maxP - minP)) * plotH;

  // Keep consistent horizontal slot scale across steps (up to final step candle count)
  const finalStepCount =
    panel.stepSnapshots[panel.stepSnapshots.length - 1]?.candles.length ??
    candles.length;
  const slotCount = Math.max(finalStepCount, candles.length, 3);
  const slotWidth = plotW / slotCount;
  const bodyWidth = Math.min(Math.max(slotWidth * 0.44, 15), 34);

  const yTicks = [0, 0.33, 0.67, 1].map((t) => minP + t * (maxP - minP));

  // De-collide level label y coordinates in the right axis gutter
  const positionedLevels = [...levels]
    .sort((a, b) => yOf(a.price) - yOf(b.price))
    .reduce<Array<{ level: (typeof levels)[number]; lineY: number; labelY: number }>>(
      (acc, lvl) => {
        const lineY = yOf(lvl.price);
        const prev = acc[acc.length - 1];
        const minGap = 18;
        const labelY = prev
          ? Math.max(lineY, prev.labelY + minGap)
          : lineY;
        acc.push({ level: lvl, lineY, labelY });
        return acc;
      },
      [],
    );

  const activeInspected = hoveredCandle ?? candles[candles.length - 1] ?? null;

  const outcomeTone =
    panel.outcome === 'qualifies'
      ? {
          border: 'border-[#45b8ac]/45',
          bg: 'bg-[#1a3331]/70',
          text: 'text-[#57c2b3]',
          Icon: CheckCircle2,
        }
      : panel.outcome === 'unconfirmed'
        ? {
            border: 'border-[#eba24b]/45',
            bg: 'bg-[#332717]/70',
            text: 'text-[#f6c47e]',
            Icon: AlertCircle,
          }
        : {
            border: 'border-[#e88278]/45',
            bg: 'bg-[#361e1d]/70',
            text: 'text-[#f1a199]',
            Icon: XCircle,
          };

  return (
    <div className="flex flex-col overflow-hidden rounded border border-white/12 bg-charcoal">
      {/* Panel Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-3.5 py-2.5">
        <div className="min-w-0">
          <h4 className="text-xs font-semibold text-white">{panel.label}</h4>
          <p className="mt-0.5 font-mono text-[10px] text-[#9aa3ad] tabular-nums">
            Comparison level: {panel.comparisonLevelLabel}
          </p>
        </div>

        {onWatchExample ? (
          <button
            type="button"
            onClick={() => onWatchExample(panel.timestamp.split('/')[0].trim())}
            className="inline-flex items-center gap-1 rounded border border-[#57c2b3]/45 bg-[#57c2b3]/10 px-2 py-1 font-mono text-[11px] font-semibold text-[#57c2b3] whitespace-nowrap shrink-0 hover:bg-[#57c2b3]/20"
            title={`Jump video toward ${panel.timestamp}`}
          >
            <Play className="h-3 w-3" aria-hidden="true" />
            <span className="tabular-nums">{panel.timestamp}</span>
          </button>
        ) : (
          <span className="font-mono text-[11px] text-[#57c2b3] tabular-nums whitespace-nowrap shrink-0">
            {panel.timestamp}
          </span>
        )}
      </div>

      {/* Live Candle OHLC + Closed/Forming Inspector */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-charcoal-deep/75 px-3.5 py-1.5 text-[11px]">
        {activeInspected ? (
          <>
            <div className="flex items-center gap-2 font-mono tabular-nums text-[#e8eaed]">
              <span className="font-semibold text-[#57c2b3]">
                {activeInspected.label ?? activeInspected.id}
              </span>
              <span>O {activeInspected.open.toFixed(1)}</span>
              <span>H {activeInspected.high.toFixed(1)}</span>
              <span>L {activeInspected.low.toFixed(1)}</span>
              <span>C {activeInspected.close.toFixed(1)}</span>
            </div>
            <span
              className={`font-mono text-[10px] font-semibold uppercase tracking-[0.05em] ${
                activeInspected.isForming ? 'text-[#f6c47e]' : 'text-[#57c2b3]'
              }`}
            >
              {activeInspected.isForming ? 'Forming (Unclosed)' : 'Closed'}
            </span>
          </>
        ) : (
          <span className="text-[#9aa3ad]">Hover candle to inspect OHLC</span>
        )}
      </div>

      {/* SVG Plot */}
      <div className="overflow-auto bg-charcoal-deep">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{
            transform: zoomScale !== 1 ? `scale(${zoomScale})` : undefined,
            transformOrigin: 'top left',
          }}
          className="block h-auto w-full select-none"
          role="img"
          aria-label={`${panel.label} (${panel.timestamp})`}
        >
          {/* Y-axis gridlines */}
          {yTicks.map((tick, idx) => {
            const y = yOf(tick);
            return (
              <g key={idx}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight + 6}
                  y2={y}
                  stroke="rgba(255,255,255,0.06)"
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 6}
                  y={y + 3}
                  textAnchor="end"
                  fill="#8f99a3"
                  fontSize={9.5}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {tick.toFixed(1)}
                </text>
              </g>
            );
          })}

          {/* Exact comparison level lines */}
          {positionedLevels.map(({ level, lineY, labelY }) => {
            const stroke =
              level.tone === 'teal'
                ? '#45b8ac'
                : level.tone === 'amber'
                  ? '#eba24b'
                  : '#9aa3ad';
            const pillX = width - padRight + 10;
            const pillW = padRight - 14;
            return (
              <g key={level.id}>
                <line
                  x1={padLeft}
                  y1={lineY}
                  x2={pillX}
                  y2={lineY}
                  stroke={stroke}
                  strokeWidth={1.6}
                  strokeDasharray={level.style === 'dashed' ? '5 4' : undefined}
                />
                {Math.abs(labelY - lineY) > 2 && (
                  <line
                    x1={pillX - 4}
                    y1={lineY}
                    x2={pillX}
                    y2={labelY}
                    stroke={stroke}
                    strokeWidth={1}
                    opacity={0.7}
                  />
                )}
                <rect
                  x={pillX}
                  y={labelY - 8.5}
                  width={pillW}
                  height={17}
                  rx={3}
                  fill="#171a1e"
                  stroke={stroke}
                  strokeWidth={0.9}
                />
                <text
                  x={pillX + 5}
                  y={labelY + 3}
                  fill={stroke}
                  fontSize={9}
                  fontWeight={600}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {level.label}
                </text>
              </g>
            );
          })}

          {/* Candles */}
          {candles.map((candle, idx) => {
            const cx = padLeft + slotWidth * idx + slotWidth / 2;
            const yHigh = yOf(candle.high);
            const yLow = yOf(candle.low);
            const yOpen = yOf(candle.open);
            const yClose = yOf(candle.close);
            const bullish = candle.close >= candle.open;
            const isForming = Boolean(candle.isForming);

            const fill = isForming
              ? bullish
                ? 'rgba(46, 158, 143, 0.25)'
                : 'rgba(214, 93, 82, 0.25)'
              : bullish
                ? '#2e9e8f'
                : '#d65d52';
            const strokeColor = isForming
              ? '#eba24b'
              : candle.isReference
                ? '#f6f2ea'
                : bullish
                  ? '#57c2b3'
                  : '#e88278';
            const wickColor = isForming
              ? '#eba24b'
              : bullish
                ? '#57c2b3'
                : '#e88278';

            const bodyTop = Math.min(yOpen, yClose);
            const bodyH = Math.max(Math.abs(yClose - yOpen), 3);
            const matchingNotes = annotations.filter(
              (a) => a.candleId === candle.id,
            );

            return (
              <g
                key={candle.id}
                data-candle-id={candle.id}
                onMouseEnter={() => setHoveredCandle(candle)}
                onMouseLeave={() => setHoveredCandle(null)}
                className="cursor-crosshair"
              >
                <rect
                  x={cx - slotWidth / 2}
                  y={padTop}
                  width={slotWidth}
                  height={plotH}
                  fill="transparent"
                />

                {/* Wick */}
                <line
                  x1={cx}
                  y1={yHigh}
                  x2={cx}
                  y2={yLow}
                  stroke={wickColor}
                  strokeWidth={1.8}
                  strokeDasharray={isForming ? '3 2' : undefined}
                />

                {/* Body */}
                <rect
                  x={cx - bodyWidth / 2}
                  y={bodyTop}
                  width={bodyWidth}
                  height={bodyH}
                  rx={1.5}
                  fill={fill}
                  stroke={strokeColor}
                  strokeWidth={isForming || candle.isReference ? 1.5 : 0.8}
                  strokeDasharray={isForming ? '4 2.5' : undefined}
                />

                {/* Bottom x-axis label (compact so adjacent slots never collide) */}
                {(() => {
                  const rawLabel = candle.label ?? `C${idx + 1}`;
                  const shortXLabel =
                    rawLabel.startsWith('Bear 2')
                      ? 'Bear 2'
                      : rawLabel.startsWith('Break')
                        ? 'Break'
                        : rawLabel.startsWith('Cancel')
                          ? 'Cancel'
                          : rawLabel;
                  return (
                    <text
                      x={cx}
                      y={height - 13}
                      textAnchor="middle"
                      fill={isForming ? '#f6c47e' : '#cbd2d9'}
                      fontSize={9.5}
                      fontWeight={600}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {shortXLabel}
                    </text>
                  );
                })()}

                {/* Dark-backed annotations so labels never collide with wicks */}
                {matchingNotes.map((note, nIdx) => {
                  const rawY =
                    note.position === 'above' ? yHigh - 13 : yLow + 14;
                  const textY = Math.max(
                    15,
                    Math.min(height - 28, rawY),
                  );
                  const estWidth = Math.min(
                    Math.max(note.text.length * 5.4 + 14, 56),
                    plotW - 8,
                  );
                  const clampedCx = Math.max(
                    padLeft + estWidth / 2,
                    Math.min(width - padRight - estWidth / 2, cx),
                  );
                  return (
                    <g key={nIdx}>
                      <rect
                        x={clampedCx - estWidth / 2}
                        y={textY - 10}
                        width={estWidth}
                        height={14}
                        rx={3}
                        fill="rgba(23, 26, 30, 0.94)"
                        stroke={isForming ? '#eba24b' : 'rgba(255,255,255,0.22)'}
                        strokeWidth={0.75}
                      />
                      <text
                        x={clampedCx}
                        y={textY}
                        textAnchor="middle"
                        fill={isForming ? '#f6c47e' : '#f0eadf'}
                        fontSize={8.6}
                        fontWeight={600}
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {note.text}
                      </text>
                    </g>
                  );
                })}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Outcome Footer: Strictly Hidden Until Closing Candle Closes */}
      {!decisionCandleClosed ? (
        <div
          data-testid={`panel-pending-${panel.id}`}
          className="flex flex-1 items-start gap-2 border-t border-white/10 bg-charcoal px-3.5 py-2.5 text-xs text-[#cbd2d9]"
        >
          <EyeOff
            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#f6c47e]"
            aria-hidden="true"
          />
          <div>
            <p className="font-semibold text-[#f6c47e]">
              Result hidden until decision candle closes
            </p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-[#9aa3ad]">
              {snapshot.pendingHint}
            </p>
          </div>
        </div>
      ) : (
        <div
          data-testid={`panel-outcome-${panel.id}`}
          className={`flex-1 border-t ${outcomeTone.border} ${outcomeTone.bg} px-3.5 py-3 text-xs`}
        >
          <div className="flex items-center gap-1.5 font-semibold">
            <outcomeTone.Icon
              className={`h-4 w-4 shrink-0 ${outcomeTone.text}`}
              aria-hidden="true"
            />
            <span className={outcomeTone.text}>{panel.outcomeLabel}</span>
          </div>
          <p className="mt-1 leading-relaxed text-[#e8eaed]">
            {panel.outcomeDetail}
          </p>
          <p className="mt-1.5 text-[11px] leading-relaxed text-[#b8c0c8]">
            <span className="font-semibold text-[#cbd2d9]">Study notes basis: </span>
            {panel.sourceBasis}
          </p>
        </div>
      )}
    </div>
  );
}

export function SideBySideComparison({
  comparison,
  hasOriginalFrame,
  originalFrameLabel,
  originalImageUrl,
  originalImageName,
  personalNote,
  zoomScale = 1,
  compact = false,
  onWatchExample,
}: SideBySideComparisonProps) {
  const [activeStep, setActiveStep] = useState(1);
  const [showImportedFrame, setShowImportedFrame] = useState(false);

  // Reset to Step 1 (result hidden until closing candle closes) when switching rule/card
  useEffect(() => {
    setActiveStep(1);
    setShowImportedFrame(false);
  }, [comparison.ruleId, comparison.title]);

  const currentStep =
    comparison.steps.find((s) => s.stepNumber === activeStep) ??
    comparison.steps[0];
  const maxStep = comparison.steps.length;

  return (
    <div
      data-testid="side-by-side-comparison"
      className="space-y-3 bg-charcoal-deep p-3.5 sm:p-4 text-[#e8eaed]"
    >
      {/* Top Bar: Stepper & Candle-by-Candle Progression */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-white/10 bg-charcoal px-3.5 py-2.5">
        <div className="min-w-0">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.06em] text-[#57c2b3]">
            {comparison.ruleId} · Candle-by-Candle Comparison
          </p>
          <h3 className="text-xs font-semibold text-white sm:text-sm">
            {comparison.title}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {comparison.steps.map((step) => {
            const active = step.stepNumber === currentStep.stepNumber;
            return (
              <button
                key={step.stepNumber}
                type="button"
                onClick={() => setActiveStep(step.stepNumber)}
                className={`rounded border px-2.5 py-1 font-mono text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'border-[#57c2b3] bg-[#57c2b3]/20 text-white'
                    : 'border-white/15 bg-charcoal-deep text-[#cbd2d9] hover:border-white/35'
                }`}
              >
                Step {step.stepNumber}
              </button>
            );
          })}

          <div className="ml-1 inline-flex items-center gap-1 border-l border-white/15 pl-2">
            <button
              type="button"
              disabled={currentStep.stepNumber <= 1}
              onClick={() => setActiveStep((s) => Math.max(1, s - 1))}
              className="inline-flex items-center gap-0.5 rounded border border-white/15 px-2 py-1 text-[11px] font-medium text-[#e8eaed] whitespace-nowrap shrink-0 hover:bg-white/10 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Prev</span>
            </button>
            <button
              type="button"
              disabled={currentStep.stepNumber >= maxStep}
              onClick={() => setActiveStep((s) => Math.min(maxStep, s + 1))}
              className="inline-flex items-center gap-0.5 rounded bg-teal px-2.5 py-1 text-[11px] font-semibold text-accent-fg whitespace-nowrap shrink-0 hover:bg-teal/90 disabled:opacity-40"
            >
              <span>Next candle</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setActiveStep(1)}
              className="inline-flex items-center gap-1 rounded border border-white/15 px-2 py-1 text-[11px] font-medium text-[#cbd2d9] whitespace-nowrap shrink-0 hover:bg-white/10"
              title="Reset to Step 1 (hide closing result)"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>
        </div>
      </div>

      {/* Step Context Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-white/10 bg-charcoal/80 px-3.5 py-2 text-xs">
        <div>
          <span className="font-mono text-[11px] font-semibold text-[#57c2b3]">
            {currentStep.label}
          </span>
          <p className="mt-0.5 text-xs leading-relaxed text-[#e8eaed]">
            {currentStep.summary}
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 font-mono text-[11px] whitespace-nowrap shrink-0">
          {currentStep.decisionCandleClosed ? (
            <>
              <CheckCircle2 className="h-3.5 w-3.5 text-[#57c2b3]" aria-hidden="true" />
              <span className="text-[#57c2b3]">Candle closed · Outcomes revealed</span>
            </>
          ) : (
            <>
              <Clock className="h-3.5 w-3.5 text-[#f6c47e]" aria-hidden="true" />
              <span className="text-[#f6c47e]">Result hidden until close</span>
            </>
          )}
        </div>
      </div>

      {/* Side-by-Side Comparison Panels */}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        {comparison.panels.map((panel) => (
          <ComparisonPanelCard
            key={panel.id}
            panel={panel}
            stepNumber={currentStep.stepNumber}
            decisionCandleClosed={currentStep.decisionCandleClosed}
            zoomScale={zoomScale}
            compact={compact}
            onWatchExample={onWatchExample}
          />
        ))}
      </div>

      {/* 3-Layer Source Provenance Distinction Strip */}
      <div
        data-testid="source-provenance-strip"
        className="grid grid-cols-1 gap-2 rounded border border-white/10 bg-charcoal p-3 text-[11px] sm:grid-cols-3"
      >
        <div className="rounded border border-white/10 bg-charcoal-deep/70 p-2.5">
          <div className="flex items-center justify-between gap-1.5">
            <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-[0.05em] text-[#cbd2d9]">
              <ImageIcon className="h-3.5 w-3.5 text-[#57c2b3]" aria-hidden="true" />
              <span>Original Lecture Frame</span>
            </span>
            {originalImageUrl && (
              <button
                type="button"
                onClick={() => setShowImportedFrame((v) => !v)}
                className="font-mono text-[10px] font-semibold text-[#57c2b3] hover:underline"
              >
                {showImportedFrame ? 'Hide frame' : 'View frame'}
              </button>
            )}
          </div>
          <p className="mt-1 leading-relaxed text-[#9aa3ad]">
            {hasOriginalFrame
              ? `Attached (${originalFrameLabel ?? 'Local lecture frame'}).`
              : 'Not attached in this browser — illustrative study schematic shown above; import MP4 / Topic JPG to verify live frame.'}
          </p>
        </div>

        <div className="rounded border border-white/10 bg-charcoal-deep/70 p-2.5">
          <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-[0.05em] text-[#cbd2d9]">
            <FileText className="h-3.5 w-3.5 text-[#f6c47e]" aria-hidden="true" />
            <span>Translated Study Notes</span>
          </span>
          <p className="mt-1 leading-relaxed text-[#9aa3ad]">
            Detailed study notes &amp; translation working draft (
            <span className="text-[#f6c47e]">translated paraphrase</span> — direct quote unverified).
          </p>
        </div>

        <div className="rounded border border-white/10 bg-charcoal-deep/70 p-2.5">
          <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-[0.05em] text-[#cbd2d9]">
            <PenTool className="h-3.5 w-3.5 text-[#57c2b3]" aria-hidden="true" />
            <span>Handwritten Annotations</span>
          </span>
          <p className="mt-1 leading-relaxed text-[#9aa3ad]">
            Comparison lines, forming-candle cues &amp; personal study notes
            {personalNote?.trim()
              ? `: “${personalNote.trim().slice(0, 72)}${personalNote.trim().length > 72 ? '…' : ''}”`
              : ' (none saved yet in Draft & Notes).'}
          </p>
        </div>
      </div>

      {/* Imported Original Frame Drawer (strictly separated from annotated schematic) */}
      {showImportedFrame && originalImageUrl && (
        <div className="rounded border border-[#57c2b3]/40 bg-charcoal p-3">
          <div className="flex items-center justify-between gap-2 pb-2 text-xs">
            <span className="font-semibold text-white">
              Original Lecture Frame (Imported: {originalImageName ?? originalFrameLabel})
            </span>
            <span className="font-mono text-[10px] text-[#57c2b3]">
              Unmodified source frame
            </span>
          </div>
          <img
            src={originalImageUrl}
            alt={originalImageName ?? comparison.title}
            className="max-h-[340px] w-auto max-w-full rounded border border-white/10 object-contain"
          />
        </div>
      )}

      {/* Open Question / Caveat Footer */}
      <div className="rounded border border-white/10 bg-charcoal px-3.5 py-2 text-[11px] leading-relaxed text-[#cbd2d9]">
        <span className="font-mono font-semibold text-[#f6c47e]">
          {comparison.openQuestionId ? `${comparison.openQuestionId} · ` : 'Edge Case · '}
        </span>
        <span>{comparison.openQuestionNote}</span>
      </div>
    </div>
  );
}
