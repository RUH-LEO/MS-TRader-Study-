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
  Download,
  Maximize2,
  RefreshCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  ChartLabelScale,
  CrossTfOverlayItem,
  LiveCandle,
  LiveChartSettings,
  LiveOverlayVisibility,
  LiveTimeframe,
  MotherCandleBox,
  StructureBoxZone,
  StructureEventMark,
  StructurePointMark,
  StudyTradeSignal,
  TimeframeCapability,
  TimeframeStructureResult,
  WhyMarkTarget,
} from '../types/liveMarking';

interface LiveCandlestickChartProps {
  coinLabel: string;
  timeframe: LiveTimeframe;
  capability: TimeframeCapability;
  candles: LiveCandle[];
  structure: TimeframeStructureResult | null;
  crossTfOverlays: CrossTfOverlayItem[];
  signals: StudyTradeSignal[];
  overlays: LiveOverlayVisibility;
  loading: boolean;
  loadingOlder: boolean;
  hasMoreHistory: boolean;
  error: string | null;
  settings: LiveChartSettings;
  replayActive: boolean;
  selectedMarkId: string | null;
  onSelectMark: (target: WhyMarkTarget | null) => void;
  onRequestOlderHistory: () => void;
  onRetryLoad: () => void;
}

interface HitRegion {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  priority: number;
  target: WhyMarkTarget;
  hoverSummary?: string;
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
    if (tf === '1d' || tf === '1w' || tf === '1M') return `${day} ${mon}`;
    return `${day} ${mon} ${hh}:${mm}`;
  }
  const mon = d.toLocaleString('en-US', { month: 'short' });
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (tf === '1d' || tf === '1w' || tf === '1M') return `${day} ${mon}`;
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

function findBarIndexByTime(visibleCandles: readonly LiveCandle[], timeMs: number): number | null {
  if (visibleCandles.length === 0) return null;
  if (timeMs <= visibleCandles[0].openTime) return 0;
  if (timeMs >= visibleCandles[visibleCandles.length - 1].closeTime) {
    return visibleCandles.length - 1;
  }
  for (let i = 0; i < visibleCandles.length; i += 1) {
    if (timeMs >= visibleCandles[i].openTime && timeMs <= visibleCandles[i].closeTime) {
      return i;
    }
    if (visibleCandles[i].openTime >= timeMs) return i;
  }
  return visibleCandles.length - 1;
}

function rectsOverlap(
  a: { x1: number; y1: number; x2: number; y2: number },
  b: { x1: number; y1: number; x2: number; y2: number },
  pad = 3,
): boolean {
  return !(a.x2 + pad <= b.x1 || b.x2 + pad <= a.x1 || a.y2 + pad <= b.y1 || b.y2 + pad <= a.y1);
}

const STEP2_POINT_KEYS = new Set(['1', '2', '3', '3?']);

export function LiveCandlestickChart({
  coinLabel,
  timeframe,
  capability,
  candles,
  structure,
  crossTfOverlays,
  signals,
  overlays,
  loading,
  loadingOlder,
  hasMoreHistory,
  error,
  settings,
  replayActive,
  selectedMarkId,
  onSelectMark,
  onRequestOlderHistory,
  onRetryLoad,
}: LiveCandlestickChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hitRegionsRef = useRef<HitRegion[]>([]);
  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 960,
    height: 540,
  });

  const [visibleBars, setVisibleBars] = useState<number>(120);
  const [offsetFromRight, setOffsetFromRight] = useState<number>(0);
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);
  const [hoveredBoxInfo, setHoveredBoxInfo] = useState<{
    x: number;
    y: number;
    lines: string[];
  } | null>(null);

  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startOffset: number;
  }>({ active: false, moved: false, startX: 0, startOffset: 0 });

  const autoOlderRequestedForLenRef = useRef<number>(0);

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
  const clampedVisible = Math.max(18, Math.min(360, visibleBars));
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

  useEffect(() => {
    if (
      !replayActive &&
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
    replayActive,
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
      min: min - span * 0.14,
      max: max + span * 0.14,
      maxVol: Math.max(maxVol, 1e-9),
    };
  }, [visibleCandles]);

  const rightAxisWidth = 86;
  const bottomAxisHeight = 28;
  const plotWidth = Math.max(100, size.width - rightAxisWidth);
  const plotHeight = Math.max(120, size.height - bottomAxisHeight);

  const hoveredCandle = useMemo(() => {
    if (!hoverPos || visibleCandles.length === 0) return null;
    if (hoverPos.x < 0 || hoverPos.x > plotWidth) return null;
    const slotW = plotWidth / Math.max(1, visibleCandles.length);
    const idx = Math.floor(hoverPos.x / slotW);
    if (idx < 0 || idx >= visibleCandles.length) return null;
    return { idx, candle: visibleCandles[idx] };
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
    const hits: HitRegion[] = [];

    // Background
    ctx.fillStyle = '#0f1318';
    ctx.fillRect(0, 0, size.width, size.height);

    const fontPx = FONT_PX_BY_SCALE[settings.labelScale];
    const span = Math.max(1e-9, priceRange.max - priceRange.min);
    const priceToY = (p: number) =>
      plotHeight - ((p - priceRange.min) / span) * plotHeight;
    const yToPrice = (y: number) =>
      priceRange.min + ((plotHeight - y) / plotHeight) * span;

    // Grid & right scale
    ctx.font = `500 ${fontPx}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.lineWidth = 1;
    const gridRows = 6;
    for (let i = 0; i <= gridRows; i += 1) {
      const ratio = i / gridRows;
      const y = Math.round(ratio * plotHeight) + 0.5;
      ctx.strokeStyle = '#1a2029';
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

    ctx.strokeStyle = '#252f3d';
    ctx.beginPath();
    ctx.moveTo(plotWidth + 0.5, 0);
    ctx.lineTo(plotWidth + 0.5, plotHeight);
    ctx.moveTo(0, plotHeight + 0.5);
    ctx.lineTo(size.width, plotHeight + 0.5);
    ctx.stroke();

    if (visibleCandles.length === 0) {
      hitRegionsRef.current = [];
      return;
    }

    const count = visibleCandles.length;
    const slotW = plotWidth / count;
    const bodyW = Math.max(2, Math.min(18, Math.floor(slotW * 0.68)));
    const firstVisTime = visibleCandles[0].openTime;
    const lastVisTime = visibleCandles[visibleCandles.length - 1].closeTime;

    const timeToXCenter = (timeMs: number): number | null => {
      if (timeMs < firstVisTime) return 0;
      if (timeMs > lastVisTime) return plotWidth;
      const idx = findBarIndexByTime(visibleCandles, timeMs);
      if (idx === null) return null;
      return idx * slotW + slotW / 2;
    };

    // Vertical time ticks
    const tickStride = Math.max(1, Math.ceil(count / 7));
    for (let i = 0; i < count; i += tickStride) {
      const cx = Math.round(i * slotW + slotW / 2) + 0.5;
      ctx.strokeStyle = '#161c24';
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

    // Clip to plot area for overlays & candles
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, plotWidth, plotHeight);
    ctx.clip();

    const isCheckMode = overlays.step2CheckMode;
    const placedLabelRects: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

    // 1. Optional Auto-Fib levels on active parent leg (L15) — hidden in Step 2 check mode
    if (!isCheckMode && overlays.showFibs && structure?.activeParentP2 && structure?.activeParentP3) {
      const anchorLow = Math.min(structure.activeParentP2, structure.activeParentP3);
      const anchorHigh = Math.max(structure.activeParentP2, structure.activeParentP3);
      const fibSpan = anchorHigh - anchorLow;
      if (fibSpan > 0) {
        const isBull = structure.parentDirection === 'bullish';
        const ratios = [0.236, 0.382, 0.5, 0.618];
        for (const r of ratios) {
          const lvl = isBull ? anchorHigh - fibSpan * r : anchorLow + fibSpan * r;
          const y = priceToY(lvl);
          if (y < 10 || y > plotHeight - 10) continue;
          ctx.save();
          ctx.setLineDash([2, 4]);
          ctx.strokeStyle =
            r <= 0.382 ? 'rgba(56, 189, 248, 0.38)' : 'rgba(245, 158, 11, 0.42)';
          ctx.beginPath();
          ctx.moveTo(plotWidth * 0.45, y);
          ctx.lineTo(plotWidth, y);
          ctx.stroke();
          ctx.fillStyle = r <= 0.382 ? 'rgba(125, 211, 252, 0.8)' : 'rgba(253, 224, 71, 0.8)';
          ctx.textAlign = 'right';
          ctx.textBaseline = 'bottom';
          ctx.font = `500 ${Math.max(9, fontPx - 1)}px "JetBrains Mono", monospace`;
          ctx.fillText(`${r} · ${formatPriceSmart(lvl)}`, plotWidth - 6, y - 2);
          ctx.restore();
        }
      }
    }

    // 2. Cross-TF Source-Tagged Box Overlays — hidden in Step 2 check mode
    if (!isCheckMode && overlays.showCrossTfOverlays) {
      for (const item of crossTfOverlays) {
        if (item.category !== 'box' || item.top === undefined || item.bottom === undefined) continue;
        if (item.endTime && item.endTime < firstVisTime) continue;
        const x1 = timeToXCenter(item.time) ?? 0;
        const x2 = item.endTime ? (timeToXCenter(item.endTime) ?? plotWidth) : plotWidth;
        if (x2 <= x1) continue;
        const yTop = priceToY(item.top);
        const yBot = priceToY(item.bottom);
        const h = Math.max(3, yBot - yTop);
        const isHist = item.status === 'historical';

        ctx.save();
        ctx.fillStyle = isHist
          ? 'rgba(148, 163, 184, 0.06)'
          : item.direction === 'bullish'
            ? 'rgba(45, 212, 191, 0.08)'
            : 'rgba(251, 146, 60, 0.08)';
        ctx.strokeStyle = isHist
          ? 'rgba(148, 163, 184, 0.25)'
          : item.direction === 'bullish'
            ? 'rgba(45, 212, 191, 0.45)'
            : 'rgba(251, 146, 60, 0.45)';
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 1;
        ctx.fillRect(x1, yTop, x2 - x1, h);
        ctx.strokeRect(x1, yTop, x2 - x1, h);

        ctx.font = `600 ${Math.max(9, fontPx - 1)}px "JetBrains Mono", monospace`;
        ctx.fillStyle = item.direction === 'bullish' ? '#5eead4' : '#fdba74';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        ctx.fillText(item.label, Math.min(plotWidth - 6, x2 - 4), yTop + 3);
        ctx.restore();
      }
    }

    // 3. Own-TF QML & Breaker Boxes (in Check Mode: parent QML/BRK only, including historical)
    const drawBox = (box: StructureBoxZone) => {
      if (isCheckMode && box.scope !== 'parent') return;
      if (box.kind === 'QML' && !overlays.showQmlBoxes) return;
      if (box.kind === 'BRK' && !overlays.showBreakerBoxes) return;
      if (!isCheckMode && box.status === 'historical' && !overlays.showHistoricalBoxes) return;
      if (box.endTime && box.endTime < firstVisTime) return;
      if (box.sourceCandleTime > lastVisTime) return;

      const xStart = timeToXCenter(box.sourceCandleTime) ?? 0;
      const xEnd = box.endTime
        ? Math.min(plotWidth, (timeToXCenter(box.endTime) ?? plotWidth) + Math.min(slotW * 0.35, bodyW * 0.6))
        : plotWidth;
      if (xEnd <= xStart) return;

      const yTop = priceToY(box.top);
      const yBot = priceToY(box.bottom);
      const boxH = Math.max(4, yBot - yTop);
      const isHist = box.status === 'historical';
      const isSelected = selectedMarkId === box.id;

      const fillCol = isHist
        ? 'rgba(148, 163, 184, 0.08)'
        : box.kind === 'QML'
          ? 'rgba(34, 211, 238, 0.14)'
          : 'rgba(245, 158, 11, 0.14)';
      const borderCol = isSelected
        ? '#ffffff'
        : isHist
          ? 'rgba(148, 163, 184, 0.48)'
          : box.kind === 'QML'
            ? 'rgba(34, 211, 238, 0.72)'
            : 'rgba(245, 158, 11, 0.76)';

      ctx.save();
      ctx.fillStyle = fillCol;
      ctx.fillRect(xStart, yTop, xEnd - xStart, boxH);
      if (isHist) ctx.setLineDash([3, 3]);
      ctx.strokeStyle = borderCol;
      ctx.lineWidth = isSelected ? 2 : 1.15;
      ctx.strokeRect(xStart + 0.5, yTop + 0.5, Math.max(2, xEnd - xStart - 1), boxH);

      const baseKindLabel = box.kind === 'BRK' ? 'Breaker' : 'QML';
      const tagText = `${box.scope === 'local' ? 'Local ' : ''}${baseKindLabel} ${box.sourcePointLabel}${
        box.status === 'tested' ? ' · tested' : isHist ? ' · historical' : ''
      }`;
      ctx.font = `600 ${Math.max(9, fontPx - 1)}px "JetBrains Mono", monospace`;
      const tw = ctx.measureText(tagText).width;
      const th = Math.max(12, fontPx + 2);
      const prefX = Math.min(plotWidth - tw - 6, Math.max(4, xStart + 5));
      let tagY = Math.max(4, Math.min(plotHeight - th - 4, yTop + 3));
      let tagRect = { x1: prefX, y1: tagY, x2: prefX + tw, y2: tagY + th };
      for (let step = 0; step < 5; step += 1) {
        if (!placedLabelRects.some((r) => rectsOverlap(r, tagRect, 2))) break;
        tagY = Math.max(4, Math.min(plotHeight - th - 4, tagY + th + 2));
        tagRect = { x1: prefX, y1: tagY, x2: prefX + tw, y2: tagY + th };
      }
      placedLabelRects.push(tagRect);

      ctx.fillStyle = isHist
        ? '#cbd5e1'
        : box.kind === 'QML'
          ? '#67e8f9'
          : '#fcd34d';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(tagText, tagRect.x1, tagRect.y1);
      ctx.restore();

      hits.push({
        id: box.id,
        x1: xStart,
        y1: yTop,
        x2: xEnd,
        y2: yTop + boxH,
        priority: 1,
        target: { kind: 'box', item: box },
        hoverSummary: `${box.sourceTf} · ${box.scope.toUpperCase()} ${box.kind} (${box.sourcePointLabel}) · ${formatFullTimestamp(box.sourceCandleTime, settings.showUtcTimestamps)} · Bounds: ${formatPriceSmart(box.bottom)} – ${formatPriceSmart(box.top)} · Rule: ${box.rule.ruleId} · Status: ${box.status}`,
      });
    };

    for (const box of structure?.boxes ?? []) {
      drawBox(box);
    }

    // 4. Mother Candle Zones (L03-R05) — hidden in Step 2 check mode
    if (!isCheckMode && overlays.showMotherCandles) {
      for (const mc of (structure?.motherCandles ?? []).slice(-6)) {
        if (mc.openTime < firstVisTime || mc.openTime > lastVisTime) continue;
        const x1 = timeToXCenter(mc.openTime);
        if (x1 === null) continue;
        const yTop = priceToY(mc.highPrice);
        const yBot = priceToY(mc.lowPrice);
        const xEnd = Math.min(plotWidth, x1 + slotW * 5);
        ctx.save();
        ctx.setLineDash([2, 2]);
        ctx.strokeStyle =
          mc.status === 'cancelled' ? 'rgba(244, 63, 94, 0.45)' : 'rgba(167, 139, 250, 0.6)';
        ctx.strokeRect(x1 - bodyW / 2, yTop, Math.max(bodyW, xEnd - x1), Math.max(4, yBot - yTop));
        ctx.font = `600 9px "JetBrains Mono", monospace`;
        ctx.fillStyle = mc.status === 'cancelled' ? '#fda4af' : '#c4b5fd';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(mc.status === 'cancelled' ? 'MC×' : 'MC', x1 - bodyW / 2, yTop - 2);
        ctx.restore();

        hits.push({
          id: mc.id,
          x1: x1 - bodyW / 2,
          y1: yTop - 12,
          x2: xEnd,
          y2: yBot,
          priority: 2,
          target: { kind: 'mother', item: mc },
        });
      }
    }

    // 5. Volume Histogram
    if (settings.showVolume) {
      const maxVolHeight = plotHeight * 0.14;
      for (let i = 0; i < count; i += 1) {
        const c = visibleCandles[i];
        const vh = (c.volume / priceRange.maxVol) * maxVolHeight;
        const xLeft = i * slotW + (slotW - bodyW) / 2;
        const isBull = c.close >= c.open;
        ctx.fillStyle = isBull
          ? c.isClosed
            ? 'rgba(34, 181, 155, 0.17)'
            : 'rgba(34, 181, 155, 0.09)'
          : c.isClosed
            ? 'rgba(224, 88, 99, 0.17)'
            : 'rgba(224, 88, 99, 0.09)';
        ctx.fillRect(xLeft, plotHeight - vh, bodyW, vh);
      }
    }

    // 6. Candlesticks
    for (let i = 0; i < count; i += 1) {
      const c = visibleCandles[i];
      const cx = Math.round(i * slotW + slotW / 2);
      const yHigh = priceToY(c.high);
      const yLow = priceToY(c.low);
      const yOpen = priceToY(c.open);
      const yClose = priceToY(c.close);
      const isBull = c.close >= c.open;
      const strokeColor = isBull ? '#22b59b' : '#e05863';
      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
      const xLeft = Math.round(cx - bodyW / 2);

      ctx.save();
      if (!c.isClosed) ctx.globalAlpha = 0.68;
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
      } else if (!c.isClosed) {
        ctx.fillStyle = isBull ? 'rgba(34, 181, 155, 0.28)' : 'rgba(224, 88, 99, 0.28)';
        ctx.fillRect(xLeft, bodyTop, bodyW, bodyH);
        ctx.setLineDash([3, 2]);
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 1.25;
        ctx.strokeRect(xLeft + 0.5, bodyTop + 0.5, Math.max(1, bodyW - 1), Math.max(1, bodyH - 1));
      } else if (settings.visualStyle === 'hollow' && isBull) {
        ctx.fillStyle = '#0f1318';
        ctx.fillRect(xLeft, bodyTop, bodyW, bodyH);
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 1.25;
        ctx.strokeRect(xLeft + 0.5, bodyTop + 0.5, Math.max(1, bodyW - 1), Math.max(1, bodyH - 1));
      } else {
        ctx.fillStyle = strokeColor;
        ctx.fillRect(xLeft, bodyTop, bodyW, bodyH);
      }
      ctx.restore();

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

    // 7. Structure Event Lines & Badges — hidden in Step 2 check mode
    const drawEvent = (evt: StructureEventMark) => {
      if (isCheckMode) return;
      if (evt.kind === 'BOS' && !overlays.showBos) return;
      if (evt.kind === 'MSS' && !overlays.showMss) return;
      if ((evt.kind === 'FAILED_MSS' || evt.kind === 'SWEEP') && !overlays.showSweepsAndFailedMss) return;
      if (evt.kind === 'HANDOFF' && !overlays.showLocalAE) return;
      if ((evt.kind === 'THREE_WAVE_IGNORE' || evt.kind === 'FIRST_VAR_VOID') && !overlays.showLocalAE) return;
      if (evt.time < firstVisTime || evt.time > lastVisTime) return;

      const x = timeToXCenter(evt.time);
      if (x === null) return;
      const y = priceToY(evt.price);
      const isSelected = selectedMarkId === evt.id;

      const color =
        evt.kind === 'MSS'
          ? evt.direction === 'bullish'
            ? '#34d399'
            : '#fb7185'
          : evt.kind === 'BOS'
            ? '#38bdf8'
            : evt.kind === 'FAILED_MSS'
              ? '#f43f5e'
              : evt.kind === 'SWEEP'
                ? '#fbbf24'
                : '#c084fc';

      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = color;
      ctx.lineWidth = isSelected ? 2 : 1.1;
      const lineStart = evt.referenceTime
        ? Math.max(0, timeToXCenter(evt.referenceTime) ?? x - slotW * 6)
        : Math.max(0, x - slotW * 5);
      ctx.beginPath();
      ctx.moveTo(lineStart, y);
      ctx.lineTo(x, y);
      ctx.stroke();

      ctx.font = `700 ${Math.max(9, fontPx - 1)}px "JetBrains Mono", monospace`;
      const tw = ctx.measureText(evt.label).width;
      const pw = tw + 10;
      const px = Math.min(plotWidth - pw - 2, Math.max(2, x - pw / 2));
      const py = evt.direction === 'bullish' ? Math.max(12, y - 16) : Math.min(plotHeight - 20, y + 6);

      ctx.fillStyle = '#0f1318';
      ctx.strokeStyle = isSelected ? '#ffffff' : color;
      ctx.lineWidth = isSelected ? 1.8 : 1;
      ctx.beginPath();
      ctx.roundRect(px, py, pw, 16, 3);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(evt.label, px + pw / 2, py + 8);
      ctx.restore();

      hits.push({
        id: evt.id,
        x1: px,
        y1: py,
        x2: px + pw,
        y2: py + 16,
        priority: 4,
        target: { kind: 'event', item: evt },
      });
    };

    for (const evt of structure?.events ?? []) {
      drawEvent(evt);
    }

    // 8. Parent 1-2-3 (with same-price label merging & non-overlapping leader stagger)
    // Structural leg connectors (Parent 1-2-3 teal dashed, Local A-E violet dotted when not Check Mode)
    if (overlays.showParent123 && structure) {
      const parentLegPts = structure.points.filter(
        (p) => p.scope === 'parent' && STEP2_POINT_KEYS.has(p.pointKey),
      );
      if (parentLegPts.length >= 2) {
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = 'rgba(45, 212, 191, 0.42)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        let started = false;
        for (const pt of parentLegPts) {
          const px = timeToXCenter(pt.extremeTime);
          if (px === null) continue;
          const py = priceToY(pt.price);
          if (!started) {
            ctx.moveTo(px, py);
            started = true;
          } else {
            ctx.lineTo(px, py);
          }
        }
        if (started) ctx.stroke();
        ctx.restore();
      }
    }

    if (!isCheckMode && overlays.showLocalAE && structure) {
      const localLegPts = structure.points.filter(
        (p) => p.scope === 'local' && p.label !== 'C→1',
      );
      if (localLegPts.length >= 2) {
        ctx.save();
        ctx.setLineDash([2, 3]);
        ctx.strokeStyle = 'rgba(192, 132, 252, 0.48)';
        ctx.lineWidth = 1.15;
        ctx.beginPath();
        let started = false;
        for (const pt of localLegPts) {
          const px = timeToXCenter(pt.extremeTime);
          if (px === null) continue;
          const py = priceToY(pt.price);
          if (!started) {
            ctx.moveTo(px, py);
            started = true;
          } else {
            ctx.lineTo(px, py);
          }
        }
        if (started) ctx.stroke();
        ctx.restore();
      }
    }

    // Merge visible points that share exact (extremeTime, price) so labels never stack on one anchor
    interface MergedPointGroup {
      primary: StructurePointMark;
      labels: string[];
      isSelected: boolean;
    }
    const mergedPointGroups: MergedPointGroup[] = [];
    for (const pt of structure?.points ?? []) {
      if (isCheckMode && (pt.scope !== 'parent' || !STEP2_POINT_KEYS.has(pt.pointKey))) continue;
      if (pt.scope === 'parent' && !overlays.showParent123) continue;
      if (pt.scope === 'local' && !overlays.showLocalAE) continue;
      if (pt.extremeTime < firstVisTime || pt.extremeTime > lastVisTime) continue;

      const existing = mergedPointGroups.find(
        (g) =>
          g.primary.scope === pt.scope &&
          g.primary.extremeTime === pt.extremeTime &&
          Math.abs(g.primary.price - pt.price) < 1e-8,
      );
      if (existing) {
        if (!existing.labels.includes(pt.label)) {
          existing.labels.push(pt.label);
        }
        if (selectedMarkId === pt.id) existing.isSelected = true;
      } else {
        mergedPointGroups.push({
          primary: pt,
          labels: [pt.label],
          isSelected: selectedMarkId === pt.id,
        });
      }
    }

    for (const group of mergedPointGroups) {
      const pt = group.primary;
      const x = timeToXCenter(pt.extremeTime);
      if (x === null) continue;
      const y = priceToY(pt.price);
      const displayLabel = group.labels.join(' / ');
      const isSelected = group.isSelected;

      const isHigh =
        (pt.direction === 'bullish' &&
          (pt.pointKey === '1' || pt.pointKey === '3' || pt.pointKey === '3.1' || pt.pointKey === '3.2' || pt.pointKey === '3.3' || pt.pointKey === '3?' || pt.pointKey === 'B' || pt.pointKey === 'D')) ||
        (pt.direction === 'bearish' &&
          (pt.pointKey === '2' || pt.pointKey === 'A' || pt.pointKey === 'C' || pt.pointKey === 'E' || pt.pointKey === 'E?'));

      const bgColor =
        pt.status === 'developing'
          ? 'rgba(245, 158, 11, 0.22)'
          : pt.scope === 'parent'
            ? 'rgba(20, 184, 166, 0.24)'
            : 'rgba(168, 85, 247, 0.24)';
      const fgColor =
        pt.status === 'developing'
          ? '#fbbf24'
          : pt.scope === 'parent'
            ? '#5eead4'
            : '#d8b4fe';
      const borderColor = isSelected ? '#ffffff' : fgColor;

      ctx.save();
      ctx.font = `700 ${fontPx}px "JetBrains Mono", monospace`;
      const tw = ctx.measureText(displayLabel).width;
      const bw = Math.max(22, tw + 12);
      const bh = 18;

      // Candidate positions to avoid label overlaps: stagger vertically first, then slightly horizontally
      const baseOffsetY = isHigh ? (pt.scope === 'local' ? -18 : -26) : (pt.scope === 'local' ? 18 : 26);
      const yStep = isHigh ? -22 : 22;
      const xShifts = [0, 22, -22, 42, -42];
      let chosenRect = {
        x1: Math.min(plotWidth - bw - 4, Math.max(4, x - bw / 2)),
        y1: Math.max(6, Math.min(plotHeight - bh - 6, y + baseOffsetY - bh / 2)),
        x2: 0,
        y2: 0,
      };
      chosenRect.x2 = chosenRect.x1 + bw;
      chosenRect.y2 = chosenRect.y1 + bh;

      let placed = false;
      for (let vIdx = 0; vIdx < 6 && !placed; vIdx += 1) {
        const tryCenterY = Math.max(
          bh / 2 + 4,
          Math.min(plotHeight - bh / 2 - 4, y + baseOffsetY + vIdx * yStep),
        );
        for (const dx of xShifts) {
          const bxTry = Math.min(plotWidth - bw - 4, Math.max(4, x - bw / 2 + dx));
          const byTry = tryCenterY - bh / 2;
          const cand = { x1: bxTry, y1: byTry, x2: bxTry + bw, y2: byTry + bh };
          if (!placedLabelRects.some((r) => rectsOverlap(r, cand, 3))) {
            chosenRect = cand;
            placed = true;
            break;
          }
        }
      }
      placedLabelRects.push(chosenRect);

      // Anchor dot + crisp leader line from extreme wick to nearest horizontal edge of label box
      ctx.fillStyle = fgColor;
      ctx.beginPath();
      ctx.arc(x, y, 2.5, 0, Math.PI * 2);
      ctx.fill();

      const targetLineX = chosenRect.x1 + bw / 2;
      const targetLineY = isHigh ? chosenRect.y2 : chosenRect.y1;
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(targetLineX, targetLineY);
      ctx.stroke();

      ctx.fillStyle = bgColor;
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = isSelected ? 2 : 1.1;
      ctx.beginPath();
      ctx.roundRect(chosenRect.x1, chosenRect.y1, bw, bh, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = fgColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(displayLabel, chosenRect.x1 + bw / 2, chosenRect.y1 + bh / 2);
      ctx.restore();

      hits.push({
        id: pt.id,
        x1: chosenRect.x1,
        y1: chosenRect.y1,
        x2: chosenRect.x2,
        y2: chosenRect.y2,
        priority: 5,
        target: { kind: 'point', item: pt },
      });
    }

    // 9. Cross-TF Event Badges ([1m] MSS+, [5m] BOS, etc.) — hidden in Step 2 check mode
    if (!isCheckMode && overlays.showCrossTfOverlays) {
      let stagger = 0;
      for (const item of crossTfOverlays) {
        if (item.category !== 'event' || item.price === undefined) continue;
        if (item.time < firstVisTime || item.time > lastVisTime) continue;
        const x = timeToXCenter(item.time);
        if (x === null) continue;
        const y = Math.max(22, Math.min(plotHeight - 24, priceToY(item.price) + (stagger % 2 === 0 ? -18 : 18)));
        stagger += 1;

        ctx.save();
        ctx.font = `600 ${Math.max(9, fontPx - 1)}px "JetBrains Mono", monospace`;
        const tw = ctx.measureText(item.label).width;
        const pw = tw + 10;
        const px = Math.min(plotWidth - pw - 2, Math.max(2, x - pw / 2));
        const py = y - 8;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
        ctx.strokeStyle = item.direction === 'bullish' ? '#2dd4bf' : '#fb923c';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(px, py, pw, 16, 3);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = item.direction === 'bullish' ? '#99f6e4' : '#fed7aa';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(item.label, px + pw / 2, py + 8);
        ctx.restore();
      }
    }

    // 10. SBT Study Signals (M1–M5, M7, M8) — hidden in Step 2 check mode
    if (!isCheckMode && overlays.showSignals) {
      for (const sig of signals) {
        if (sig.time < firstVisTime || sig.time > lastVisTime) continue;
        const x = timeToXCenter(sig.time);
        if (x === null) continue;
        const isLong = sig.direction === 'long';
        const c = visibleCandles.find((bar) => bar.openTime === sig.time);
        const anchorY = c ? priceToY(isLong ? c.low : c.high) : priceToY(sig.entryPrice);
        const py = isLong ? Math.min(plotHeight - 24, anchorY + 26) : Math.max(18, anchorY - 26);
        const text = sig.planStatus ? `${sig.model} ${sig.planStatus === 'invalid' ? 'INVALID' : 'WATCH'}` : `${sig.model} ${isLong ? '▲' : '▼'}${sig.newsCaution ? ' !' : ''}`;
        const isSelected = selectedMarkId === sig.id;

        ctx.save();
        ctx.font = `700 ${fontPx}px "JetBrains Mono", monospace`;
        const tw = ctx.measureText(text).width;
        const pw = tw + 12;
        const px = Math.min(plotWidth - pw - 4, Math.max(4, x - pw / 2));

        ctx.fillStyle = sig.planStatus ? '#475569' : isLong ? 'rgba(16, 185, 129, 0.92)' : 'rgba(225, 29, 72, 0.92)';
        ctx.strokeStyle = isSelected ? '#ffffff' : '#0f1318';
        ctx.lineWidth = isSelected ? 2 : 1;
        ctx.beginPath();
        ctx.roundRect(px, py - 9, pw, 18, 4);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, px + pw / 2, py);

        // If selected, draw SL / TP1 / TP2 levels cleanly to the right
        if (isSelected && !sig.planStatus) {
          const levels = [
            { price: sig.stopLoss, label: `SL ${formatPriceSmart(sig.stopLoss)}`, color: '#fb7185' },
            { price: sig.tp1, label: `TP1 ${formatPriceSmart(sig.tp1)}`, color: '#34d399' },
            { price: sig.tp2, label: `TP2 ${formatPriceSmart(sig.tp2)}`, color: '#60a5fa' },
          ];
          for (const lv of levels) {
            const ly = priceToY(lv.price);
            if (ly < 4 || ly > plotHeight - 4) continue;
            ctx.setLineDash([4, 3]);
            ctx.strokeStyle = lv.color;
            ctx.beginPath();
            ctx.moveTo(x, ly);
            ctx.lineTo(plotWidth, ly);
            ctx.stroke();
            ctx.fillStyle = lv.color;
            ctx.textAlign = 'right';
            ctx.textBaseline = 'bottom';
            ctx.fillText(lv.label, plotWidth - 6, ly - 2);
          }
        }
        ctx.restore();

        hits.push({
          id: sig.id,
          x1: px,
          y1: py - 9,
          x2: px + pw,
          y2: py + 9,
          priority: 6,
          target: { kind: 'signal', item: sig },
        });
      }
    }

    ctx.restore(); // end plot clip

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

    // Crosshair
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

    hitRegionsRef.current = hits;
  }, [
    bottomAxisHeight,
    crossTfOverlays,
    hoverPos,
    hoveredCandle,
    overlays,
    plotHeight,
    plotWidth,
    priceRange,
    rightAxisWidth,
    selectedMarkId,
    settings,
    signals,
    size.height,
    size.width,
    structure,
    timeframe,
    visibleCandles,
  ]);

  useEffect(() => {
    const id = requestAnimationFrame(drawChart);
    return () => cancelAnimationFrame(id);
  }, [drawChart]);

  const findTopHitAt = (x: number, y: number): HitRegion | null => {
    let best: HitRegion | null = null;
    for (const h of hitRegionsRef.current) {
      if (x >= h.x1 - 3 && x <= h.x2 + 3 && y >= h.y1 - 3 && y <= h.y2 + 3) {
        if (!best || h.priority >= best.priority) {
          best = h;
        }
      }
    }
    return best;
  };

  const handleMouseDown = (e: ReactMouseEvent<HTMLCanvasElement>) => {
    dragStateRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startOffset: clampedOffset,
    };
  };

  const handleMouseMove = (e: ReactMouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    setHoverPos({ x, y });

    // Find hovered box info
    const boxHits = hitRegionsRef.current.filter(
      (h) =>
        h.target.kind === 'box' &&
        h.hoverSummary &&
        x >= h.x1 &&
        x <= h.x2 &&
        y >= h.y1 &&
        y <= h.y2,
    );
    if (boxHits.length > 0) {
      const box = boxHits[boxHits.length - 1].target.item as StructureBoxZone;
      setHoveredBoxInfo({
        x,
        y,
        lines: [
          `${box.sourceTf} · ${box.scope.toUpperCase()} ${box.kind} (${box.sourcePointLabel}) · ${box.status.toUpperCase()}`,
          `Source candle: ${formatFullTimestamp(box.sourceCandleTime, settings.showUtcTimestamps)}`,
          `Bounds: ${formatPriceSmart(box.bottom)} – ${formatPriceSmart(box.top)}`,
          `Rule: ${box.rule.ruleId} (${box.rule.lecture})`,
        ],
      });
    } else {
      setHoveredBoxInfo(null);
    }

    if (dragStateRef.current.active && visibleCandles.length > 0) {
      const dx = e.clientX - dragStateRef.current.startX;
      if (Math.abs(dx) > 4) {
        dragStateRef.current.moved = true;
      }
      const slotW = plotWidth / Math.max(1, visibleCandles.length);
      const deltaBars = Math.round(dx / Math.max(2, slotW));
      const nextOffset = Math.max(
        0,
        Math.min(maxOffset, dragStateRef.current.startOffset + deltaBars),
      );
      setOffsetFromRight(nextOffset);
    }
  };

  const handleMouseUp = (e: ReactMouseEvent<HTMLCanvasElement>) => {
    const wasClick = dragStateRef.current.active && !dragStateRef.current.moved;
    dragStateRef.current.active = false;
    if (!wasClick) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const hit = findTopHitAt(x, y);
    onSelectMark(hit ? hit.target : null);
  };

  const handleMouseLeave = () => {
    dragStateRef.current.active = false;
    setHoverPos(null);
    setHoveredBoxInfo(null);
  };

  const handleWheel = (e: ReactWheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      const panBars = Math.round(e.deltaX / 12);
      setOffsetFromRight((prev) => Math.max(0, Math.min(maxOffset, prev - panBars)));
      return;
    }
    const factor = e.deltaY > 0 ? 1.15 : 0.87;
    setVisibleBars((prev) => Math.max(18, Math.min(360, Math.round(prev * factor))));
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
          {replayActive && (
            <>
              <span className="text-slate-500">·</span>
              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                REPLAY
              </span>
            </>
          )}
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
              <span className={pctChange >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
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
            disabled={!hasMoreHistory || loadingOlder || capability.mode === 'unavailable' || replayActive}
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
            onClick={() => setVisibleBars((v) => Math.min(360, Math.round(v * 1.25)))}
            className="rounded border border-slate-700 bg-slate-800/80 p-1 text-slate-200 hover:bg-slate-700"
            title="Zoom out"
            aria-label="Zoom out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setVisibleBars(120);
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
          <button
            type="button"
            onClick={() => {
              const canvas = canvasRef.current;
              if (!canvas) return;
              const exportCanvas = document.createElement('canvas');
              const hdrH = 34;
              exportCanvas.width = canvas.width;
              exportCanvas.height = canvas.height + hdrH;
              const ectx = exportCanvas.getContext('2d');
              if (!ectx) return;
              ectx.fillStyle = '#131820';
              ectx.fillRect(0, 0, exportCanvas.width, hdrH);
              ectx.fillStyle = '#e2e8f0';
              ectx.font = 'bold 13px "JetBrains Mono", ui-monospace, monospace';
              ectx.textBaseline = 'middle';
              const modeStr = overlays.step2CheckMode ? 'Step 2 Check Mode (Parent 1-2-3 + QML/BRK)' : 'Full Multi-Layer';
              ectx.fillText(`${coinLabel} · ${timeframe} · ${modeStr} · Closed bars: ${candles.filter((c) => c.isClosed).length}`, 12, hdrH / 2);
              ectx.drawImage(canvas, 0, hdrH);
              const link = document.createElement('a');
              link.download = `${coinLabel.replace(/[^a-z0-9_-]+/gi, '_')}_${timeframe}_step2.png`;
              link.href = exportCanvas.toDataURL('image/png');
              link.click();
            }}
            className="inline-flex items-center gap-1 rounded border border-teal/60 bg-teal/15 px-2 py-1 text-[11px] font-semibold text-teal-300 whitespace-nowrap shrink-0 hover:bg-teal/25"
            title="Export chart screenshot as PNG"
          >
            <Download className="h-3 w-3" />
            <span>Export chart PNG</span>
          </button>
        </div>
      </div>

      {/* Interactive Canvas Viewport */}
      <div
        ref={containerRef}
        className="relative h-[500px] w-full select-none sm:h-[560px]"
      >
        <canvas
          ref={canvasRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseLeave}
          onWheel={handleWheel}
          className="block h-full w-full cursor-crosshair"
        />

        {/* Box Hover Details Tooltip */}
        {hoveredBoxInfo && (
          <div
            style={{
              left: Math.min(size.width - 310, Math.max(12, hoveredBoxInfo.x + 14)),
              top: Math.max(12, Math.min(size.height - 110, hoveredBoxInfo.y - 20)),
            }}
            className="pointer-events-none absolute z-20 w-72 rounded border border-slate-600 bg-[#131820]/95 px-2.5 py-2 text-[11px] font-mono text-slate-100 shadow-lg"
          >
            {hoveredBoxInfo.lines.map((ln, idx) => (
              <div
                key={idx}
                className={idx === 0 ? 'font-semibold text-cyan-300' : 'text-slate-300'}
              >
                {ln}
              </div>
            ))}
            <div className="mt-1 text-[10px] text-amber-300">
              Click mark to open &quot;Why this mark?&quot;
            </div>
          </div>
        )}

        {loading && candles.length === 0 && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0f1318]/85 px-4 text-center">
            <RefreshCw className="mb-2 h-5 w-5 animate-spin text-teal-400" />
            <p className="text-sm font-medium text-slate-200">
              Loading {coinLabel} · {timeframe} candles from Hyperliquid public feed...
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Checking local IndexedDB cache and syncing ~480 bars.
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
            <p className="text-sm font-semibold text-rose-300">Unable to load candles</p>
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

      {/* Quiet Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-[#131820] px-3 py-1.5 text-[11px] font-mono text-slate-400 tabular-nums">
        <span>
          Click any 1-2-3, A-E, QML/BRK, BOS/MSS, or M1-M8 mark to inspect &quot;Why this mark?&quot; · Drag to pan · Wheel to zoom
        </span>
        <span>
          {visibleCandles.length} of {total} bars · {candles.filter((c) => c.isClosed).length} closed
        </span>
      </div>
    </div>
  );
}
