import { type KeyboardEvent, useMemo, useState } from 'react';
import type {
  CandleDiagramSpec,
  CandlePoint,
  MarkingPointSlot,
  PointMarking,
} from '../types/study';

interface CandlestickDiagramProps {
  diagram: CandleDiagramSpec;
  customImageUrl?: string;
  customImageName?: string;
  quizMasked?: boolean;
  zoomScale?: number;
  compact?: boolean;
  markingMode?: boolean;
  markingRevealed?: boolean;
  isDemoFixture?: boolean;
  focusedCandleIdx?: number | null;
  onFocusedCandleChange?: (idx: number) => void;
  onSelectCandle?: (candle: CandlePoint, idx: number) => void;
  userMarks?: Partial<Record<MarkingPointSlot, PointMarking>>;
  botMarks?: Partial<Record<MarkingPointSlot, PointMarking | null>>;
  teacherMarks?: Partial<Record<MarkingPointSlot, PointMarking | null>>;
  onDiagramKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void;
}

export function CandlestickDiagram({
  diagram,
  customImageUrl,
  customImageName,
  quizMasked = false,
  zoomScale = 1,
  compact = false,
  markingMode = false,
  markingRevealed = false,
  isDemoFixture = false,
  focusedCandleIdx = null,
  onFocusedCandleChange,
  onSelectCandle,
  userMarks,
  botMarks,
  teacherMarks,
  onDiagramKeyDown,
}: CandlestickDiagramProps) {
  const [hoveredCandle, setHoveredCandle] = useState<CandlePoint | null>(null);

  const maskSpoilers = quizMasked || (markingMode && !markingRevealed);

  const visibleCandles = useMemo(() => {
    if (!maskSpoilers) return diagram.candles;
    return diagram.candles.filter((c) => !c.isFutureInQuiz);
  }, [diagram.candles, maskSpoilers]);

  const visibleLevels = useMemo(() => {
    if (!maskSpoilers) return diagram.levels;
    if (markingMode && !markingRevealed) {
      return diagram.levels.filter(
        (l) => !l.hideInQuiz && !/\bpoint\s*[123]\b/i.test(l.label),
      );
    }
    return diagram.levels.filter((l) => !l.hideInQuiz);
  }, [diagram.levels, maskSpoilers, markingMode, markingRevealed]);

  const visibleAnnotations = useMemo(() => {
    if (markingMode && !markingRevealed) return [];
    if (!maskSpoilers) return diagram.annotations;
    return diagram.annotations.filter((a) => !a.hideInQuiz);
  }, [diagram.annotations, maskSpoilers, markingMode, markingRevealed]);

  // If a user uploaded a topic JPG image AND we are NOT masking spoilers,
  // display the original image at natural proportions with clear provenance label.
  if (customImageUrl && !maskSpoilers && !markingMode) {
    return (
      <div className="flex flex-col bg-charcoal-deep">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-1.5 text-[11px] text-[#cbd2d9]">
          <span className="font-mono font-semibold text-[#57c2b3]">
            Original Lecture Frame (Imported Topic Image)
          </span>
          <span className="font-mono text-[#9aa3ad]">
            {customImageName ?? diagram.title}
          </span>
        </div>
        <div className="relative flex w-full items-center justify-center overflow-auto p-3">
          <img
            src={customImageUrl}
            alt={customImageName ?? diagram.title}
            style={{
              transform: `scale(${zoomScale})`,
              transformOrigin: 'center center',
            }}
            className="max-h-[460px] w-auto max-w-full object-contain transition-transform duration-150"
          />
        </div>
      </div>
    );
  }

  if (visibleCandles.length === 0) {
    return (
      <div className="flex min-h-[260px] items-center justify-center bg-charcoal-deep px-6 py-10 text-center text-sm text-[#c7cdd4]">
        No candle diagram data available for this step yet. Import a topic JPG or use still-frame marking.
      </div>
    );
  }

  const width = 760;
  const height = compact ? 320 : 390;
  const padLeft = 52;
  const padRight = 152;
  const padTop = 38;
  const padBottom = 44;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const prices = [
    ...visibleCandles.flatMap((c) => [c.high, c.low]),
    ...visibleLevels.map((l) => l.price),
  ];
  const minRaw = Math.min(...prices);
  const maxRaw = Math.max(...prices);
  const span = Math.max(maxRaw - minRaw, 2);
  const minP = minRaw - span * 0.16;
  const maxP = maxRaw + span * 0.16;

  const yOf = (price: number) =>
    padTop + ((maxP - price) / (maxP - minP)) * plotH;

  const totalSlots = maskSpoilers
    ? Math.max(diagram.candles.length, visibleCandles.length + 1)
    : visibleCandles.length;
  const slotWidth = plotW / Math.max(totalSlots, 1);
  const bodyWidth = Math.min(Math.max(slotWidth * 0.44, 16), 44);

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map(
    (t) => minP + t * (maxP - minP),
  );

  const slotsForCandle = (
    candleId: string,
    marks?: Partial<Record<MarkingPointSlot, PointMarking | null>>,
  ): MarkingPointSlot[] => {
    if (!marks) return [];
    const matched: MarkingPointSlot[] = [];
    for (const s of ['1', '2', '3'] as const) {
      const m = marks[s];
      if (m && m.status === 'marked' && m.candleId === candleId) {
        matched.push(s);
      }
    }
    return matched;
  };

  const inspectedCandle =
    hoveredCandle ??
    (markingMode &&
    focusedCandleIdx !== null &&
    focusedCandleIdx >= 0 &&
    focusedCandleIdx < visibleCandles.length
      ? visibleCandles[focusedCandleIdx]
      : null);

  return (
    <div
      className={`relative w-full bg-charcoal-deep text-[#e8eaed] ${
        markingMode
          ? 'focus:outline-none focus-visible:ring-2 focus-visible:ring-[#57c2b3]'
          : ''
      }`}
      tabIndex={markingMode ? 0 : undefined}
      onKeyDown={markingMode ? onDiagramKeyDown : undefined}
      aria-label={
        markingMode
          ? `${diagram.title} — interactive 1-2-3 marking chart. Use Left and Right arrows to step candles, Enter to mark active point, 1 2 3 to switch point, U for Still unconfirmed, Z to undo.`
          : undefined
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2 text-[11px] text-[#b8c0c8]">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="font-mono font-medium text-[#e8eaed] tabular-nums">
            {diagram.timeframeLabel}
          </span>
          {markingMode && isDemoFixture && (
            <span className="text-[#cbd2d9]">
              · Demonstration fixture · Clean exercise diagram
            </span>
          )}
          {maskSpoilers && (
            <span className="font-semibold uppercase tracking-[0.06em] text-[#f3b664]">
              · Decision Pause · Future Candles &amp; Answers Hidden
            </span>
          )}
          {!maskSpoilers && !markingMode && (
            <>
              <span>· {diagram.subtitle}</span>
              <span className="font-mono text-[10px] text-[#9aa3ad]">
                · Study Schematic &amp; Annotations
              </span>
            </>
          )}
        </div>
        {inspectedCandle ? (
          <div className="flex items-center gap-3 font-mono tabular-nums text-[#e8eaed]">
            <span>O {inspectedCandle.open.toFixed(1)}</span>
            <span>H {inspectedCandle.high.toFixed(1)}</span>
            <span>L {inspectedCandle.low.toFixed(1)}</span>
            <span>C {inspectedCandle.close.toFixed(1)}</span>
          </div>
        ) : (
          <span className="text-[#9aa3ad]">
            {markingMode
              ? 'Click any candle (or Left/Right + Enter) to mark points 1, 2, 3'
              : 'Hover any candle to inspect wick/close'}
          </span>
        )}
      </div>

      <div className="overflow-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{
            transform: zoomScale !== 1 ? `scale(${zoomScale})` : undefined,
            transformOrigin: 'top left',
          }}
          className="block h-auto w-full select-none"
          role="img"
          aria-label={diagram.title}
        >
          {/* Subtle gridlines */}
          {yTicks.map((tick, idx) => {
            const y = yOf(tick);
            return (
              <g key={idx}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight + 10}
                  y2={y}
                  stroke="rgba(255,255,255,0.06)"
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 8}
                  y={y + 3}
                  textAnchor="end"
                  fill="#8f99a3"
                  fontSize={10}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {tick.toFixed(1)}
                </text>
              </g>
            );
          })}

          {/* Reference level lines */}
          {visibleLevels.map((lvl) => {
            const y = yOf(lvl.price);
            const stroke =
              lvl.tone === 'teal'
                ? '#45b8ac'
                : lvl.tone === 'amber'
                  ? '#eba24b'
                  : '#9aa3ad';
            return (
              <g key={lvl.id}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight + 14}
                  y2={y}
                  stroke={stroke}
                  strokeWidth={1.5}
                  strokeDasharray={lvl.style === 'dashed' ? '6 4' : undefined}
                />
                <text
                  x={width - padRight + 18}
                  y={y + 3.5}
                  fill={stroke}
                  fontSize={10}
                  fontWeight={600}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {lvl.label}
                </text>
              </g>
            );
          })}

          {/* Candles */}
          {visibleCandles.map((candle, idx) => {
            const cx = padLeft + slotWidth * idx + slotWidth / 2;
            const yHigh = yOf(candle.high);
            const yLow = yOf(candle.low);
            const yOpen = yOf(candle.open);
            const yClose = yOf(candle.close);
            const bullish = candle.close >= candle.open;
            const fill = bullish ? '#2e9e8f' : '#d65d52';
            const wickColor = bullish ? '#57c2b3' : '#e88278';
            const bodyTop = Math.min(yOpen, yClose);
            const bodyH = Math.max(Math.abs(yClose - yOpen), 3);

            const matchingNotes = visibleAnnotations.filter(
              (a) => a.candleId === candle.id,
            );

            const userSlots = slotsForCandle(candle.id, userMarks);
            const botSlots = markingRevealed
              ? slotsForCandle(candle.id, botMarks)
              : [];
            const teacherSlots = markingRevealed
              ? slotsForCandle(candle.id, teacherMarks)
              : [];
            const isFocused = markingMode && focusedCandleIdx === idx;
            const canClick = Boolean(markingMode && !markingRevealed && onSelectCandle);

            return (
              <g
                key={candle.id}
                data-candle-id={candle.id}
                onMouseEnter={() => {
                  setHoveredCandle(candle);
                  if (markingMode && !markingRevealed) {
                    onFocusedCandleChange?.(idx);
                  }
                }}
                onMouseLeave={() => setHoveredCandle(null)}
                onClick={() => {
                  if (canClick) {
                    onFocusedCandleChange?.(idx);
                    onSelectCandle?.(candle, idx);
                  }
                }}
                className={canClick ? 'cursor-pointer' : 'cursor-crosshair'}
              >
                {/* Keyboard / selection cursor column */}
                {isFocused && (
                  <rect
                    x={cx - slotWidth / 2 + 2}
                    y={padTop}
                    width={Math.max(slotWidth - 4, 16)}
                    height={plotH}
                    rx={3}
                    fill="rgba(87,194,179,0.09)"
                    stroke="rgba(87,194,179,0.55)"
                    strokeDasharray="3 3"
                  />
                )}

                {/* Invisible hit column for reliable hover & click */}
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
                  strokeWidth={2}
                />

                {/* Candle Body */}
                <rect
                  x={cx - bodyWidth / 2}
                  y={bodyTop}
                  width={bodyWidth}
                  height={bodyH}
                  rx={1.5}
                  fill={fill}
                  stroke={
                    userSlots.length > 0
                      ? '#f6f2ea'
                      : candle.isReference && !maskSpoilers
                        ? '#f6f2ea'
                        : bullish
                          ? '#57c2b3'
                          : '#e88278'
                  }
                  strokeWidth={
                    userSlots.length > 0 || (candle.isReference && !maskSpoilers)
                      ? 1.5
                      : 0.75
                  }
                />

                {/* Candle short label (strictly neutral C1..Cn whenever spoilers masked) */}
                {candle.label && !maskSpoilers ? (
                  <text
                    x={cx}
                    y={height - 14}
                    textAnchor="middle"
                    fill="#cbd2d9"
                    fontSize={10}
                    fontWeight={600}
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {candle.label}
                  </text>
                ) : (
                  <text
                    x={cx}
                    y={height - 14}
                    textAnchor="middle"
                    fill={isFocused ? '#57c2b3' : '#7c858f'}
                    fontSize={10}
                    fontWeight={isFocused ? 700 : 500}
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {`C${idx + 1}`}
                  </text>
                )}

                {/* Annotations (only when not masked) */}
                {matchingNotes.map((note, nIdx) => {
                  const yPos =
                    note.position === 'above' ? yHigh - 10 : yLow + 14;
                  return (
                    <text
                      key={nIdx}
                      x={cx}
                      y={Math.max(16, Math.min(height - 26, yPos))}
                      textAnchor="middle"
                      fill="#f0eadf"
                      fontSize={10}
                      fontWeight={600}
                    >
                      {note.text}
                    </text>
                  );
                })}

                {/* Interactive User Marking Pins (above candle high) */}
                {userSlots.length > 0 && (
                  <g>
                    <circle
                      cx={cx}
                      cy={Math.max(18, yHigh - 14)}
                      r={10}
                      fill="#1f7a70"
                      stroke="#f6f2ea"
                      strokeWidth={1.5}
                    />
                    <text
                      x={cx}
                      y={Math.max(18, yHigh - 14) + 3.5}
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize={10}
                      fontWeight={700}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {`Y${userSlots.join(',')}`}
                    </text>
                  </g>
                )}

                {/* Bot Marking Pins (post-submit, below candle low) */}
                {botSlots.length > 0 && (
                  <g>
                    <rect
                      x={cx - 14}
                      y={Math.min(height - 38, yLow + 8)}
                      width={28}
                      height={16}
                      rx={3}
                      fill="#eba24b"
                    />
                    <text
                      x={cx}
                      y={Math.min(height - 38, yLow + 8) + 11.5}
                      textAnchor="middle"
                      fill="#171a1e"
                      fontSize={9.5}
                      fontWeight={700}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {`B${botSlots.join(',')}`}
                    </text>
                  </g>
                )}

                {/* Verified Teacher Reference Pins (post-submit, offset slightly above user pin) */}
                {teacherSlots.length > 0 && (
                  <g>
                    <rect
                      x={cx - 14}
                      y={Math.max(4, yHigh - 34)}
                      width={28}
                      height={15}
                      rx={3}
                      fill="#f6f2ea"
                      stroke="#1f7a70"
                      strokeWidth={1}
                    />
                    <text
                      x={cx}
                      y={Math.max(4, yHigh - 34) + 10.5}
                      textAnchor="middle"
                      fill="#171a1e"
                      fontSize={9.5}
                      fontWeight={700}
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {`T${teacherSlots.join(',')}`}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Future candle curtain in Replay Quiz or Marking Decision Pause */}
          {maskSpoilers && diagram.candles.some((c) => c.isFutureInQuiz) && (
            <g>
              {(() => {
                const startX =
                  padLeft + slotWidth * visibleCandles.length + 4;
                const curtainW = Math.max(
                  width - padRight - startX + 8,
                  72,
                );
                return (
                  <>
                    <rect
                      x={startX}
                      y={padTop}
                      width={curtainW}
                      height={plotH}
                      rx={4}
                      fill="rgba(255,255,255,0.03)"
                      stroke="rgba(235,162,75,0.45)"
                      strokeDasharray="4 4"
                    />
                    <text
                      x={startX + curtainW / 2}
                      y={padTop + plotH / 2 - 6}
                      textAnchor="middle"
                      fill="#eba24b"
                      fontSize={11}
                      fontWeight={600}
                    >
                      Future Candles Hidden
                    </text>
                    <text
                      x={startX + curtainW / 2}
                      y={padTop + plotH / 2 + 12}
                      textAnchor="middle"
                      fill="#9aa3ad"
                      fontSize={10}
                    >
                      Submit before reveal
                    </text>
                  </>
                );
              })()}
            </g>
          )}
        </svg>
      </div>
    </div>
  );
}
