import { historicalStudySegment } from '../utils/manualStudyDisplay';
import { eligibleStudyPlanLines, parentRegimeStart, selectContextAreas, selectFreshStudyPlan } from '../utils/signalsAndOverlays';
import { returnName, returnPrice, returnExport } from '../utils/returnDisplay';
import { historyLines } from '../utils/studyHistory';
import {
  describeZoneReference, isReferenceCandle, lastReferenceCandle, selectContextScenario,
  resolveEffectiveOverlayStates, selectNativeAutoFib, resolveSelectedMarkAtCutoff, zoneHistory,
  classifyMarkForInspector, displayStructureText,
  visibleContextAreas, visibleImportedMarks, type OverlayViewport,
  chartAxisPrice, MARKET_REFERENCE_LABEL, MARKET_REFERENCE_DESCRIPTION,
} from '../utils/chartDisplayModes';
import { getCloseBoundaryTimeMs } from '../utils/timeframeAggregator';
import { planScenario } from '../utils/studyScenario';
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ChevronLeft, ChevronRight, Download, Maximize2, RefreshCw, ZoomIn, ZoomOut } from 'lucide-react';
import type {
  ChartLabelScale,
  AutoFib,
  CrossTfOverlayItem,
  LiveCandle,
  LiveChartSettings,
  LiveOverlayVisibility,
  LiveTimeframe,
  SeriesContinuityReport,
  StructureBoxZone,
  StudyTradeSignal,
  TimeBasis,
  TimeframeCapability,
  TimeframeStructureResult,
  WhyMarkTarget,
} from '../types/liveMarking';

import { ChartDrawings, drawManualSvgOnCanvas } from './ChartDrawings';
import { DEFAULT_APPEARANCE, type ChartAppearance } from './chartAppearance';
import { barAtOrBefore, clamp, computeAutoPriceRange, zoomPrice, zoomTime, type PriceRange } from './chartNavigation';
import { renderChartMarks, type ChartHit } from './chartMarkRenderer';

interface LiveCandlestickChartProps {
  appearance?: ChartAppearance;
  onEmptyDoubleClick?: () => void;
  crosshairTime?: number | null;
  onCrosshairTime?: (time: number | null) => void;
  syncedAnchorTime?: number | null;
  onAnchorTimeChange?: (time: number | null) => void;
  onOverlayViewportChange?: (viewport: OverlayViewport | null) => void;
  importedPlans?: StudyTradeSignal[];
  importedFibs?: AutoFib[];
  compact?: 'full' | 'slim' | 'chart';
  fitRequest?: number;
  toolsRequest?: number;
  coinLabel: string;
  modeLabel?: string;
  showReturnSummary?: boolean;
  mid?: number;
  quote?: number;
  nextOpenTime?: number;
  showProjection?: boolean;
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
  effectiveCutoff?: number;
  currentPlan?: StudyTradeSignal | null;
  manualReviewPlan?: StudyTradeSignal | null;
  activeContextAreas?: StructureBoxZone[];
  continuityReport?: SeriesContinuityReport | null;
  timeBasis?: TimeBasis;
  onSelectMark: (target: WhyMarkTarget | null) => void;
  onRequestOlderHistory: () => void;
  onRetryLoad: () => void;
}

const EMPTY_PLANS: StudyTradeSignal[] = [];
const EMPTY_FIBS: AutoFib[] = [];

const FONT_PX_BY_SCALE: Record<ChartLabelScale, number> = {
  XS: 10,
  S: 11,
  M: 12,
  L: 13,
};

function formatPriceSmart(price: number): string {
  if (!Number.isFinite(price)) return '—';
  const abs = Math.abs(price);
  if (abs >= 1000)
    return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (abs >= 10) return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
  if (abs >= 1) return price.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 4 });
  if (abs >= 0.01)
    return price.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 5 });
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

export function LiveCandlestickChart({
  appearance = DEFAULT_APPEARANCE,
  onEmptyDoubleClick,
  crosshairTime,
  onCrosshairTime,
  syncedAnchorTime,
  onAnchorTimeChange,
  importedPlans = EMPTY_PLANS,
  importedFibs = EMPTY_FIBS,
  compact = 'full',
  fitRequest = 0,
  toolsRequest = 0,
  coinLabel,
  modeLabel,
  showReturnSummary,
  mid,
  quote,
  nextOpenTime,
  showProjection = false,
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
  effectiveCutoff,
  currentPlan,
  manualReviewPlan,
  activeContextAreas,
  continuityReport,
  timeBasis,
  onSelectMark,
  onOverlayViewportChange,
  onRequestOlderHistory,
  onRetryLoad,
}: LiveCandlestickChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hitRegionsRef = useRef<ChartHit[]>([]);
  const [size, setSize] = useState<{ width: number; height: number }>({
    width: 960,
    height: 540,
  });

  const [visibleBars, setVisibleBars] = useState<number>(120);
  const [anchorTime, setAnchorTime] = useState<number | null>(null);
  const [manualRange, setManualRange] = useState<PriceRange | null>(null);
  const [scaleLocked, setScaleLocked] = useState(false);
  const [futureBars, setFutureBars] = useState(0);
  const [expandedMarks, setExpandedMarks] = useState<WhyMarkTarget[]>([]);
  // Re-resolve every member against the current cutoff on each replay step.
  const activeMarks = expandedMarks.map(mark => resolveSelectedMarkAtCutoff(mark, structure, signals))
    .filter((mark): mark is WhyMarkTarget => mark != null);
  const [expandedImports, setExpandedImports] = useState<CrossTfOverlayItem[]>([]);
  const [showAllImports, setShowAllImports] = useState(false);
  const availableImports = useMemo(() => visibleImportedMarks(crossTfOverlays, overlays, appearance),
    [crossTfOverlays, overlays, appearance]);
  const activeImports = availableImports.filter(item => expandedImports.some(open => open.id === item.id));
  const groupedImports = availableImports.length > 6 && compact !== 'chart';
  // Large collections are browsed by source. Keep the newest zone of each type per source on the chart.
  const chartImports = useMemo(() => {
    if (!groupedImports || showAllImports) return availableImports;
    const newest = new Map<string, CrossTfOverlayItem>();
    for (const item of availableImports) {
      if (item.category !== 'box' || item.status === 'historical') continue;
      const key = item.sourceTf + ':' + item.chartLayer;
      if ((newest.get(key)?.time ?? -Infinity) < item.time) newest.set(key, item);
    }
    return [...newest.values()];
  }, [availableImports, groupedImports, showAllImports]);
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);
  const [hoveredBoxInfo, setHoveredBoxInfo] = useState<{
    x: number;
    y: number;
    lines: string[];
  } | null>(null);

  const autoOlderRequestedForLenRef = useRef<number>(0);
  const gesture = useRef<{
    startX: number;
    startY: number;
    startEnd: number;
    range: PriceRange;
    axis: boolean;
    moved: boolean;
    pinch?: number;
  } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  useEffect(() => {
    setAnchorTime(null);
    setFutureBars(0);
    setManualRange(null);
    setScaleLocked(false);
    setExpandedImports([]);
    setExpandedMarks([]);
    setShowAllImports(false);
    setHoverPos(null);
    setHoveredBoxInfo(null);
    autoOlderRequestedForLenRef.current = 0;
  }, [coinLabel, timeframe]);
  useEffect(() => { setExpandedMarks([]); }, [modeLabel, overlays.step2CheckMode, overlays.showHistoricalBoxes]);
  const fitPrice = useCallback(() => {
    setManualRange(null);
    setScaleLocked(false);
  }, []);
  const previousFit = useRef(fitRequest);
  useEffect(() => {
    if (previousFit.current !== fitRequest) fitPrice();
    previousFit.current = fitRequest;
  }, [fitRequest, fitPrice]);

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
    const ro = new (el.ownerDocument.defaultView?.ResizeObserver ?? ResizeObserver)(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const effectiveAnchorTime = syncedAnchorTime !== undefined ? syncedAnchorTime : anchorTime;
  const total = candles.length;
  const clampedVisible = Math.max(18, Math.min(360, visibleBars));
  const endIdx = effectiveAnchorTime === null ? total
    : clamp(barAtOrBefore(candles, effectiveAnchorTime) + 1, Math.min(total, 5), total);
  const viewportEnd = endIdx + futureBars;
  const sliceBounds = useMemo(
    () => ({ startIdx: Math.max(0, viewportEnd - clampedVisible), endIdx }),
    [viewportEnd, endIdx, clampedVisible],
  );
  function pinEnd(end: number) {
    const rightEdge = clamp(end, Math.min(5, total), total + clampedVisible - 5);
    setFutureBars(Math.max(0, rightEdge - total));
    if (rightEdge === total) {
      setAnchorTime(null);
      onAnchorTimeChange?.(null);
    } else if (total) {
      const nextTime = candles[Math.min(total, rightEdge) - 1].openTime;
      setAnchorTime(nextTime);
      onAnchorTimeChange?.(nextTime);
    }
  }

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

  const autoRange = useMemo(
    () => computeAutoPriceRange(visibleCandles),
    [visibleCandles],
  );

  const priceRange = useMemo(
    () => (manualRange ? { ...manualRange, maxVol: autoRange.maxVol } : autoRange),
    [autoRange, manualRange],
  );
  const atLatest = endIdx === total;
  const axisReading = useMemo(() => chartAxisPrice(replayActive, atLatest, visibleCandles.at(-1), quote),
    [replayActive, atLatest, visibleCandles, quote]);
  const axisDigits = Math.max(...[priceRange.min, priceRange.max, axisReading?.price ?? 0].map(p => formatPriceSmart(p).length));
  const rightAxisWidth = Math.min(size.width * 0.33, Math.max(72,
    Math.ceil(axisDigits * FONT_PX_BY_SCALE[settings.labelScale] * 0.65 + 14)));
  const bottomAxisHeight = 28;
  const plotWidth = Math.max(10, size.width - rightAxisWidth);
  const plotHeight = Math.max(10, size.height - bottomAxisHeight);


  const lastClosedReadout = lastReferenceCandle(candles, effectiveCutoff ?? nextOpenTime);
  const resolvedCutoff = effectiveCutoff ?? nextOpenTime ??
    (lastClosedReadout && getCloseBoundaryTimeMs(lastClosedReadout.closeTime));
  const canonicalCurrentPlan = useMemo<StudyTradeSignal | null | undefined>(() => {
    if (currentPlan !== undefined) {
      return currentPlan ?? null;
    }
    return resolvedCutoff == null
      ? null
      : (selectFreshStudyPlan(signals, candles, resolvedCutoff, parentRegimeStart(structure, resolvedCutoff), structure?.parentDirection) ?? null);
  }, [candles, currentPlan, resolvedCutoff, signals, structure]);
  const firstViewOpen = visibleCandles[0]?.openTime;
  const lastViewClose = visibleCandles.at(-1)?.closeTime;
  useEffect(() => {
    onOverlayViewportChange?.(firstViewOpen == null || lastViewClose == null
      ? null
      : { firstOpen: firstViewOpen, lastClose: lastViewClose, atLatest });
  }, [atLatest, firstViewOpen, lastViewClose, timeframe, coinLabel, onOverlayViewportChange]);
  const scenario = showProjection && !overlays.step2CheckMode && atLatest && canonicalCurrentPlan
    ? planScenario(canonicalCurrentPlan, candles) : null;
  const projection = scenario?.bars.length && canonicalCurrentPlan ? canonicalCurrentPlan : undefined;
  const resolvedContextAreas = useMemo(
    () => visibleContextAreas(activeContextAreas ?? selectContextAreas(structure, candles, resolvedCutoff ?? 0), overlays, appearance),
    [activeContextAreas, candles, resolvedCutoff, structure, overlays, appearance],
  );
  const contextScenario = useMemo(
    () =>
      selectContextScenario({
        showProjection,
        atLatest,
        step2CheckMode: overlays.step2CheckMode,
        currentPlan: canonicalCurrentPlan,
        contextAreas: resolvedContextAreas,
        parentDirection: structure?.parentDirection,
        lastPrice: lastClosedReadout?.close,
      }),
    [
      lastClosedReadout?.close,
      canonicalCurrentPlan,
      atLatest,
      overlays.step2CheckMode,
      resolvedContextAreas,
      showProjection,
      structure?.parentDirection,
    ],
  );
  const cycleStart = parentRegimeStart(structure, resolvedCutoff ?? 0);
  const reference = describeZoneReference(contextScenario, lastClosedReadout, cycleStart);
  const fibState = useMemo(() => {
    if (!overlays.showFibs || overlays.step2CheckMode || resolvedCutoff == null || firstViewOpen == null || lastViewClose == null) return;
    return resolveEffectiveOverlayStates({
      overlays, appearance, timeframe, structure, cutoff: resolvedCutoff, lastCandleCloseTime: lastClosedReadout?.closeTime,
      viewport: { firstOpen: firstViewOpen, lastClose: lastViewClose, atLatest },
    }).autoFib;
  }, [overlays, appearance, timeframe, structure, resolvedCutoff, lastClosedReadout, firstViewOpen, lastViewClose, atLatest]);
  const hasScenario = Boolean(projection);
  // Leave the newest candles and illustrative bars clear of the right-hand price labels.
  const hasRail = !overlays.step2CheckMode && (overlays.showFibs || (overlays.showSignals && canonicalCurrentPlan) || resolvedContextAreas.length);
  const labelGutter = hasRail && plotWidth >= 740 ? Math.min(256, Math.floor(plotWidth * 0.26)) : 0;
  const candlePlotWidth = Math.max(10, plotWidth - labelGutter - 3);
  const slotWidth = Math.min(
    candlePlotWidth / Math.max(1, visibleCandles.length + Math.max(futureBars, hasScenario ? 10 : 0)),
    (candlePlotWidth - (hasScenario ? Math.min(78, candlePlotWidth * 0.31) : 0)) / Math.max(1, visibleCandles.length),
  );
  const hoveredCandle = useMemo(() => {
    if (!hoverPos || visibleCandles.length === 0) return null;
    if (hoverPos.x < 0 || hoverPos.x > plotWidth) return null;
    const slotW = slotWidth;
    const idx = Math.floor(hoverPos.x / slotW);
    if (idx < 0 || idx >= visibleCandles.length) return null;
    return { idx, candle: visibleCandles[idx] };
  }, [hoverPos, plotWidth, slotWidth, visibleCandles]);

  const drawChart = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = canvas.ownerDocument.defaultView?.devicePixelRatio || 1;
    const targetW = Math.floor(size.width * dpr);
    const targetH = Math.floor(size.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Background
    ctx.fillStyle = appearance.background;
    ctx.fillRect(0, 0, size.width, size.height);

    const fontPx = FONT_PX_BY_SCALE[settings.labelScale];
    const span = Math.max(1e-9, priceRange.max - priceRange.min);
    const priceToY = (p: number) => plotHeight - ((p - priceRange.min) / span) * plotHeight;
    const yToPrice = (y: number) => priceRange.min + ((plotHeight - y) / plotHeight) * span;

    const lightCanvas = appearance.background.toLowerCase() === '#faf7f2';
    const axisTextInk = lightCanvas ? '#555c63' : '#8b95a5';
    const axisBorderInk = lightCanvas ? '#d5cbb9' : '#252f3d';

    // A linked panel may have no candles at the pinned cutoff. Never draw a dummy price scale.
    if (!visibleCandles.length) {
      hitRegionsRef.current = [];
      const width = Math.max(1, size.width - 30);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = lightCanvas ? '#174b52' : '#9ad9d7';
      ctx.font = '600 14px system-ui, sans-serif';
      ctx.fillText(timeframe + (replayActive ? ' replay pending' : ' chart pending'), size.width / 2, size.height / 2 - 13, width);
      ctx.fillStyle = axisTextInk;
      ctx.font = '12px system-ui, sans-serif';
      ctx.fillText(replayActive ? 'No bars available at this replay time.' : 'Waiting for candle data.', size.width / 2, size.height / 2 + 12, width);
      return;
    }

    // Grid & right scale
    ctx.font = `500 ${fontPx}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.lineWidth = 1;
    const axisClose = axisReading?.price;
    const axisTagY = axisClose == null ? -100 : priceToY(axisClose);
    const gridRows = 6;
    for (let i = 0; i <= gridRows; i += 1) {
      const ratio = i / gridRows;
      const y = Math.round(ratio * plotHeight) + 0.5;
      ctx.strokeStyle = appearance.grid;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(plotWidth, y);
      ctx.stroke();

      const priceVal = priceRange.max - ratio * span;
      if (i > 0 && i < gridRows && Math.abs(y - axisTagY) > 18 && (!hoverPos || Math.abs(y - hoverPos.y) > 18)) {
        ctx.fillStyle = axisTextInk;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(formatPriceSmart(priceVal), plotWidth + 6, y, Math.max(1, rightAxisWidth - 10));
      }
    }

    ctx.strokeStyle = axisBorderInk;
    ctx.beginPath();
    ctx.moveTo(plotWidth + 0.5, 0);
    ctx.lineTo(plotWidth + 0.5, plotHeight);
    ctx.moveTo(0, plotHeight + 0.5);
    ctx.lineTo(size.width, plotHeight + 0.5);
    ctx.stroke();

    const count = visibleCandles.length;
    const slotW = slotWidth;
    const bodyW = Math.max(2, Math.min(18, Math.floor(slotW * 0.68)));
    const firstVisTime = visibleCandles[0].openTime;
    const lastVisTime = visibleCandles[visibleCandles.length - 1].closeTime;

    const timeToXCenter = (timeMs: number) => {
      if (timeMs < firstVisTime) return 0;
      if (timeMs > lastVisTime) return timeMs === nextOpenTime && endIdx === total ? Math.min(plotWidth - 3, (count + 0.5) * slotW) : plotWidth;
      return (barAtOrBefore(visibleCandles, timeMs) + 0.5) * slotW;
    };

    // Vertical time ticks
    const tickWidth = ctx.measureText(formatAxisTime(firstVisTime, timeframe, settings.showUtcTimestamps)).width;
    const tickStride = Math.max(1, Math.ceil(count / 7), Math.ceil((tickWidth + 15) / slotW));
    let previousTickRight = -Infinity;
    for (let i = 0; i < count; i += tickStride) {
      const cx = Math.round(i * slotW + slotW / 2) + 0.5;
      ctx.strokeStyle = appearance.grid;
      ctx.beginPath();
      ctx.moveTo(cx, 0);
      ctx.lineTo(cx, plotHeight);
      ctx.stroke();

      const label = formatAxisTime(visibleCandles[i].openTime, timeframe, settings.showUtcTimestamps);
      ctx.fillStyle = axisTextInk;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const half = ctx.measureText(label).width / 2;
      const center = Math.max(half + 3, Math.min(cx, plotWidth - half - 3));
      if (center - half > previousTickRight + 10) {
        ctx.fillText(label, center, plotHeight + bottomAxisHeight / 2, Math.max(1, plotWidth - 4));
        previousTickRight = center + half;
      }
    }

    // Clip to plot area for overlays & candles
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, plotWidth, plotHeight);
    ctx.clip();
    if (axisClose != null && Number.isFinite(axisClose)) {
      const up = visibleCandles.at(-1)!.close >= visibleCandles.at(-1)!.open;
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = up ? appearance.candleUp : appearance.candleDown;
      ctx.globalAlpha = 0.65;
      ctx.beginPath();
      ctx.moveTo(0, axisTagY);
      ctx.lineTo(plotWidth, axisTagY);
      ctx.stroke();
      ctx.restore();
    }

    const drawCandles = () => {
      // 5. Volume Histogram
      if (settings.showVolume) {
        const maxVolHeight = plotHeight * 0.14;
        for (let i = 0; i < count; i += 1) {
          const c = visibleCandles[i];
          const vh = (c.volume / priceRange.maxVol) * maxVolHeight;
          const xLeft = i * slotW + (slotW - bodyW) / 2;
          const isBull = c.close >= c.open;
          ctx.save();
          ctx.fillStyle = isBull ? appearance.candleUp : appearance.candleDown;
          ctx.globalAlpha = c.isClosed ? 0.17 : 0.09;
          ctx.fillRect(xLeft, plotHeight - vh, bodyW, vh);
          ctx.restore();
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
        const strokeColor = isBull ? appearance.candleUp : appearance.candleDown;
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
          ctx.save();
          ctx.globalAlpha *= 0.28;
          ctx.fillStyle = strokeColor;
          ctx.fillRect(xLeft, bodyTop, bodyW, bodyH);
          ctx.restore();
          ctx.setLineDash([3, 2]);
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = 1.25;
          ctx.strokeRect(xLeft + 0.5, bodyTop + 0.5, Math.max(1, bodyW - 1), Math.max(1, bodyH - 1));
        } else if (settings.visualStyle === 'hollow' && isBull) {
          ctx.fillStyle = appearance.background;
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
    };
    const hits = renderChartMarks({
      ctx,
      width: plotWidth,
      labelGutter,
      height: plotHeight,
      slot: slotW,
      candleWidth: bodyW,
      candles: visibleCandles,
      seriesCandles: candles,
      effectiveCutoff: resolvedCutoff,
      currentPlan: canonicalCurrentPlan,
      manualReviewPlan,
      activeContextAreas: resolvedContextAreas,
      projection,
      contextScenario,
      reduceHistoryLabels: modeLabel === 'Setup analysis',
      nextOpenTime: endIdx === total ? nextOpenTime : undefined,
      appearance,
      overlays,
      timeframe,
      structure,
      imports: chartImports,
      signals,
      importedPlans,
      importedFibs,
      selectedId: selectedMarkId,
      priceToY,
      timeToX: timeToXCenter,
      formatPrice: formatPriceSmart,
      drawCandles,
      fontOffset: fontPx - 11,
    });

    ctx.restore(); // end plot clip

    // Current latest close price dashed line & right-scale pill
    const latest = visibleCandles[visibleCandles.length - 1];
    if (latest && axisReading) {
      const yLast = priceToY(axisReading.price);
      const isBull = latest.close >= latest.open;
      const lineColor = isBull ? appearance.candleUp : appearance.candleDown;


      const tagH = 32;
      const tagY = Math.max(tagH / 2, Math.min(plotHeight - tagH / 2, yLast));
      ctx.fillStyle = lineColor;
      ctx.fillRect(plotWidth + 1, tagY - tagH / 2, rightAxisWidth - 2, tagH);
      ctx.fillStyle = '#ffffff';
      ctx.font = `600 ${fontPx}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(formatPriceSmart(axisReading.price), plotWidth + 6, tagY + 6, Math.max(1, rightAxisWidth - 10));
      ctx.font = '600 10px ui-monospace, monospace';
      ctx.fillText(axisReading.label, plotWidth + 6, tagY - 7, Math.max(1, rightAxisWidth - 10));
    }

    if (!hoverPos && crosshairTime != null && crosshairTime >= firstVisTime && crosshairTime <= lastVisTime) {
      const x = timeToXCenter(crosshairTime);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = '#8c9aaa';
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, plotHeight);
      ctx.stroke();
      ctx.restore();
    }
    // Crosshair
    if (
      hoverPos &&
      hoverPos.x >= 0 &&
      hoverPos.x <= plotWidth &&
      hoverPos.y >= 0 &&
      hoverPos.y <= plotHeight
    ) {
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
      const hTagH = 32;
      const hTagY = Math.max(hTagH / 2, Math.min(plotHeight - hTagH / 2, hoverPos.y));
      ctx.fillStyle = '#334155';
      ctx.fillRect(plotWidth + 1, hTagY - hTagH / 2, rightAxisWidth - 2, hTagH);
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = '600 10px ui-monospace, monospace';
      ctx.fillText('Cursor', plotWidth + 6, hTagY - 7, Math.max(1, rightAxisWidth - 10));
      ctx.font = `600 ${fontPx}px ui-monospace, monospace`;
      ctx.fillText(formatPriceSmart(hoverPrice), plotWidth + 6, hTagY + 6, Math.max(1, rightAxisWidth - 10));

      if (hoveredCandle) {
        const tLabel = formatFullTimestamp(hoveredCandle.candle.openTime, settings.showUtcTimestamps);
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
    appearance,
    importedPlans,
    importedFibs,
    crosshairTime,
    slotWidth,
    bottomAxisHeight,
    chartImports,
    hoverPos,
    hoveredCandle,
    overlays,
    plotHeight,
    plotWidth,
    labelGutter,
    priceRange,
    rightAxisWidth,
    selectedMarkId,
    settings,
    signals,
    size.height,
    size.width,
    structure,
    timeframe,
    axisReading,
    nextOpenTime,
    resolvedCutoff,
    canonicalCurrentPlan,
    manualReviewPlan,
    resolvedContextAreas,
    projection,
    contextScenario,
    modeLabel,
    endIdx,
    total,
    replayActive,
    visibleCandles,
  ]);

  // Commit the crosshair, candle readout and export canvas in the same frame.
  useLayoutEffect(drawChart, [drawChart]);

  function findHit(x: number, y: number) {
    let best: ChartHit | undefined;
    for (const hit of hitRegionsRef.current) {
      if (
        x >= hit.x1 - 2 &&
        x <= hit.x2 + 2 &&
        y >= hit.y1 - 2 &&
        y <= hit.y2 + 2 &&
        (!best || hit.priority >= best.priority)
      )
        best = hit;
    }
    return best;
  }
  function position(e: ReactPointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }
  function toggleLock() {
    if (!scaleLocked) setManualRange({ min: priceRange.min, max: priceRange.max });
    setScaleLocked((prev) => !prev);
  }
  function zoomAt(x: number, factor: number) {
    if (!total) return;
    const next = zoomTime(total, sliceBounds.startIdx, endIdx, clampedVisible, x / candlePlotWidth, factor);
    setVisibleBars(next.bars);
    pinEnd(futureBars ? total + Math.round(futureBars * next.bars / clampedVisible) : next.end);
  }
  const wheelAction = useRef<(e: WheelEvent) => void>(() => {});
  useEffect(() => {
    wheelAction.current = (e) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect(),
        x = e.clientX - rect.left,
        y = e.clientY - rect.top;
      if (y < 0 || y > plotHeight || x < 0) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? plotHeight : 1;
      const factor = Math.exp(clamp(e.deltaY * unit * 0.002, -0.7, 0.7));
      if (x >= plotWidth) {
        if (!scaleLocked) setManualRange(zoomPrice(priceRange, y / plotHeight, factor));
      } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY))
        pinEnd(
          clamp(
            viewportEnd + Math.round((e.deltaX * unit) / Math.max(1, slotWidth)),
            Math.min(total, 5),
            total + clampedVisible - 5,
          ),
        );
      else zoomAt(x, factor);
    };
  });
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const wheel = (e: WheelEvent) => wheelAction.current(e);
    canvas.addEventListener('wheel', wheel, { passive: false });
    return () => canvas.removeEventListener('wheel', wheel);
  }, []);
  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const pos = position(e);
    pointers.current.set(e.pointerId, pos);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (pointers.current.size === 1) {
      gesture.current = {
        startX: pos.x,
        startY: pos.y,
        startEnd: viewportEnd,
        range: priceRange,
        axis: pos.x >= plotWidth,
        moved: false,
      };
    } else if (pointers.current.size === 2 && gesture.current) {
      const [a, b] = [...pointers.current.values()];
      gesture.current.pinch = Math.hypot(a.x - b.x, a.y - b.y);
      gesture.current.moved = true;
    }
  };
  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const { x, y } = position(e),
      g = gesture.current;
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x, y });
    if (g && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()],
        dist = Math.max(2, Math.hypot(a.x - b.x, a.y - b.y));
      if (g.pinch) {
        const factor = g.pinch / dist;
        if (g.axis) {
          if (!scaleLocked) setManualRange(zoomPrice(priceRange, (a.y + b.y) / 2 / plotHeight, factor));
        } else {
          if (Math.abs(1 - factor) < 0.009) return;
          zoomAt((a.x + b.x) / 2, factor);
        }
      }
      g.pinch = dist;
      return;
    }
    if (g && pointers.current.has(e.pointerId)) {
      if (Math.hypot(x - g.startX, y - g.startY) > 3) g.moved = true;
      if (g.moved) {
        if (g.axis && !scaleLocked) {
          const factor = Math.exp(clamp((y - g.startY) / 160, -6, 6));
          setManualRange(zoomPrice(g.range, g.startY / plotHeight, factor));
        } else if (!g.axis && Math.abs(y - g.startY) > Math.abs(x - g.startX)) {
          setScaleLocked(false);
          const shift = (y - g.startY) * (g.range.max - g.range.min) / plotHeight;
          setManualRange({min:g.range.min + shift, max:g.range.max + shift});
        } else if (!g.axis)
          pinEnd(
            clamp(
              g.startEnd - Math.round((x - g.startX) / slotWidth),
              Math.min(5, total),
              total + clampedVisible - 5,
            ),
          );
        setHoveredBoxInfo(null);
        return;
      }
    }
    setHoverPos({ x, y });
    const candle = visibleCandles[Math.floor(x / slotWidth)];
    onCrosshairTime?.(x < plotWidth && candle ? candle.openTime : null);
    const isDenseIntraday = timeframe === '1m' || timeframe === '5m' || timeframe === '15m';
    const rawHit = findHit(x, y);
    const hit = rawHit && (!isDenseIntraday || rawHit.priority >= 3) ? rawHit : undefined;
    if (hit?.target?.kind === 'box') {
      const box = hit.target.item;
      const price = box.top === box.bottom ? 'level ' + formatPriceSmart(box.top)
        : formatPriceSmart(box.bottom) + ' – ' + formatPriceSmart(box.top);
      const lines = [
        `[${box.sourceTf}] ${box.scope} ${box.direction} ${box.kind} · ${box.status} · ${price}`,
        zoneHistory(box, cycleStart),
      ];
      setHoveredBoxInfo({ x, y, lines });
    } else if (hit?.target?.kind === 'returnArea') {
      const area = hit.target.item;
      setHoveredBoxInfo({x, y, lines: [
        '[' + area.sourceTf + '] ' + returnName(area) + ' return · ' + area.status,
        returnPrice(area) + ' · known ' + formatFullTimestamp(area.revealTime,true),
        'Source ' + formatFullTimestamp(area.sourceCandleTime,true),
      ]});
    } else if (hit?.target?.kind === 'doubleReturn') {
      const dz = hit.target.item;
      const lines = isDenseIntraday
        ? [
            `[${dz.sourceTf}] ${dz.direction === 'bullish' ? 'Double Top' : 'Double Bottom'} · ${dz.status}`,
            `${formatPriceSmart(dz.bottom)} – ${formatPriceSmart(dz.top)}`,
          ]
        : [
            `[${dz.sourceTf}] Course ${dz.direction === 'bullish' ? 'Double Top' : 'Double Bottom'} · ${dz.status}`,
            formatFullTimestamp(dz.sourceCandleTime, settings.showUtcTimestamps),
            `${formatPriceSmart(dz.bottom)} – ${formatPriceSmart(dz.top)}${dz.bigCandleApplied && dz.ordinaryBounds ? ` (ordinary ${formatPriceSmart(dz.ordinaryBounds.bottom)}–${formatPriceSmart(dz.ordinaryBounds.top)})` : ''}`,
            `${dz.rule.ruleId} · ${dz.bigCandleApplied ? 'close → wick (2× narrowed)' : 'open → wick'}`,
          ];
      setHoveredBoxInfo({ x, y, lines });
    } else if (hit?.target?.kind === 'fvg') {
      const fvg = hit.target.item;
      const lines = isDenseIntraday
        ? [
            `[${fvg.sourceTf}] ${fvg.direction === 'bullish' ? 'Bullish' : 'Bearish'} FVG · ${fvg.status}`,
            `${formatPriceSmart(fvg.bottom)} – ${formatPriceSmart(fvg.top)}`,
          ]
        : [
            `[${fvg.sourceTf}] ${fvg.direction === 'bullish' ? 'Bullish' : 'Bearish'} FVG · ${fvg.status}`,
            formatFullTimestamp(fvg.middleCandleTime, settings.showUtcTimestamps),
            `${formatPriceSmart(fvg.bottom)} – ${formatPriceSmart(fvg.top)}`,
            `${fvg.rule.ruleId} · confirmed ${formatFullTimestamp(fvg.revealTime, settings.showUtcTimestamps)}`,
            ...(fvg.touchedAt ? [`First touch: ${formatFullTimestamp(fvg.touchedAt, settings.showUtcTimestamps)}`] : []),
            ...(fvg.invalidatedAt ? [`Mitigated: ${formatFullTimestamp(fvg.invalidatedAt, settings.showUtcTimestamps)}`] : []),
          ];
      setHoveredBoxInfo({ x, y, lines });
    } else if (hit?.target?.kind === 'mother') {
      const mc = hit.target.item;
      const isRedMother = mc.direction === 'bullish';
      const status = mc.status === 'active'
        ? (mc.formingNote?.startsWith('Conditional') ? 'conditional on forming bar' : 'decision pending')
        : mc.status === 'unresolved' && mc.unresolvedSubcase ? `unresolved (${mc.unresolvedSubcase})` : mc.status;
      const lines = [
        `${mc.sourceTf} · ${isRedMother ? 'Red' : 'Green'} mother · ${status}`,
        mc.resolvedAt == null
          ? `Open→Far ${formatPriceSmart(mc.openPrice)} → ${formatPriceSmart(mc.qualifyBoundaryPrice)} · Tip ${formatPriceSmart(isRedMother ? mc.highPrice : mc.lowPrice)}`
          : `Decision close ${formatFullTimestamp(mc.resolvedAt, true)} · ${formatPriceSmart(mc.decisionClosePrice ?? NaN)}`,
      ];
      setHoveredBoxInfo({ x, y, lines });
    } else if (hit?.target?.kind === 'point') {
      const pt = hit.target.item;
      const lines = [
        `[${pt.sourceTf}] ${pt.scope} ${pt.direction} ${displayStructureText(pt.label, structure?.history?.limited)} · ${formatPriceSmart(pt.price)} · ${pt.status}`,
        pt.pivotConfirmTime != null && pt.confirmTime != null
          ? `Pivot ${formatFullTimestamp(pt.pivotConfirmTime, true)} → P1 at BOS ${formatFullTimestamp(pt.confirmTime, true)}`
          : `Extreme ${formatFullTimestamp(pt.extremeTime, settings.showUtcTimestamps)}${pt.rawPrice != null ? ' · raw wick ' + formatPriceSmart(pt.rawPrice) : ''}`,
      ];
      setHoveredBoxInfo({ x, y, lines });
    } else if (hit?.target?.kind === 'event') {
      const ev = hit.target.item;
      const lines = isDenseIntraday
        ? [
            `[${ev.sourceTf}] ${displayStructureText(ev.label, structure?.history?.limited)} (${ev.kind})`,
            `${formatPriceSmart(ev.price)} · ${formatFullTimestamp(ev.confirmationTime ?? ev.time, settings.showUtcTimestamps)}`,
          ]
        : [
            `[${ev.sourceTf}] ${ev.scope} ${ev.direction} ${ev.kind} · ${displayStructureText(ev.label, structure?.history?.limited)}`,
            `Level: ${formatPriceSmart(ev.price)}${ev.markedReferencePrice != null ? ` (filtered mark ${formatPriceSmart(ev.markedReferencePrice)})` : ''}`,
            `Confirmed: ${formatFullTimestamp(ev.confirmationTime ?? ev.time, settings.showUtcTimestamps)}`,
            ev.rule.ruleId,
          ];
      setHoveredBoxInfo({ x, y, lines });
    } else if (hit?.target?.kind === 'signal') {
      const sig = hit.target.item;
      const state = sig.stopEvidence?.reviewReason ? 'Stop unverified'
        : sig.lifecycleState === 'active' ? 'Watch' : sig.lifecycleState ?? 'Study';
      const lines = [
        `[${sig.timeframe}] ${sig.model} ${sig.direction.toUpperCase()} · ${state}`,
        `Entry ${Number.isFinite(sig.entryPrice) ? formatPriceSmart(sig.entryPrice) : 'Pending'} · SL ${formatPriceSmart(sig.stopLoss)} · ${Number.isFinite(sig.tp1) ? 'TP1 ' + formatPriceSmart(sig.tp1) : sig.tp1Label || 'TP1 pending'}`,
      ];
      setHoveredBoxInfo({ x, y, lines });
    } else setHoveredBoxInfo(null);
  };
  const finishPointer = (e: ReactPointerEvent<HTMLCanvasElement>, cancelled: boolean) => {
    if (!pointers.current.has(e.pointerId)) return;
    const g = gesture.current,
      { x, y } = position(e);
    pointers.current.delete(e.pointerId);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    gesture.current = null;
    if (!cancelled && g && !g.moved && !g.axis) {
      const hit = findHit(x, y);
      setExpandedImports(hit?.imports ?? []);
      setExpandedMarks(hit?.members ?? []);
      if (hit?.members?.length) setHoveredBoxInfo(null);
      else onSelectMark(hit?.target ?? null);
    }
    if (e.pointerType === 'touch') {
      setHoverPos(null);
      onCrosshairTime?.(null);
    }
  };
  const handleMouseLeave = () => {
    setHoverPos(null);
    setHoveredBoxInfo(null);
    onCrosshairTime?.(null);
  };
  const fitTime = () => {
    setVisibleBars(120);
    setAnchorTime(null);
    onAnchorTimeChange?.(null);
    setFutureBars(0);
    fitPrice();
  };
  function fitStudyLevels() {
    const cutoff = resolvedCutoff ?? (endIdx === total && nextOpenTime != null ? nextOpenTime : visibleCandles.at(-1)?.closeTime);
    if (cutoff == null) return;
    const plan = signals.find(candidate => candidate.id === selectedMarkId &&
      candidate.time >= (visibleCandles[0]?.openTime ?? Infinity) && candidate.time <= cutoff)
      ?? (canonicalCurrentPlan === undefined
        ? selectFreshStudyPlan(signals, candles, cutoff, parentRegimeStart(structure, cutoff), structure?.parentDirection)
        : (canonicalCurrentPlan ?? undefined));
    const fitPlans = [plan, manualReviewPlan].filter((candidate): candidate is StudyTradeSignal => candidate != null);
    const fib = fibState?.status === 'enabled' && lastViewClose != null
      ? selectNativeAutoFib(structure?.autoFibs ?? [], timeframe, appearance, overlays.showHistoricalBoxes,
        lastViewClose, Math.min(lastViewClose + 1, cutoff))
      : undefined;
    const prices = [
      ...(overlays.showSignals ? fitPlans.flatMap(item => eligibleStudyPlanLines(item).filter(level => appearance.layers[level.key].visible &&
        appearance.layers[level.key].sources.includes(timeframe)).map(level => level.price)) : []),
      ...(contextScenario ? [contextScenario.bottom, contextScenario.top] : []),
      ...(overlays.showFibs && fib ? [...fib.levels, ...fib.anchors].map(level => level.price) : []),
    ];
    if (!prices.length) { fitPrice(); return; }
    const min = Math.min(autoRange.min, ...prices);
    const max = Math.max(autoRange.max, ...prices);
    const margin = (max - min) * 0.035;
    const rawFloor = min - margin;
    const safeFloor = min > 0 ? Math.max(min * 0.05, rawFloor) : rawFloor;
    setScaleLocked(false);
    setManualRange({ min: safeFloor, max: max + margin });
  }
  const reviewSpan = manualReviewPlan && historicalStudySegment(manualReviewPlan,resolvedCutoff ?? 0);
  const readoutCandle = hoveredCandle?.candle ?? visibleCandles[visibleCandles.length - 1] ?? null;

  const pctChange =
    readoutCandle && readoutCandle.open !== 0
      ? ((readoutCandle.close - readoutCandle.open) / readoutCandle.open) * 100
      : 0;

  const isLightCanvas = appearance.background.toLowerCase() === '#faf7f2';
  const chromeBtnClass = isLightCanvas
    ? 'border-[#d6cdbc] bg-white text-slate-800 hover:bg-[#efeae0]'
    : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-700';

  return (
    <div
      className={`study-chart overflow-hidden rounded-lg border border-ivory-line ${
        isLightCanvas ? 'bg-[#faf7f2] text-slate-800' : 'bg-[#0f1318] text-slate-200'
      }`}
    >
      {/* Top chart readout & zoom toolbar */}
      <div
        hidden={compact === 'chart'}
        style={compact === 'chart' ? { display: 'none' } : undefined}
        className={`study-chart-header flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-xs ${
          isLightCanvas
            ? 'border-[#e5ded0] bg-[#f3efe6] text-slate-700'
            : 'border-slate-800 bg-[#131820]'
        }`}
      >
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono tabular-nums">
          <span className={`font-semibold ${isLightCanvas ? 'text-slate-900' : 'text-white'}`}>{coinLabel}</span>
          <span className="text-slate-500">·</span>
          <span className={isLightCanvas ? 'font-semibold text-teal' : 'text-teal-300'}>{timeframe}</span>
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
          {timeBasis && (
            <>
              <span className="text-slate-500">·</span>
              <span className={timeBasis === 'calendar-resampled' ? 'text-amber-300' : 'text-slate-400'}>
                {timeBasis}
              </span>
            </>
          )}
          {continuityReport && (continuityReport.gapCount > 0 || continuityReport.incompleteBarCount > 0) && (
            <>
              <span className="text-slate-500">·</span>
              <span className="text-amber-300" title={continuityReport.discontinuities[0]?.reason}>
                {continuityReport.gapCount} gap(s) · {continuityReport.incompleteBarCount} partial
              </span>
            </>
          )}
          {!replayActive && Number.isFinite(mid) && (
            <span className={isLightCanvas ? 'text-sky-800' : 'text-sky-300'} data-testid="ms-chart-mid-price"
              title={MARKET_REFERENCE_DESCRIPTION}>
              {MARKET_REFERENCE_LABEL} {formatPriceSmart(mid!)}
            </span>
          )}
          {lastClosedReadout && (
            <span className={isLightCanvas ? 'text-amber-800' : 'text-amber-300'} data-testid="ms-chart-closed-price">
              {replayActive ? 'Replay close' : 'Last closed'} {formatPriceSmart(lastClosedReadout.close)}
            </span>
          )}
          {!replayActive && Number.isFinite(quote) && (
            <span className={isLightCanvas ? 'text-teal-800' : 'text-teal-300'} data-testid="ms-chart-feed-price"
              title="Latest feed candle price, separate from the venue reference. A panned chart shows its visible candle on the axis.">
              Feed candle {formatPriceSmart(quote!)}
            </span>
          )}
          {compact === 'full' && readoutCandle && (
            <>
              <span className="text-slate-300">{hoveredCandle ? 'Hovered OHLC' : atLatest ? 'Latest candle OHLC' : 'View candle OHLC'} · open time</span>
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
                  className={readoutCandle.close >= readoutCandle.open ? 'text-emerald-400' : 'text-rose-400'}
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
                  readoutCandle.isClosed ? 'font-semibold text-emerald-300' : 'font-semibold text-amber-300'
                }
              >
                {readoutCandle.isClosed ? 'CLOSED' : 'FORMING (NO CONFIRM)'}
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            className={`rounded border px-2 py-1 ${chromeBtnClass}`}
            title="Double-click the price axis to lock or unlock"
            aria-pressed={scaleLocked}
            onClick={toggleLock}
          >
            Scale · {scaleLocked ? 'Locked' : manualRange ? 'Manual' : 'Auto'}
          </button>

          <button type="button" className={`rounded border px-2 py-1 ${chromeBtnClass}`} onClick={fitPrice}>
            Fit Price
          </button>
          {manualRange && visibleCandles.some(c => c.high > priceRange.max || c.low < priceRange.min) && (
            <span className="text-amber-300">Candles outside scale · Fit Price to restore</span>
          )}
          {groupedImports && <>
            <button type="button" className={`rounded border px-2 py-1 ${chromeBtnClass}`}
              aria-expanded={activeImports.length > 0}
              onClick={() => { setExpandedMarks([]); setExpandedImports(activeImports.length ? [] : availableImports); }}>
              Imports by timeframe ({availableImports.length})
            </button>
            <button type="button" className={`rounded border px-2 py-1 ${chromeBtnClass}`}
              aria-pressed={showAllImports} onClick={() => setShowAllImports(v => !v)}>
              {showAllImports ? 'Group imports' : 'Plot all imports'}
            </button>
          </>}
          {!overlays.step2CheckMode && (overlays.showSignals || overlays.showFibs) && (
            <button type="button" className={`rounded border px-2 py-1 ${chromeBtnClass}`} onClick={fitStudyLevels}>
              Fit study levels
            </button>
          )}
          <button
            type="button"
            onClick={onRequestOlderHistory}
            disabled={!hasMoreHistory || loadingOlder || capability.mode === 'unavailable' || replayActive}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 disabled:opacity-40 ${chromeBtnClass}`}
            title="Fetch older historical candles"
          >
            <ChevronLeft className="h-3 w-3" />
            <span>{loadingOlder ? 'Loading...' : hasMoreHistory ? 'Older' : 'Earliest'}</span>
          </button>
          <button
            type="button"
            onClick={() => setVisibleBars((v) => Math.max(18, Math.round(v * 0.78)))}
            className={`rounded border p-1 ${chromeBtnClass}`}
            title="Zoom in"
            aria-label="Zoom in"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setVisibleBars((v) => Math.min(360, Math.round(v * 1.25)))}
            className={`rounded border p-1 ${chromeBtnClass}`}
            title="Zoom out"
            aria-label="Zoom out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={fitTime}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 ${chromeBtnClass}`}
            title="Reset zoom and jump to latest candle"
          >
            <Maximize2 className="h-3 w-3" />
            <span>Fit</span>
          </button>
          {reviewSpan && (
            <button type="button" className={`rounded border px-2 py-1 text-[11px] ${chromeBtnClass}`}
              data-testid="ms-jump-review"
              title="Pan to the original setup and outcome without changing the replay cutoff"
              onClick={() => {
                const end = barAtOrBefore(candles, Math.max(reviewSpan.start,reviewSpan.end - 1));
                if (end < 0) return;
                const start = barAtOrBefore(candles, reviewSpan.start);
                setVisibleBars(Math.max(28,Math.min(360,end - start + 16)));
                setScaleLocked(false);
                setManualRange(null);
                pinEnd(Math.min(total,end + 7));
              }}>Jump to historical setup</button>
          )}
          {effectiveAnchorTime !== null && (
            <button
              type="button"
              onClick={() => {
                setAnchorTime(null);
                onAnchorTimeChange?.(null);
                setFutureBars(0);
              }}
              className="inline-flex items-center gap-1 rounded bg-teal px-2 py-1 text-[11px] font-semibold text-accent-fg whitespace-nowrap shrink-0 hover:bg-teal/90"
            >
              <span>{replayActive ? 'Follow Replay' : 'Go Live'}</span>
              <ChevronRight className="h-3 w-3" />
            </button>
          )}
          <button
            type="button"
            disabled={!visibleCandles.length}
            onClick={async () => {
              const canvas = canvasRef.current;
              if (!canvas) return;
              const exportCanvas = canvas.ownerDocument.createElement('canvas');
              const mode = overlays.step2CheckMode ? 'Step 2 check' : modeLabel ?? 'Study';
              const closedCount = candles.filter(c => isReferenceCandle(c, resolvedCutoff)).length;
              const utc = (ms?: number) => ms == null ? '—' : new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
              const header = [
                [coinLabel, timeframe, replayActive ? 'Replay' : 'Chart', mode].join(' · '),
                `${closedCount} closed · ${utc(lastClosedReadout && getCloseBoundaryTimeMs(lastClosedReadout.closeTime))}`,
                ...(replayActive ? ['Pinned ' + utc(effectiveCutoff)] : atLatest ? [
                  [mid == null ? '' : MARKET_REFERENCE_LABEL + ' ' + formatPriceSmart(mid), quote == null ? '' : 'Feed candle ' + formatPriceSmart(quote),
                    lastClosedReadout == null ? '' : 'Last closed ' + formatPriceSmart(lastClosedReadout.close)].filter(Boolean).join(' · '),
                ] : axisReading ? [axisReading.label + ' ' + formatPriceSmart(axisReading.price)] : []),
                ...(projection ? ['Illustrative scenario · no order'] : []),
                ...historyLines(structure),
                ...(showReturnSummary && resolvedCutoff != null ? returnExport(structure,resolvedCutoff,lastClosedReadout?.close,overlays.showHistoricalBoxes) : []),
                ...(reference ? [reference.summary, reference.details] : []),
                ...(fibState ? [fibState.detail] : []),
                ...(scenario?.reason ? ['Scenario paused · ' + scenario.reason] : []),
                ...(structure?.pendingMss && !overlays.step2CheckMode && overlays.showMss && appearance.layers.mss.visible && appearance.layers.mss.sources.includes(timeframe) ? [`${structure.pendingMss.direction} MSS pending 1/2 · P2 ${formatPriceSmart(structure.pendingMss.price)}`] : []),
              ];
              exportCanvas.width = canvas.width;
              const ectx = exportCanvas.getContext('2d');
              if (!ectx) return;
              // Wrap at the displayed width so phone exports stay readable at any pixel density.
              const ratio = canvas.width / size.width;
              const font = `bold ${13 * ratio}px "JetBrains Mono", ui-monospace, monospace`;
              ectx.font = font;
              const maxWidth = Math.max(1, canvas.width - 18 * ratio);
              const rows = header.flatMap(text => {
                const lines: string[] = [];
                let row = '';
                for (const part of text.split(' · ')) {
                  const next = row ? row + ' · ' + part : part;
                  if (ectx.measureText(next).width <= maxWidth) {
                    row = next;
                    continue;
                  }
                  if (row) lines.push(row);
                  row = '';
                  for (const word of part.split(' ')) {
                    const phrase = row ? row + ' ' + word : word;
                    if (row && ectx.measureText(phrase).width > maxWidth) {
                      lines.push(row);
                      row = word;
                    } else row = phrase;
                  }
                }
                return [...lines, row];
              });
              const hdrH = Math.ceil((14 + rows.length * 18) * ratio);
              exportCanvas.height = canvas.height + hdrH;
              ectx.fillStyle = '#131820';
              ectx.fillRect(0, 0, exportCanvas.width, hdrH);
              ectx.fillStyle = '#e2e8f0';
              ectx.font = font;
              ectx.textBaseline = 'middle';
              rows.forEach((text, i) => ectx.fillText(text, 9 * ratio, (16 + i * 18) * ratio, maxWidth));
              ectx.drawImage(canvas, 0, hdrH);
              const svg = containerRef.current?.querySelector<SVGSVGElement>('svg[data-study-drawings]');
              if (svg) {
                await drawManualSvgOnCanvas(svg, ectx, 0, hdrH, plotWidth * ratio, plotHeight * ratio);
              }
              const link = canvas.ownerDocument.createElement('a');
              link.download = `${coinLabel.replace(/[^a-z0-9_-]+/gi, '_')}_${timeframe}_chart.png`;
              link.href = exportCanvas.toDataURL('image/png');
              link.click();
            }}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 ${
              isLightCanvas
                ? 'border-teal bg-teal text-accent-fg hover:opacity-90'
                : 'border-teal/60 bg-teal/15 text-teal-300 hover:bg-teal/25'
            }`}
            title="Export chart screenshot as PNG"
          >
            <Download className="h-3 w-3" />
            <span>Export chart PNG</span>
          </button>
        </div>
      </div>

      {!overlays.step2CheckMode && appearance.swingMode !== 'off' &&
        ((appearance.layers.swingParent.visible && appearance.layers.swingParent.sources.includes(timeframe)) ||
         (appearance.layers.swingLocal.visible && appearance.layers.swingLocal.sources.includes(timeframe))) && (
        <div data-testid="ms-structure-legend" className="shrink-0 border-b border-slate-500/25 px-3 py-1 text-[11px] leading-4">
          S = parent swing · L = local swing · BUY/SELL on these marks shows swing lows/highs, not entries.
        </div>
      )}
      {fibState && (
        <div data-testid="ms-fib-source" className={`shrink-0 border-b px-3 py-1 text-xs leading-5 tabular-nums ${
          isLightCanvas ? 'border-slate-300 bg-sky-50 text-sky-950' : 'border-slate-700 bg-[#132233] text-sky-100'
        }`}>{fibState.detail}</div>
      )}
      {reference && (
        <div
          data-testid="ms-zone-reference"
          className={`flex shrink-0 flex-wrap items-center gap-x-3 gap-y-0.5 border-b px-3 py-1.5 text-xs leading-5 tabular-nums ${
            isLightCanvas ? 'border-teal-700/40 bg-teal-50 text-teal-950' : 'border-teal-300/30 bg-[#102c32] text-teal-100'
          }`}
          title="Closest eligible visible QML or breaker to the last confirmed close. Separate from listed MSS return areas."
        >
          <strong>{reference.summary}</strong>
          <span>{reference.details}</span>
        </div>
      )}

      {/* Interactive Canvas Viewport */}
      <div
        ref={containerRef}
        className="study-chart-viewport relative h-[500px] w-full select-none sm:h-[560px]"
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => finishPointer(e, false)}
          onPointerCancel={(e) => finishPointer(e, true)}
          onPointerLeave={handleMouseLeave}
          onDoubleClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect(),
              x = e.clientX - rect.left,
              y = e.clientY - rect.top;
            if (y > plotHeight || containerRef.current?.querySelector('[data-drawing-active="true"]')) return;
            if (x >= plotWidth) {
              e.stopPropagation();
              toggleLock();
            } else if (!findHit(x, y)) onEmptyDoubleClick?.();
          }}
          style={{ touchAction: 'none' }}
          aria-label={`${coinLabel} ${timeframe} candlestick chart`}
          className="block h-full w-full cursor-crosshair"
        />
        <ChartDrawings
          key={coinLabel + '-' + timeframe}
          symbol={coinLabel}
          timeframe={timeframe}
          candles={visibleCandles}
          plotWidth={plotWidth}
          plotHeight={plotHeight}
          slotWidth={slotWidth}
          minPrice={priceRange.min}
          maxPrice={priceRange.max}
          toolsRequest={toolsRequest}
          replayTime={replayActive ? effectiveCutoff ?? -Infinity : undefined}
        />
        {activeMarks.length > 0 && (
          <section aria-label="Grouped chart marks" className="absolute left-2 top-10 z-30 max-h-[60%] w-80 max-w-[94%] overflow-auto rounded border border-slate-600 bg-slate-950 p-2 text-xs text-slate-100">
            <button type="button" className="float-right px-2" onClick={() => setExpandedMarks([])} aria-label="Close grouped marks">×</button>
            <strong>Inspect {activeMarks.length} chart marks</strong>
            {activeMarks.map(mark => {
              const details = classifyMarkForInspector(mark, []);
              const name = mark.kind === 'point' || mark.kind === 'event'
                ? mark.item.scope + ' ' + mark.item.label
                : mark.kind === 'box' ? mark.item.scope + ' ' + mark.item.kind + ' · ' + mark.item.status
                : details.meaning;
              return <button key={mark.item.id} type="button" data-source-record={mark.item.id}
                className="mt-1 block w-full border-t border-slate-700 py-1 text-left hover:bg-slate-800"
                onClick={() => { onSelectMark(mark); setExpandedMarks([]); }}>
                <strong className="text-cyan-300">{displayStructureText(name, structure?.history?.limited)}</strong><br />
                {details.exactBounds}<br />
                {details.formationUtc && <>Source {details.formationUtc}<br /></>}
                {details.confirmationUtc == null ? 'Developing' : 'Confirmed ' + details.confirmationUtc}
              </button>;
            })}
          </section>
        )}
        {activeImports.length > 0 && (
          <div className="absolute left-2 top-10 z-30 max-h-[60%] w-80 max-w-[94%] overflow-auto rounded border border-slate-600 bg-slate-950 p-2 text-xs text-slate-100">
            <button
              className="float-right px-2"
              onClick={() => setExpandedImports([])}
              aria-label="Close imported marks"
            >
              ×
            </button>
            <strong>Imported marks</strong>
            {[...new Set(activeImports.map(i => i.sourceTf))].map(tf => {
              const records = activeImports.filter(i => i.sourceTf === tf).sort((a,b) => b.time - a.time);
              return <details key={tf} open className="mt-2 border-t border-slate-700 pt-1">
                <summary className="cursor-pointer font-semibold text-cyan-300">{tf} · {records.length} marks</summary>
                {records.map(item => <p key={item.id} className="mt-2" data-source-record={item.id}>
                  {item.label} · {item.status}<br />
                  {formatFullTimestamp(item.time, true)} · {item.price != null ? formatPriceSmart(item.price)
                    : item.bottom != null && item.top != null ? formatPriceSmart(item.bottom) +
                      (item.bottom === item.top ? ' level' : '–' + formatPriceSmart(item.top)) : '—'}
                </p>)}
              </details>;
            })}
          </div>
        )}

        {/* Box Hover Details Tooltip */}
        {hoveredBoxInfo && (() => {
          const isDenseIntraday = timeframe === '1m' || timeframe === '5m' || timeframe === '15m';
          const rect = containerRef.current?.getBoundingClientRect();
          const viewH = containerRef.current?.ownerDocument.defaultView?.innerHeight ?? size.height;
          const visibleTopMin = rect ? Math.max(8, 8 - rect.top) : 8;
          const visibleBottomMax = rect
            ? Math.min(size.height - 10, viewH - rect.top - 10)
            : size.height - 10;
          // Full evidence remains on click in the inspector; hover should not cover the active marks.
          const estHeight = 66;
          const cardMaxW = Math.min(size.width - 24, isDenseIntraday ? 288 : 320);
          const preferAbove =
            hoveredBoxInfo.y > size.height * 0.45 ||
            hoveredBoxInfo.y + estHeight > visibleBottomMax;
          const rawTop = preferAbove ? hoveredBoxInfo.y - estHeight : hoveredBoxInfo.y - 16;
          const clampedTop = Math.max(
            visibleTopMin,
            Math.min(rawTop, Math.max(visibleTopMin, visibleBottomMax - estHeight)),
          );
          return (
            <div
              data-testid="chart-hover-tooltip"
              style={{
                width: Math.max(1, cardMaxW),
                left: hoveredBoxInfo.x > size.width * 0.54 ? 12 : Math.max(12, size.width - cardMaxW - 12),
                top: clampedTop,
              }}
              className={`pointer-events-none absolute z-20 max-w-[calc(100vw-24px)] rounded border border-slate-600 bg-[#131820]/95 px-2.5 py-1.5 text-[10.5px] leading-snug font-mono text-slate-100 shadow-lg`}
            >
              {hoveredBoxInfo.lines.slice(0, 2).map((ln, idx) => (
                <div key={idx} className={idx === 0 ? 'font-semibold text-cyan-300' : 'text-slate-300'}>
                  {ln}
                </div>
              ))}
            </div>
          );
        })()}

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
              Hyperliquid does not expose {timeframe} natively for this instrument and no smaller native
              interval is available to aggregate it cleanly.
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
              className="mt-3 inline-flex items-center gap-1.5 rounded bg-teal px-3 py-1.5 text-xs font-semibold text-accent-fg hover:bg-teal/90"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry feed</span>
            </button>
          </div>
        )}
      </div>

      {/* Quiet Footer */}
      <div
        style={compact === 'full' ? undefined : { display: 'none' }}
        className={`flex flex-wrap items-center justify-between gap-2 border-t px-3 py-1.5 text-[11px] font-mono tabular-nums ${
          isLightCanvas
            ? 'border-[#e5ded0] bg-[#f3efe6] text-slate-600'
            : 'border-slate-800 bg-[#131820] text-slate-400'
        }`}
      >
        <span>
          Click any 1-2-3, A-E, QML/BRK, BOS/MSS, or M1-M8 mark to inspect &quot;Why this mark?&quot; · Drag
          to pan · Wheel to zoom
        </span>
        <span>
          {visibleCandles.length} of {total} bars · {candles.filter((c) => c.isClosed).length} closed
        </span>
      </div>
    </div>
  );
}
