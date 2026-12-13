import { type KeyboardEvent, type MouseEvent, useRef, useState } from 'react';
import type { MarkingPointSlot, PointMarking } from '../types/study';

interface StillFrameMarkerProps {
  frameDataUrl?: string;
  frameLabel: string;
  decisionTimestamp: string;
  activeSlot: MarkingPointSlot;
  markingRevealed: boolean;
  userMarks: Record<MarkingPointSlot, PointMarking>;
  botMarks?: Partial<Record<MarkingPointSlot, PointMarking | null>>;
  teacherMarks?: Partial<Record<MarkingPointSlot, PointMarking | null>>;
  onPlaceCoordinate: (slot: MarkingPointSlot, xPct: number, yPct: number) => void;
  onKeyCommand: (e: KeyboardEvent<HTMLDivElement>, cursor: { xPct: number; yPct: number }) => void;
}

function clampPct(value: number): number {
  return Math.max(0.02, Math.min(0.98, Number(value.toFixed(4))));
}

export function StillFrameMarker({
  frameDataUrl,
  frameLabel,
  decisionTimestamp,
  activeSlot,
  markingRevealed,
  userMarks,
  botMarks,
  teacherMarks,
  onPlaceCoordinate,
  onKeyCommand,
}: StillFrameMarkerProps) {
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const [cursor, setCursor] = useState<{ xPct: number; yPct: number }>({
    xPct: 0.5,
    yPct: 0.5,
  });
  const [surfaceFocused, setSurfaceFocused] = useState(false);

  const handleClick = (e: MouseEvent<HTMLDivElement>) => {
    if (markingRevealed || !surfaceRef.current) return;
    const rect = surfaceRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const xPct = clampPct((e.clientX - rect.left) / rect.width);
    const yPct = clampPct((e.clientY - rect.top) / rect.height);
    setCursor({ xPct, yPct });
    onPlaceCoordinate(activeSlot, xPct, yPct);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 0.005 : 0.025;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setCursor((prev) => ({ ...prev, xPct: clampPct(prev.xPct - step) }));
      return;
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setCursor((prev) => ({ ...prev, xPct: clampPct(prev.xPct + step) }));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor((prev) => ({ ...prev, yPct: clampPct(prev.yPct - step) }));
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCursor((prev) => ({ ...prev, yPct: clampPct(prev.yPct + step) }));
      return;
    }
    onKeyCommand(e, cursor);
  };

  const renderPins = (
    marks: Partial<Record<MarkingPointSlot, PointMarking | null>> | undefined,
    prefix: 'Y' | 'B' | 'T',
    styleClass: string,
  ) => {
    if (!marks) return null;
    return (['1', '2', '3'] as const).map((slot) => {
      const m = marks[slot];
      if (!m || m.status !== 'marked') return null;
      if (typeof m.xPct !== 'number' || typeof m.yPct !== 'number') return null;
      return (
        <div
          key={`${prefix}-${slot}`}
          data-marker={`${prefix}${slot}`}
          data-xpct={m.xPct.toFixed(4)}
          data-ypct={m.yPct.toFixed(4)}
          style={{
            left: `${(m.xPct * 100).toFixed(2)}%`,
            top: `${(m.yPct * 100).toFixed(2)}%`,
          }}
          className={`pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 flex h-7 min-w-[28px] items-center justify-center rounded-full px-1.5 font-mono text-[11px] font-bold shadow-md tabular-nums ${styleClass}`}
        >
          {`${prefix}${slot}`}
        </div>
      );
    });
  };

  return (
    <div className="w-full bg-charcoal-deep text-[#e8eaed]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2 text-[11px] text-[#b8c0c8]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono font-semibold text-[#57c2b3] tabular-nums">
            Still frame · {decisionTimestamp}
          </span>
          <span>·</span>
          <span>{frameLabel}</span>
        </div>
        <span className="font-mono text-[#9aa3ad] tabular-nums">
          Cursor ({Math.round(cursor.xPct * 100)}%, {Math.round(cursor.yPct * 100)}%) · Normalized coordinates
        </span>
      </div>

      <div className="p-3">
        <div
          ref={surfaceRef}
          tabIndex={0}
          role="application"
          aria-label={`Still frame coordinate canvas at ${decisionTimestamp}. Click or use arrow keys plus Enter to place Point ${activeSlot}.`}
          onClick={handleClick}
          onKeyDown={handleKeyDown}
          onFocus={() => setSurfaceFocused(true)}
          onBlur={() => setSurfaceFocused(false)}
          className={`relative mx-auto w-full overflow-hidden rounded border border-white/15 bg-[#121518] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#57c2b3] ${
            markingRevealed ? 'cursor-default' : 'cursor-crosshair'
          }`}
        >
          {frameDataUrl ? (
            <img
              src={frameDataUrl}
              alt={frameLabel}
              draggable={false}
              className="block h-auto w-full select-none"
            />
          ) : (
            <div className="relative aspect-video w-full bg-[#121518]">
              {/* Subtle reference grid for responsive still-frame marking when browser cannot decode frame pixels */}
              <div
                aria-hidden="true"
                className="absolute inset-0 opacity-20"
                style={{
                  backgroundImage:
                    'linear-gradient(to right, rgba(255,255,255,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.12) 1px, transparent 1px)',
                  backgroundSize: '10% 10%',
                }}
              />
              <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center pointer-events-none">
                <p className="font-mono text-xs font-semibold text-[#e8eaed] tabular-nums">
                  Paused replay frame · {decisionTimestamp}
                </p>
                <p className="mt-1 max-w-md text-xs text-[#9aa3ad]">
                  Click anywhere on the frame (or use Arrow keys + Enter) to place Point {activeSlot} using responsive frame coordinates.
                </p>
              </div>
            </div>
          )}

          {/* Keyboard / preview crosshair when focused & not yet revealed */}
          {!markingRevealed && surfaceFocused && (
            <div
              aria-hidden="true"
              style={{
                left: `${(cursor.xPct * 100).toFixed(2)}%`,
                top: `${(cursor.yPct * 100).toFixed(2)}%`,
              }}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
            >
              <div className="h-6 w-6 rounded-full border-2 border-dashed border-[#57c2b3]" />
            </div>
          )}

          {/* User coordinate markers */}
          {renderPins(
            userMarks,
            'Y',
            'bg-teal text-accent-fg ring-2 ring-[#f6f2ea]',
          )}

          {/* Bot & teacher coordinate markers if present post-submit */}
          {markingRevealed &&
            renderPins(
              botMarks,
              'B',
              'bg-[#eba24b] text-[#171a1e] ring-1 ring-black/40',
            )}
          {markingRevealed &&
            renderPins(
              teacherMarks,
              'T',
              'bg-[#f6f2ea] text-[#171a1e] ring-2 ring-teal',
            )}
        </div>
      </div>
    </div>
  );
}
