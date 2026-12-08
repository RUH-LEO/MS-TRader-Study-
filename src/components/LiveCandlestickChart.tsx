import {
  type MouseEvent as ReactMouseEvent,
  type WheelEvent as ReactWheelEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  RefreshCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  ChartLabelScale,
  LiveCandle,
  LiveChartSettings,
  LiveTimeframe,
  TimeframeCapability,
} from '../types/liveMarking';

interface LiveCandlestickChartProps {
  coinLabel: string;
  timeframe: LiveTimeframe;
  capability: TimeframeCapability;
  candles: LiveCandle[];
  loading: boolean;
  loadingOlder: boolean;
  hasMoreHistory: boolean;
  error: string | null;
  settings: LiveChartSettings;
  onRequestOlderHistory: () => void;
  onRetryLoad: () => void;
}

const FONT_PX_BY_SCALE: Record<ChartLabelScale, number> = {
  XS: 10,
  S: 11,
  M: 12,
  L: 13,
};

function formatPriceSmart(price: number): string {
  if (!Number.isFinite(price)) return '—';
  const abs = Math.abs(price);
  if (abs >= 1000) return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (abs >= 10) return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
  if (abs >= 1) return price.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 4 });
  if (abs >= 0.01) return price.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 5 });
  return price.toLocaleString('en-US', { minimumFractionDigits: 6, maximumFractionDigits: 7 });
}

function formatAxisTime(ms: number, tf: LiveTimeframe, useUtc: boolean): string {
  const d = new Date(ms);
  if (useUtc) {
    const mon = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
    const day = String(d.getUTCDate()).padStart(2, '0');
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    if (tf === '1d' || tf === '1w' || tf === '1M') {
      return `${day} ${mon}`;
    }
    return `${day} ${mon} ${hh}:${mm}`;
  }
  const mon = d.toLocaleString('en-US', { month: 'short' });
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (tf === '1d' || tf === '1w' || tf === '1M') {
    return `${day} ${mon}`;
  }
  return `${day} ${mon} ${hh}:${mm}`;
}

function formatFullTimestamp(ms: number, useUtc: boolean): string {
  const d = new Date(ms);
  if (useUtc) {
    const iso = d.toISOString();
    return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
  }
  return d.toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function LiveCandlestickChart({
  coinLabel,
  timeframe,
  capability,
  candles,
  loading,
  loadingOlder,
  hasMoreHistory,
  error,
  settings,
  onRequestOlderHistory,
  onRetryLoad,
}: LiveCandlestickChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 960,
    height: 520,
  });

  // Viewport measured in bars from the right edge (offsetFromRight = 0 means latest candle is at right edge)
  const [visibleBars, setVisibleBars] = useState<number>(110);
  const [offsetFromRight, setOffsetFromRight] = useState<number>(0);
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);

  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startOffset: number;
  }>({ active: false, startX: 0, startOffset: 0 });

  const autoOlderRequestedForLenRef = useRef<number>(0);

  // Reset pan to latest edge only when coin or timeframe identity changes
  useEffect(() => {
    setOffsetFromRight(0);
    autoOlderRequestedForLenRef.current = 0;
  }, [coinLabel, timeframe]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({
          width: Math.floor(rect.width),
          height: Math.floor(rect.height),
        });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const total = candles.length;
  const clampedVisible = Math.max(18, Math.min(340, visibleBars));
  const maxOffset = Math.max(0, total - Math.min(total, 12));
  const clampedOffset = Math.max(0, Math.min(maxOffset, offsetFromRight));

  const sliceBounds = useMemo(() => {
    if (total === 0) return { startIdx: 0, endIdx: 0 };
    const endIdx = Math.max(1, total - clampedOffset);
    const startIdx = Math.max(0, endIdx - clampedVisible);
    return { startIdx, endIdx };
  }, [clampedOffset, clampedVisible, total]);

  const visibleCandles = useMemo(
    () => candles.slice(sliceBounds.startIdx, sliceBounds.endIdx),
    [candles, sliceBounds],
  );

  // Trigger backward history fetch if user pans close to left edge
  useEffect(() => {
    if (
      total > 0 &&
      sliceBounds.startIdx <= 12 &&
      hasMoreHistory &&
      !loading &&
      !loadingOlder &&
      autoOlderRequestedForLenRef.current !== total
    ) {
      autoOlderRequestedForLenRef.current = total;
      onRequestOlderHistory();
    }
  }, [
    hasMoreHistory,
    loading,
    loadingOlder,
    onRequestOlderHistory,
    sliceBounds.startIdx,
    total,
  ]);

  const priceRange = useMemo(() => {
    if (visibleCandles.length === 0) {
      return { min: 0, max: 1, maxVol: 1 };
    }
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    let maxVol = 0;
    for (const c of visibleCandles) {
      if (c.low < min) min = c.low;
      if (c.high > max) max = c.high;
      if (c.volume > maxVol) maxVol = c.volume;
    }
    const span = Math.max(max - min, Math.abs(max) * 0.0005 || 1);
    return {
      min: min - span * 0.1,
      max: max + span * 0.1,
      maxVol: Math.max(maxVol, 1e-9),
    };
  }, [visibleCandles]);

  const rightAxisWidth = 82;
  const bottomAxisHeight = 28;
  const plotWidth = Math.max(100, size.width - rightAxisWidth);
  const plotHeight = Math.max(120, size.height - bottomAxisHeight);

  const hoveredCandle = useMemo(() => {
    if (!hoverPos || visibleCandles.length === 0) return null;
    if (hoverPos.x < 0 || hoverPos.x > plotWidth) return null;
    const slotW = plotWidth / Math.max(1, visibleCandles.length);
    const idx = Math.floor(hoverPos.x / slotW);
    if (idx < 0 || idx >= visibleCandles.length) return null;
    return {
      idx,
      candle: visibleCandles[idx],
    };
  }, [hoverPos, plotWidth, visibleCandles]);

  const drawChart = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.floor(size.width * dpr);
    const targetH = Math.floor(size.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Background field
    ctx.fillStyle = '#0f1318';
    ctx.fillRect(0, 0, size.width, size.height);

    const fontPx = FONT_PX_BY_SCALE[settings.labelScale];
    ctx.font = `500 ${fontPx}px "JetBrains Mono", ui-monospace, monospace`;

    // Horizontal gridlines & price ticks
    const gridRows = 6;
    const span = Math.max(1e-9, priceRange.max - priceRange.min);
    const priceToY = (p: number) =>
      plotHeight - ((p - priceRange.min) / span) * plotHeight;
    const yToPrice = (y: number) =>
      priceRange.min + ((plotHeight - y) / plotHeight) * span;

    ctx.lineWidth = 1;
    for (let i = 0; i <= gridRows; i++) {
      const ratio = i / gridRows;
      const y = Math.round(ratio * plotHeight) + 0.5;
      ctx.strokeStyle = '#1b222c';
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(plotWidth, y);
      ctx.stroke();

      const priceVal = priceRange.max - ratio * span;
      if (i > 0 && i < gridRows) {
        ctx.fillStyle = '#8b95a5';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(formatPriceSmart(priceVal), plotWidth + 8, y);
      }
    }

    // Axis dividers
    ctx.strokeStyle = '#252f3d';
    ctx.beginPath();
    ctx.moveTo(plotWidth + 0.5, 0);
    ctx.lineTo(plotWidth + 0.5, plotHeight);
    ctx.moveTo(0, plotHeight + 0.5);
    ctx.lineTo(size.width, plotHeight + 0.5);
    ctx.stroke();

    if (visibleCandles.length === 0) return;

    const count = visibleCandles.length;
    const slotW = plotWidth / count;
    const bodyW = Math.max(2, Math.min(18, Math.floor(slotW * 0.68)));

    // Vertical time ticks (~6-8 ticks)
    const tickStride = Math.max(1, Math.ceil(count / 7));
    for (let i = 0; i < count; i += tickStride) {
      const cx = Math.round(i * slotW + slotW / 2) + 0.5;
      ctx.strokeStyle = '#171d25';
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, plotHeight);
      ctx.stroke();

      const label = formatAxisTime(
        visibleCandles[i].openTime,
        timeframe,
        settings.showUtcTimestamps,
      );
      ctx.fillStyle = '#8b95a5';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, cx, plotHeight + bottomAxisHeight / 2);
    }

    // Optional volume histogram along bottom 16% of plot
    if (settings.showVolume) {
      const maxVolHeight = plotHeight * 0.16;
      for (let i = 0; i < count; i++) {
        const c = visibleCandles[i];
        const vh = (c.volume / priceRange.maxVol) * maxVolHeight;
        const xLeft = i * slotW + (slotW - bodyW) / 2;
        const isBull = c.close >= c.open;
        ctx.fillStyle = isBull
          ? c.isClosed
            ? 'rgba(34, 181, 155, 0.18)'
            : 'rgba(34, 181, 155, 0.10)'
          : c.isClosed
            ? 'rgba(224, 88, 99, 0.18)'
            : 'rgba(224, 88, 99, 0.10)';
        ctx.fillRect(xLeft, plotHeight - vh, bodyW, vh);
      }
    }

    // Draw candles
    for (let i = 0; i < count; i++) {
      const c = visibleCandles[i];
      const cx = Math.round(i * slotW + slotW / 2);
      const yHigh = priceToY(c.high);
      const yLow = priceToY(c.low);
      const yOpen = priceToY(c.open);
      const yClose = priceToY(c.close);
      const isBull = c.close >= c.open;
      const upColor = '#22b59b';
      const downColor = '#e05863';
      const strokeColor = isBull ? upColor : downColor;
      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
      const xLeft = Math.round(cx - bodyW / 2);

      // Wick
      ctx.save();
      if (!c.isClosed) {
        ctx.globalAlpha = 0.68;
      }
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = Math.max(1, Math.min(2, bodyW * 0.16));
      ctx.beginPath();
      ctx.moveTo(cx + 0.5, yHigh);
      ctx.lineTo(cx + 0.5, yLow);
      ctx.stroke();

      if (settings.visualStyle === 'bars') {
        const tickHalf = Math.max(2, bodyW / 2);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(cx - tickHalf, yOpen);
        ctx.lineTo(cx, yOpen);
        ctx.moveTo(cx, yClose);
        ctx.lineTo(cx + tickHalf, yClose);
        ctx.stroke();
      } else {
        const isHollow = settings.visualStyle === 'hollow' && isBull;
        if (!c.isClosed) {
          // Forming candle: translucent fill + dashed border so user never mistakes it for a closed confirmation
          ctx.fillStyle = isBull
            ? 'rgba(34, 181, 155, 0.28)'
            : 'rgba(224, 88, 99, 0.28)';
          ctx.fillRect(xLeft, bodyTop, bodyW, bodyH);
          ctx.setLineDash([3, 2]);
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = 1.25;
          ctx.strokeRect(xLeft + 0.5, bodyTop + 0.5, Math.max(1, bodyW - 1), Math.max(1, bodyH - 1));
        } else if (isHollow) {
          ctx.fillStyle = '#0f1318';
          ctx.fillRect(xLeft, bodyTop, bodyW, bodyH);
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = 1.25;
          ctx.strokeRect(xLeft + 0.5, bodyTop + 0.5, Math.max(1, bodyW - 1), Math.max(1, bodyH - 1));
        } else {
          ctx.fillStyle = strokeColor;
          ctx.fillRect(xLeft, bodyTop, bodyW, bodyH);
        }
      }
      ctx.restore();

      // Explicit FORMING callout next to forming candle
      if (!c.isClosed && settings.showClosedVsFormingBadge) {
        const label = 'FORMING';
        const tagY = Math.max(18, yHigh - 12);
        ctx.save();
        ctx.font = `600 ${Math.max(9, fontPx - 1)}px "JetBrains Mono", monospace`;
        const textW = ctx.measureText(label).width;
        const pillW = textW + 10;
        const pillX = Math.min(plotWidth - pillW - 4, Math.max(4, cx - pillW / 2));
        ctx.fillStyle = 'rgba(245, 158, 11, 0.16)';
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.7)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(pillX, tagY - 9, pillW, 17, 3);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fbbf24';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, pillX + pillW / 2, tagY);
        ctx.restore();
      }
    }

    // Current latest close price dashed line & right-scale pill
    const latest = visibleCandles[visibleCandles.length - 1];
    if (latest) {
      const yLast = priceToY(latest.close);
      const isBull = latest.close >= latest.open;
      const lineColor = isBull ? '#22b59b' : '#e05863';
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = lineColor;
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      ctx.moveTo(0, yLast);
      ctx.lineTo(plotWidth, yLast);
      ctx.stroke();
      ctx.restore();

      const tagH = 20;
      const tagY = Math.max(tagH / 2, Math.min(plotHeight - tagH / 2, yLast));
      ctx.fillStyle = lineColor;
      ctx.fillRect(plotWidth + 1, tagY - tagH / 2, rightAxisWidth - 2, tagH);
      ctx.fillStyle = '#ffffff';
      ctx.font = `600 ${fontPx}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(formatPriceSmart(latest.close), plotWidth + 7, tagY);
    }

    // Interactive Crosshair
    if (hoverPos && hoverPos.x >= 0 && hoverPos.x <= plotWidth && hoverPos.y >= 0 && hoverPos.y <= plotHeight) {
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hoverPos.x, 0);
      ctx.lineTo(hoverPos.x, plotHeight);
      ctx.moveTo(0, hoverPos.y);
      ctx.lineTo(plotWidth, hoverPos.y);
      ctx.stroke();
      ctx.restore();

      const hoverPrice = yToPrice(hoverPos.y);
      const hTagH = 19;
      const hTagY = Math.max(hTagH / 2, Math.min(plotHeight - hTagH / 2, hoverPos.y));
      ctx.fillStyle = '#334155';
      ctx.fillRect(plotWidth + 1, hTagY - hTagH / 2, rightAxisWidth - 2, hTagH);
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(formatPriceSmart(hoverPrice), plotWidth + 7, hTagY);

      if (hoveredCandle) {
        const tLabel = formatFullTimestamp(
          hoveredCandle.candle.openTime,
          settings.showUtcTimestamps,
        );
        ctx.font = `500 ${fontPx}px "JetBrains Mono", monospace`;
        const tW = ctx.measureText(tLabel).width + 14;
        const tX = Math.max(4, Math.min(plotWidth - tW - 4, hoverPos.x - tW / 2));
        ctx.fillStyle = '#334155';
        ctx.fillRect(tX, plotHeight + 2, tW, bottomAxisHeight - 4);
        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tLabel, tX + tW / 2, plotHeight + bottomAxisHeight / 2);
      }
    }
  }, [
    bottomAxisHeight,
    hoverPos,
    hoveredCandle,
    plotHeight,
    plotWidth,
    priceRange,
    rightAxisWidth,
    settings,
    size.height,
    size.width,
    timeframe,
    visibleCandles,
  ]);

  useEffect(() => {
    const id = requestAnimationFrame(drawChart);
    return () => cancelAnimationFrame(id);
  }, [drawChart]);

  const handleMouseDown = (e: ReactMouseEvent<HTMLCanvasElement>) => {
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startOffset: clampedOffset,
    };
  };

  const handleMouseMove = (e: ReactMouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    setHoverPos({ x, y });

    if (dragStateRef.current.active && visibleCandles.length > 0) {
      const slotW = plotWidth / Math.max(1, visibleCandles.length);
      const dx = e.clientX - dragStateRef.current.startX;
      // Dragging right reveals older history (increases offsetFromRight)
      const deltaBars = Math.round(dx / Math.max(2, slotW));
      const nextOffset = Math.max(
        0,
        Math.min(maxOffset, dragStateRef.current.startOffset + deltaBars),
      );
      setOffsetFromRight(nextOffset);
    }
  };

  const handleMouseUpOrLeave = () => {
    dragStateRef.current.active = false;
  };

  const handleWheel = (e: ReactWheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      const panBars = Math.round(e.deltaX / 12);
      setOffsetFromRight((prev) => Math.max(0, Math.min(maxOffset, prev - panBars)));
      return;
    }
    const factor = e.deltaY > 0 ? 1.15 : 0.87;
    setVisibleBars((prev) => Math.max(18, Math.min(340, Math.round(prev * factor))));
  };

  const readoutCandle =
    hoveredCandle?.candle ?? visibleCandles[visibleCandles.length - 1] ?? null;

  const pctChange =
    readoutCandle && readoutCandle.open !== 0
      ? ((readoutCandle.close - readoutCandle.open) / readoutCandle.open) * 100
      : 0;

  return (
    <div className="overflow-hidden rounded-lg border border-ivory-line bg-[#0f1318] text-slate-200">
      {/* Top chart readout & zoom toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-[#131820] px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono tabular-nums">
          <span className="font-semibold text-white">{coinLabel}</span>
          <span className="text-slate-500">·</span>
          <span className="text-teal-300">{timeframe}</span>
          {capability.mode === 'aggregated' && (
            <>
              <span className="text-slate-500">·</span>
              <span className="text-amber-300">{capability.label}</span>
            </>
          )}
          {readoutCandle && (
            <>
              <span className="text-slate-500">·</span>
              <span className="text-slate-400">
                O <strong className="text-slate-100">{formatPriceSmart(readoutCandle.open)}</strong>
              </span>
              <span className="text-slate-400">
                H <strong className="text-slate-100">{formatPriceSmart(readoutCandle.high)}</strong>
              </span>
              <span className="text-slate-400">
                L <strong className="text-slate-100">{formatPriceSmart(readoutCandle.low)}</strong>
              </span>
              <span className="text-slate-400">
                C{' '}
                <strong
                  className={
                    readoutCandle.close >= readoutCandle.open
                      ? 'text-emerald-400'
                      : 'text-rose-400'
                  }
                >
                  {formatPriceSmart(readoutCandle.close)}
                </strong>
              </span>
              <span
                className={
                  pctChange >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }
              >
                {pctChange >= 0 ? '+' : ''}
                {pctChange.toFixed(2)}%
              </span>
              <span className="text-slate-500">·</span>
              <span className="text-slate-400">
                {formatFullTimestamp(readoutCandle.openTime, settings.showUtcTimestamps)}
              </span>
              <span className="text-slate-500">·</span>
              <span
                className={
                  readoutCandle.isClosed
                    ? 'font-semibold text-emerald-300'
                    : 'font-semibold text-amber-300'
                }
              >
                {readoutCandle.isClosed ? 'CLOSED' : 'FORMING (NO CONFIRM)'}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onRequestOlderHistory}
            disabled={!hasMoreHistory || loadingOlder || capability.mode === 'unavailable'}
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/80 px-2 py-1 text-[11px] font-medium text-slate-200 whitespace-nowrap shrink-0 hover:bg-slate-700 disabled:opacity-40"
            title="Fetch older historical candles"
          >
            <ChevronLeft className="h-3 w-3" />
            <span>{loadingOlder ? 'Loading...' : hasMoreHistory ? 'Older' : 'Earliest'}</span>
          </button>
          <button
            type="button"
            onClick={() => setVisibleBars((v) => Math.max(18, Math.round(v * 0.78)))}
            className="rounded border border-slate-700 bg-slate-800/80 p-1 text-slate-200 hover:bg-slate-700"
            title="Zoom in"
            aria-label="Zoom in"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setVisibleBars((v) => Math.min(340, Math.round(v * 1.25)))}
            className="rounded border border-slate-700 bg-slate-800/80 p-1 text-slate-200 hover:bg-slate-700"
            title="Zoom out"
            aria-label="Zoom out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setVisibleBars(110);
              setOffsetFromRight(0);
            }}
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/80 px-2 py-1 text-[11px] font-medium text-slate-200 whitespace-nowrap shrink-0 hover:bg-slate-700"
            title="Reset zoom and jump to latest candle"
          >
            <Maximize2 className="h-3 w-3" />
            <span>Fit</span>
          </button>
          {clampedOffset > 0 && (
            <button
              type="button"
              onClick={() => setOffsetFromRight(0)}
              className="inline-flex items-center gap-1 rounded bg-teal px-2 py-1 text-[11px] font-semibold text-white whitespace-nowrap shrink-0 hover:bg-[#1e8379]"
            >
              <span>Live</span>
              <ChevronRight className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Interactive Canvas Viewport */}
      <div
        ref={containerRef}
        className="relative h-[500px] w-full select-none sm:h-[540px]"
      >
        <canvas
          ref={canvasRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUpOrLeave}
          onMouseLeave={() => {
            handleMouseUpOrLeave();
            setHoverPos(null);
          }}
          onWheel={handleWheel}
          className="h-full w-full cursor-crosshair block"
        />

        {loading && candles.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0f1318]/85 px-4 text-center">
            <RefreshCw className="mb-2 h-5 w-5 animate-spin text-teal-400" />
            <p className="text-sm font-medium text-slate-200">
              Loading {coinLabel} · {timeframe} candles from Hyperliquid public feed...
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Checking local IndexedDB cache and syncing latest closed bars.
            </p>
          </div>
        )}

        {capability.mode === 'unavailable' && !loading && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0f1318]/90 px-4 text-center">
            <p className="text-sm font-semibold text-slate-100">
              {timeframe} is unavailable for {coinLabel}
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-400">
              Hyperliquid does not expose {timeframe} natively for this instrument and no
              smaller native interval is available to aggregate it cleanly.
            </p>
          </div>
        )}

        {error && !loading && candles.length === 0 && capability.mode !== 'unavailable' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0f1318]/90 px-4 text-center">
            <p className="text-sm font-semibold text-rose-300">
              Unable to load candles
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-400">{error}</p>
            <button
              type="button"
              onClick={onRetryLoad}
              className="mt-3 inline-flex items-center gap-1.5 rounded bg-teal px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1e8379]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry feed</span>
            </button>
          </div>
        )}
      </div>

      {/* Quiet Footer Telemetry */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-[#131820] px-3 py-1.5 text-[11px] text-slate-400 font-mono tabular-nums">
        <span>
          Drag chart to pan left · Wheel to zoom · {visibleCandles.length} of {total} bars shown
        </span>
        <span>
          {candles.filter((c) => c.isClosed).length} closed ·{' '}
          {candles.some((c) => !c.isClosed) ? '1 forming' : '0 forming'}
        </span>
      </div>
    </div>
  );
}
