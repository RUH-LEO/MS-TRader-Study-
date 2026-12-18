import { returnView, returnName } from '../utils/returnDisplay';
import type {
  AutoFib,
  CrossTfOverlayItem,
  LiveCandle,
  LiveOverlayVisibility,
  LiveTimeframe,
  StructurePointMark,
  StructureBoxZone,
  StudyTradeSignal,
  TimeframeStructureResult,
  WhyMarkTarget,
} from '../types/liveMarking';
import { LIVE_TIMEFRAMES } from '../types/liveMarking';
import { eligibleStudyPlanLines, isSignalCurrentLifecycleState, parentRegimeStart, pointKnownAt, selectContextAreas, selectFreshStudyPlan, requiresStopReview } from '../utils/signalsAndOverlays';
import { planScenario, type HypotheticalScenarioBar } from '../utils/studyScenario';
export { buildHypotheticalScenarioBars, type HypotheticalScenarioBar } from '../utils/studyScenario';
import { enabledFibKinds, fibConfluence, fibLevels } from '../utils/autoFibs';
import {
  autoFibIntersectsViewport, selectNativeAutoFib, sweepKey, describeZoneReference, displayStructureText,
  lastReferenceCandle, fibOverlap, overlapSource, zoneHistory,
} from '../utils/chartDisplayModes';
import type { ChartAppearance, ChartLayer, LinePattern } from './chartAppearance';
import { barAtOrBefore, clamp } from './chartNavigation';
import { historicalStudySegment } from '../utils/manualStudyDisplay';
import { placePriceRail } from './priceRail';
import { fibBandCaption } from '../utils/chartDisplayModes';

interface Rect {
  x1: number;
  x2: number;
  y1: number;
  y2: number;
}
export interface ChartHit extends Rect {
  id: string;
  priority: number;
  members?: WhyMarkTarget[];
  target?: WhyMarkTarget;
  imports?: CrossTfOverlayItem[];
}
interface Scene {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  slot: number;
  labelGutter?: number;
  candleWidth: number;
  candles: readonly LiveCandle[];
  nextOpenTime?: number;
  seriesCandles?: readonly LiveCandle[];
  effectiveCutoff?: number;
  currentPlan?: StudyTradeSignal | null;
  manualReviewPlan?: StudyTradeSignal | null;
  activeContextAreas?: StructureBoxZone[];
  projection?: StudyTradeSignal;
  contextScenario?: StructureBoxZone;
  reduceHistoryLabels?: boolean;
  appearance: ChartAppearance;
  overlays: LiveOverlayVisibility;
  timeframe: LiveTimeframe;
  structure: TimeframeStructureResult | null;
  imports: CrossTfOverlayItem[];
  signals: StudyTradeSignal[];
  importedPlans: StudyTradeSignal[];
  selectedId: string | null;
  importedFibs?: AutoFib[];
  priceToY: (price: number) => number;
  timeToX: (time: number) => number;
  formatPrice: (price: number) => string;
  drawCandles: () => void;
  fontOffset: number;
}
const patterns: Record<LinePattern, number[]> = { solid: [], dashed: [5, 3], dotted: [2, 3] };
const tfColors = [
  '#495e96',
  '#856cad',
  '#368a87',
  '#9b6e50',
  '#915f7b',
  '#58729a',
  '#428197',
  '#786ca0',
  '#6f885f',
  '#8b704b',
  '#797990',
];

export function displayPointLabels(labels: string[]) {
  const values = [
    ...new Set(
      labels.map((s) =>
        s
          .replace(/C(?:→|->|-)1/g, 'C.1')
          .replace(/D(?:→|->|\+|-)2/g, 'D.2')
          .replace(/3[·-](\d+)/g, '3.$1'),
      ),
    ),
  ];
  return values
    .filter(
      (s) =>
        !(s === 'C' && values.includes('C.1')) &&
        !(s === 'D' && values.includes('D.2')) &&
        !(s === '3' && values.some((value) => /^3\.\d+$/.test(value))),
    )
    .join(' / ');
}
function isHighPoint(p: StructurePointMark) {
  // Local waves follow the engine direction (the orientation of the active count).
  const isLowForBull =
    p.scope === 'parent' || ['1', '2'].includes(p.pointKey)
      ? p.pointKey === '2'
      : p.pointKey === 'B' || p.pointKey === 'D';
  return p.direction === 'bullish' ? !isLowForBull : isLowForBull;
}
interface Label {
  id: string;
  layer: ChartLayer;
  text: string;
  x: number;
  y: number;
  high?: boolean;
  tf?: LiveTimeframe;
  up?: boolean;
  status?: string;
  target?: WhyMarkTarget;
  edge?: boolean;
  color?: string;
  imports?: CrossTfOverlayItem[];
  painted?: boolean;
  parts?: Label[];
  members?: WhyMarkTarget[];
  latest?: boolean;
}


export function renderChartMarks(s: Scene): ChartHit[] {
  const { ctx, priceToY, timeToX, width, height, appearance, overlays } = s;
  if (!s.candles.length) {
    s.drawCandles();
    return [];
  }
  const first = s.candles[0].openTime,
    last = s.candles[s.candles.length - 1].closeTime;
  const check = overlays.step2CheckMode;
  // Keep the ten hypothetical candles clear of level captions and their leaders.
  const scenarioStart = timeToX(s.candles.at(-1)!.openTime) + s.slot / 2;
  const gutter = s.labelGutter ?? 0;
  const labelRight = !gutter && !check && s.projection
    ? Math.max(40, Math.min(width, scenarioStart - 4)) : width;
  const sourceDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const isDenseIntraday = ['1m', '5m', '15m', '30m'].includes(s.timeframe);
  const reduceDenseBadges = !check && !overlays.showHistoricalBoxes && isDenseIntraday;
  const hits: ChartHit[] = [];
  const pushZoneHits = (
    id: string,
    x1: number,
    x2: number,
    y1: number,
    y2: number,
    interiorPriority: number,
    target: WhyMarkTarget,
  ) => {
    const top = Math.min(y1, y2);
    const bottom = Math.max(y1, y2);
    hits.push({ id, x1, x2, y1: top, y2: bottom, priority: interiorPriority, target });
    hits.push({ id: `${id}-top-edge`, x1, x2, y1: top - 3, y2: top + 3, priority: 4, target });
    hits.push({ id: `${id}-bot-edge`, x1, x2, y1: bottom - 3, y2: bottom + 3, priority: 4, target });
    hits.push({ id: `${id}-left-edge`, x1: x1 - 3, x2: x1 + 3, y1: top, y2: bottom, priority: 4, target });
  };
  // Pre-reserve top-left Draw overlay control area so chart badges never paint beneath it.
  const narrow = width < 550;
  const occupied: Rect[] = [{ x1: 0, y1: 0, x2: 80, y2: 42 }];
  const plane = (key: ChartLayer, tf: LiveTimeframe = s.timeframe) =>
    appearance.layers[key].visible && appearance.layers[key].sources.includes(tf);
  const enabledLayer = (key: ChartLayer) => {
    switch (key) {
      case 'qml':
        return overlays.showQmlBoxes;
      case 'breaker':
        return overlays.showBreakerBoxes;
      case 'historical':
        return overlays.showHistoricalBoxes;
      case 'parent':
        return overlays.showParent123;
      case 'local':
        return overlays.showLocalAE;
      case 'bos':
        return overlays.showBos;
      case 'mss':
        return overlays.showMss;
      case 'sweep':
        return overlays.showSweepsAndFailedMss;
      default:
        return true;
    }
  };
  const limited = s.structure?.history?.limited;
  const nativeFibs = limited ? [] : s.structure?.autoFibs ?? [];
  const frameCutoff = Math.min(last + 1, s.effectiveCutoff ?? Infinity);
  // The desk can keep the latest snapshot loaded while the user pans backwards.
  // Only a waiting plan may refer to a scheduled open with no bar yet.
  const knownPlan = (plan: StudyTradeSignal) =>
    (plan.triggerConfirmedAt ?? plan.time) <= frameCutoff &&
    (plan.time <= last || plan.time === s.nextOpenTime ||
      (plan.lifecycleState === 'waiting-next-open' && plan.time === frameCutoff));
  const currentFib = !check && overlays.showFibs && plane('fib')
    ? selectNativeAutoFib(nativeFibs, s.timeframe, appearance, overlays.showHistoricalBoxes, last, frameCutoff)
    : undefined;
  const currentFibs = currentFib && autoFibIntersectsViewport(currentFib, first, appearance.fibExtend) ? [currentFib] : [];
  if (
    !check &&
    overlays.showFibs &&
    (!appearance.layers.fib.visible ||
      !appearance.layers.fib.sources.includes(s.timeframe) ||
      currentFibs.length === 0)
  ) {
    occupied.push({ x1: 0, y1: Math.max(0, height - 24), x2: Math.min(width, 360), y2: height });
  }
  const drawQueue: { front: boolean; run: () => void }[] = [];
  const labels: Label[] = [];
  const queue = (key: ChartLayer, draw: () => void) =>
    drawQueue.push({ front: appearance.layers[key].front, run: draw });
  const visibleTime = (time: number) => time >= first && time <= last;
  const line = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: string,
    w: number,
    dash: LinePattern,
  ) => {
    if (w <= 0) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.setLineDash(patterns[dash]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
  };
  const borderBox = (
    layer: ChartLayer,
    l: number,
    r: number,
    top: number,
    bottom: number,
    direction?: 'bullish' | 'bearish',
  ) => {
    const st = appearance.layers[layer],
      y1 = priceToY(top),
      y2 = priceToY(bottom);
    if (r < l || y2 < 0 || y1 > height) return;
    const boxW = Math.max(1, r - l);
    const boxH = Math.max(1, y2 - y1);
    const strokeCol =
      layer === 'breaker' && direction
        ? direction === 'bullish'
          ? st.upColor
          : st.downColor
        : st.color;
    const topCol =
      layer === 'breaker' && direction ? strokeCol : st.topColor;
    const botCol =
      layer === 'breaker' && direction ? strokeCol : st.bottomColor;

    if (layer === 'fvg') {
      const ch = Math.min(6, boxW * 0.25, boxH * 0.25);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(l + ch, y1);
      ctx.lineTo(r - ch, y1);
      ctx.lineTo(r, y1 + ch);
      ctx.lineTo(r, y2 - ch);
      ctx.lineTo(r - ch, y2);
      ctx.lineTo(l + ch, y2);
      ctx.lineTo(l, y2 - ch);
      ctx.lineTo(l, y1 + ch);
      ctx.closePath();
      ctx.fillStyle = st.fill;
      ctx.globalAlpha = st.fillOpacity;
      ctx.fill();
      // Subtle diagonal hatching so FVGs stay visually distinct from QML/Breaker zones
      ctx.clip();
      ctx.strokeStyle = strokeCol;
      ctx.globalAlpha = Math.min(0.32, st.fillOpacity * 2.2);
      ctx.lineWidth = 0.85;
      const step = 10;
      ctx.beginPath();
      for (let d = -boxH; d < boxW + boxH; d += step) {
        ctx.moveTo(l + d, y2);
        ctx.lineTo(l + d + boxH, y1);
      }
      ctx.stroke();
      ctx.restore();
      line(l + ch, y1, r - ch, y1, topCol, st.width, st.topDash);
      line(l + ch, y2, r - ch, y2, botCol, st.width, st.bottomDash);
      return;
    }

    ctx.save();
    ctx.fillStyle = layer === 'breaker' && direction ? strokeCol : st.fill;
    ctx.globalAlpha = !check && layer === 'breaker' && boxH > height * 0.12
      ? Math.min(st.fillOpacity, 0.065) : st.fillOpacity;
    ctx.fillRect(l, y1, boxW, boxH);
    ctx.restore();
    line(l, y1, r, y1, topCol, st.width, st.topDash);
    line(l, y2, r, y2, botCol, st.width, st.bottomDash);
    line(l, y1, l, y2, strokeCol, st.width, st.dash);
    line(r, y1, r, y2, strokeCol, st.width, st.dash);
  };
  const addLabel = (label: Label) => {
    if (label.y < 0 || label.y > height || label.x < 0 || label.x > width) return;
    if (limited && ['parent', 'bos', 'mss', 'qml', 'breaker', 'historical'].includes(label.layer))
      label.text = displayStructureText(label.text, true);
    if (appearance.layers[label.layer].textSize > 0) labels.push(label);
  };
  const intersects = (a: Rect, b: Rect) =>
    a.x1 < b.x2 + 2 && a.x2 + 2 > b.x1 && a.y1 < b.y2 + 2 && a.y2 + 2 > b.y1;
  const candleClearance = s.candles.map((c, i) => ({
    x1: (i + 0.5) * s.slot - s.candleWidth / 2 - 2,
    x2: (i + 0.5) * s.slot + s.candleWidth / 2 + 2,
    y1: priceToY(c.high) - 3,
    y2: priceToY(c.low) + 3,
  }));
  // All leaders go underneath the finished badges, including those placed on the price rail.
  const paintBadges: (() => void)[] = [];
  // A leader should reach its own badge without crossing a nearer one. Test
  // both elbows and, if necessary, detour just outside the blocking badge.
  function pointLeader(l: Label, box: Rect, color: string, weight: number) {
    type XY = [number, number];
    const start: XY = [l.x, l.y];
    const end: XY = [clamp(l.x, box.x1, box.x2), clamp(l.y, box.y1, box.y2)];
    const obstacles = occupied.filter(r => r !== box);
    const blocked = ([x, y]: XY, [u, v]: XY) => obstacles.find(r =>
      intersects(r, { x1: Math.min(x, u), x2: Math.max(x, u), y1: Math.min(y, v), y2: Math.max(y, v) }));
    const obstacle = blocked(start, end);
    if (obstacle) {
      const paths: XY[][] = [
        [start, [l.x, end[1]], end], [start, [end[0], l.y], end],
        ...[obstacle.x1 - 4, obstacle.x2 + 4].map((x): XY[] => [start, [x, l.y], [x, end[1]], end]),
        ...[obstacle.y1 - 4, obstacle.y2 + 4].map((y): XY[] => [start, [l.x, y], [end[0], y], end]),
      ];
      const route = paths.find(path => path.every(([x, y], i) => x >= 0 && x <= width && y >= 0 && y <= height &&
        (i === 0 || !blocked(path[i - 1], path[i]))));
      if (route) {
        for (let i = 1; i < route.length; i++) line(...route[i - 1], ...route[i], color, weight, 'solid');
        return;
      }
    }
    // When surrounded, draw beneath the opaque badge masks.
    line(...start, ...end, color, weight, 'solid');
  }
  const isMobileWatch = (l: Label) =>
    narrow && l.layer === 'signals' && l.target?.kind === 'signal' && l.id === s.currentPlan?.id;
  function paintLabel(l: Label, showCaption: boolean, railTop?: number): boolean {
    const st = appearance.layers[l.layer],
      textSize = clamp(st.textSize + s.fontOffset, 8, 24);
    ctx.save();
    ctx.font = `600 ${textSize}px ui-monospace, monospace`;
    const mobileEdge = Math.min(188, width * 0.58);
    const maxLabelWidth = narrow && railTop != null ? mobileEdge + 24
      : gutter && l.edge ? gutter : labelRight;
    const w = Math.min(Math.max(1, maxLabelWidth - (railTop === undefined ? 4 : 26)), Math.max(18, ctx.measureText(l.text).width + 8)),
      h = textSize + 6;
    const reserve = l.id === 'scenario-caption' && !gutter ? 4 : Math.max(gutter, Math.min(100, labelRight * 0.16)),
      anchor = l.edge ? labelRight - 2 - w : clamp(l.x - w / 2, 2, Math.max(2, labelRight - reserve - w));
    // On a phone the newest candles need the right side. Keep the compact scale on the left.
    let rect: Rect | undefined = railTop === undefined ? undefined : narrow
      ? { x1: 3, x2: 3 + w, y1: railTop, y2: railTop + h }
      : { x1: labelRight - 24 - w, x2: labelRight - 24, y1: railTop, y2: railTop + h };
    const mobileWatch = isMobileWatch(l);
    if (mobileWatch && 45 + h < height) rect = { x1: 3, x2: 3 + w, y1: 45, y2: 45 + h };
    const shifts = l.edge
      ? narrow ? [0, -w * 0.3, -w * 0.6, -w] : [0]
      : l.id === 'scenario-caption'
        ? [0, -w * 0.35, -w * 0.7]
        : reduceDenseBadges
          ? [0, -w * 0.65, w * 0.65, -w * 1.2, w * 1.2]
          : [0, -w * 0.75, w * 0.75, -w * 1.35, w * 1.35, w * 2.1, -w * 2.1];
    const maxLanes = l.latest || l.members || (l.target?.kind === 'point' && l.target.item.pointKey === 'E') ? Math.ceil(height * 2 / (h + 3)) : l.edge ? (reduceDenseBadges && !narrow ? 16 : 40) : (reduceDenseBadges ? 8 : 18);
    for (let lane = 0; showCaption && lane < maxLanes && !rect; lane++) {
      const distance = (Math.floor(lane / 2) + 1) * (h + 3),
        sign = (lane % 2 === 0 ? -1 : 1) * (l.high === false ? -1 : 1);
      const top = clamp(l.y + sign * distance - h / 2, 2, Math.max(2, height - h - 2));
      for (const dx of shifts) {
        const left = clamp(anchor + dx, 2, Math.max(2, (l.edge ? labelRight : labelRight - reserve) - w - 2));
        const candidate = { x1: left, x2: left + w, y1: top, y2: top + h };
        if (!occupied.some((r) => intersects(r, candidate)) &&
          ((l.edge && !narrow) || !candleClearance.some((r) => intersects(r, candidate)))) {
          rect = candidate;
          break;
        }
      }
    }
    // Even when every candle spans the plot, a visible shift must keep a caption.
    if (!rect && showCaption && (l.latest || l.id === 'older-marks')) {
      for (let top = 3; top + h < height; top += h + 3) {
        const left = Math.max(2, labelRight - w - 3);
        const box = { x1: left, x2: left + w, y1: top, y2: top + h };
        if (!occupied.some(r => intersects(r, box))) { rect = box; break; }
      }
    }
    const selected = s.selectedId != null && (s.selectedId === l.id || s.selectedId === l.target?.item.id);
    const ink = l.color ?? st.color;
    if (l.id !== 'older-marks') {
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.arc(l.x, l.y, selected ? 3 : 2, 0, Math.PI * 2);
      ctx.fill();
    }
    if (l.target)
      hits.push({
        id: l.id,
        x1: l.x - 4,
        x2: l.x + 4,
        y1: l.y - 4,
        y2: l.y + 4,
        priority: 3,
        target: l.target,
        members: l.members,
      });
    if (!rect) {
      ctx.restore();
      return false;
    }
    occupied.push(rect);
    if (railTop !== undefined && narrow) {
      const mid = rect.y1 + h / 2;
      line(rect.x2, mid, mobileEdge + 4, mid, ink, 1, 'solid');
      line(mobileEdge + 4, mid, mobileEdge + 13, l.y, ink, 1, 'solid');
      line(mobileEdge + 13, l.y, Math.max(mobileEdge + 13, Math.min(l.x, labelRight)), l.y, ink, 0.75, 'dotted');
    } else if (railTop !== undefined) {
      const mid = rect.y1 + h / 2;
      line(Math.min(l.x - 1, labelRight), l.y, labelRight - 7, l.y, ink, 1, 'solid');
      line(labelRight - 7, l.y, labelRight - 22, mid, ink, 1, 'solid');
      line(labelRight - 22, mid, rect.x2, mid, ink, 1, 'solid');
    } else if (!mobileWatch && l.id !== 'older-marks') {
      pointLeader(l, rect, ink, Math.min(1, st.width));
    }
    ctx.restore();
    const box = rect;
    paintBadges.push(() => {
      ctx.save();
      ctx.font = `600 ${textSize}px ui-monospace, monospace`;
      let fill = st.badgeColor;
      if (st.badgeMode === 'layer') fill = st.color;
      if (st.badgeMode === 'extreme') fill = l.high ? st.highColor : st.lowColor;
      if (st.badgeMode === 'direction') fill = l.up === false ? st.downColor : st.upColor;
      if (st.badgeMode === 'timeframe') fill = tfColors[LIVE_TIMEFRAMES.indexOf(l.tf ?? s.timeframe)];
      if (st.badgeMode === 'status')
        fill =
          l.status === 'historical'
            ? '#4c5563'
            : l.status === 'developing' || l.status === 'watch'
              ? '#715e3d'
              : '#315d54';
      ctx.fillStyle = fill;
      ctx.strokeStyle = selected ? 'white' : ink;
      ctx.lineWidth = selected ? 2 : 1;
      ctx.beginPath();
      ctx.roundRect(box.x1, box.y1, w, h, 3);
      if (st.badgeOpacity > 0 || l.latest || l.target?.kind === 'point') {
        ctx.fillStyle = appearance.background;
        ctx.fill();
        ctx.fillStyle = fill;
      }
      ctx.globalAlpha = st.badgeOpacity * (l.status === 'developing' || l.status === 'historical' ? 0.74 : 1);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();
      ctx.fillStyle = l.color ?? st.textColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (l.parts) {
        const measured = ctx.measureText(l.text).width;
        const ratio = Math.min(1, (w - 5) / measured);
        let left = box.x1 + (w - measured * ratio) / 2;
        ctx.textAlign = 'left';
        for (const [index, part] of l.parts.entries()) {
          const word = (index ? ' / ' : '') + part.text;
          const segment = ctx.measureText(word).width * ratio;
          ctx.fillStyle = part.color ?? appearance.layers[part.layer].textColor;
          ctx.fillText(word, left, box.y1 + h / 2, segment);
          left += segment;
        }
      } else ctx.fillText(l.text, box.x1 + w / 2, box.y1 + h / 2, w - 5);
      ctx.restore();
    });
    if (l.target || l.imports || l.members)
      hits.push({ ...rect, id: l.id, priority: 6, target: l.target, imports: l.imports, members: l.members });
    return true;
  }

  // Use the right edge of the decision bar. A close in a session gap would
  // otherwise snap back to the left edge of the last bar before the gap.
  const revealEdge = (time: number) => {
    const index = barAtOrBefore(s.candles, time - 1);
    return index < 0 ? 0 : timeToX(s.candles[index].openTime) + s.slot / 2;
  };
  // Native and imported areas share the same reveal boundary. Before that close
  // the source candle only supplies a dotted guide, never a filled zone.
  const queueArea = (key: ChartLayer, x1: number, x2: number, top: number, bottom: number,
    direction: StructureBoxZone['direction'], revealTime: number) => {
    const from = clamp(revealEdge(revealTime), x1, x2);
    queue(key, () => {
      const st = appearance.layers[key];
      if (from > x1) {
        line(x1, priceToY(top), from, priceToY(top), st.color, 1, 'dotted');
        if (top !== bottom) line(x1, priceToY(bottom), from, priceToY(bottom), st.color, 1, 'dotted');
      }
      if (from < x2) {
        if (top === bottom) line(from, priceToY(top), x2, priceToY(top), st.color, st.width, st.dash);
        else borderBox(key, from, x2, top, bottom, direction);
      }
    });
    return from;
  };
  const sortedBoxes = (s.structure?.boxes ?? []).filter(b => b.revealTime <= frameCutoff).sort(
    (a, b) => Number(a.status !== 'historical') - Number(b.status !== 'historical'),
  );
  const latestRegimeStart = parentRegimeStart(s.structure, frameCutoff) ?? -Infinity;
  const contextAreaIds = new Set((s.activeContextAreas ?? []).map((a) => a.id));
  const activeBoxPool = sortedBoxes.filter(
    (b) =>
      b.status !== 'historical' &&
      plane(b.kind === 'QML' ? 'qml' : 'breaker') &&
      (b.kind === 'QML' ? overlays.showQmlBoxes : overlays.showBreakerBoxes) &&
      b.sourceCandleTime <= last &&
      (b.endTime === null || b.endTime >= first),
  );
  const focusedBoxIds = new Set<string>([
    ...activeBoxPool
      .filter(
        (b) =>
          b.id === s.selectedId ||
          contextAreaIds.has(b.id) ||
          b.revealTime >= latestRegimeStart,
      )
      .map((b) => b.id),
    ...activeBoxPool.filter((b) => b.scope === 'parent' && b.kind === 'QML').slice(-2).map((b) => b.id),
    ...activeBoxPool.filter((b) => b.scope === 'parent' && b.kind === 'BRK').slice(-2).map((b) => b.id),
    ...activeBoxPool.filter((b) => b.scope === 'local').slice(-2).map((b) => b.id),
  ]);
  const visibleHistoricalBoxes = sortedBoxes.filter(
    (b) =>
      b.status === 'historical' &&
      overlays.showHistoricalBoxes &&
      !check &&
      plane('historical') &&
      plane(b.kind === 'QML' ? 'qml' : 'breaker') &&
      (b.kind === 'QML' ? overlays.showQmlBoxes : overlays.showBreakerBoxes) &&
      b.sourceCandleTime <= last &&
      (b.endTime === null || b.endTime >= first),
  );
  const recentHistoricalBoxIds = new Set(visibleHistoricalBoxes.slice(-2).map((b) => b.id));
  for (const b of sortedBoxes) {
    const base = b.kind === 'QML' ? 'qml' : 'breaker',
      key = b.status === 'historical' ? 'historical' : base;
    if (
      !plane(key) ||
      !plane(base) ||
      (b.kind === 'QML' ? !overlays.showQmlBoxes : !overlays.showBreakerBoxes)
    )
      continue;
    if (
      (b.scope === 'local' && (!overlays.showLocalAE || !plane('local'))) ||
      (check && b.scope !== 'parent') ||
      (!check && b.status === 'historical' && !overlays.showHistoricalBoxes)
    )
      continue;
    if (!check && !overlays.showHistoricalBoxes && !focusedBoxIds.has(b.id)) continue;
    if (b.sourceCandleTime > last || (b.endTime !== null && b.endTime < first)) continue;
    const x1 = b.sourceCandleTime < first ? 0 : timeToX(b.sourceCandleTime);
    // Keep zone extended until its own approved retirement rule sets endTime/historical.
    // A far-edge wick touch alone marks the zone 'tested' without retiring or hiding it.
    const end =
      b.endTime == null || b.endTime > last ? width : Math.min(width, timeToX(b.endTime) + s.slot * 0.35);
    const x2 =
      appearance.zoneBars && b.sourceCandleTime >= first && !contextAreaIds.has(b.id)
        ? Math.min(end, x1 + s.slot * appearance.zoneBars)
        : end;
    const y1 = priceToY(b.top),
      y2 = priceToY(b.bottom);
    const from = queueArea(key, x1, x2, b.top, b.bottom, b.direction, b.revealTime);
    const target: WhyMarkTarget = { kind: 'box', item: b };
    if (from < x2) pushZoneHits(b.id, from, x2, y1, y2, 1, target);
    if (from > x1) {
      pushZoneHits(b.id + '-source', x1, from, y1, y1, 1, target);
      if (y1 !== y2) pushZoneHits(b.id + '-base', x1, from, y2, y2, 1, target);
    }
    const star = fibConfluence(
      currentFibs.filter((f) => f.sourceTf === b.sourceTf),
      b,
    ).length
      ? ' ★'
      : '';
    if (b.status !== 'historical' || b.id === s.selectedId || recentHistoricalBoxIds.has(b.id)) {
      addLabel({
        id: b.id,
        layer: key,
        text: `${b.revealTime < latestRegimeStart && b.status !== 'historical' ? 'Prior cycle · ' : ''}${b.scope === 'local' ? 'Local ' : ''}${b.kind === 'BRK' ? 'Breaker' : 'QML'} ${displayPointLabels([b.sourcePointLabel])}${b.top === b.bottom ? ' level' : ''} · ${b.status}${star} · ${sourceDate(b.revealTime)}${b.oversizedOverrideApplied ? ' · research bounds' : ''}`,
        x: Math.min(width, x1 + 2),
        y: y1,
        status: b.status,
        target,
        up: b.direction === 'bullish',
      });
    }
  }
  if (!check) {
    if (plane('fvg')) {
      const fvgList = (s.structure?.fvgs ?? []).filter(f => f.revealTime <= frameCutoff);
      const recentHistFvgIds = new Set(
        fvgList.filter((f) => f.status === 'historical').slice(-2).map((f) => f.id),
      );
      const visibleActiveFvgs = fvgList.filter(
        (f) =>
          f.status !== 'historical' &&
          f.startTime <= last &&
          (f.endTime === null || f.endTime >= first),
      );
      const focusedFvgIds = reduceDenseBadges
        ? new Set<string>([
            ...visibleActiveFvgs.filter((f) => f.id === s.selectedId).map((f) => f.id),
            ...visibleActiveFvgs.slice(-2).map((f) => f.id),
          ])
        : new Set<string>([
            ...visibleActiveFvgs.filter((f) => f.id === s.selectedId || f.revealTime >= latestRegimeStart).map((f) => f.id),
            ...visibleActiveFvgs.slice(-4).map((f) => f.id),
          ]);
      for (const fvg of fvgList) {
        if (fvg.status === 'historical' && !overlays.showHistoricalBoxes) continue;
        if (!overlays.showHistoricalBoxes && !focusedFvgIds.has(fvg.id)) continue;
        if (fvg.startTime > last || (fvg.endTime !== null && fvg.endTime < first)) continue;
        const x1 = fvg.startTime < first ? 0 : timeToX(fvg.startTime);
        const endRaw =
          fvg.endTime == null || fvg.endTime > last
            ? width
            : Math.min(width, timeToX(fvg.endTime) + s.slot * 0.35);
        const x2 =
          appearance.zoneBars && fvg.startTime >= first
            ? Math.min(endRaw, x1 + s.slot * appearance.zoneBars)
            : endRaw;
        const y1 = priceToY(fvg.top);
        const y2 = priceToY(fvg.bottom);
        const target: WhyMarkTarget = { kind: 'fvg', item: fvg };
        queue('fvg', () => borderBox('fvg', x1, x2, fvg.top, fvg.bottom, fvg.direction));
        pushZoneHits(fvg.id, x1, x2, y1, y2, 2, target);
        if (
          fvg.status !== 'historical' ||
          s.selectedId === fvg.id ||
          recentHistFvgIds.has(fvg.id)
        ) {
          addLabel({
            id: fvg.id,
            layer: 'fvg',
            text: `FVG ${fvg.direction === 'bullish' ? '↑' : '↓'}${fvg.status === 'tested' ? ' · tested' : fvg.status === 'historical' ? ' · historical' : ''}`,
            x: Math.min(width, x1 + 2),
            y: y1,
            status: fvg.status,
            target,
            up: fvg.direction === 'bullish',
          });
        }
      }
    }
    if (plane('doubleReturn')) {
      const returns = s.structure?.courseReturnGroups
        ? returnView(s.structure,frameCutoff,overlays.showHistoricalBoxes).flatMap(g =>
            g.areas.map(item => ({kind:'returnArea' as const,item})))
        : (s.structure?.courseDoubleReturns ?? []).map(item => ({kind:'doubleReturn' as const,item}));
      for (const target of returns) {
        const dz = target.item;
        if (dz.revealTime > frameCutoff) continue;
        if (dz.status === 'historical' && !overlays.showHistoricalBoxes) continue;
        if (dz.sourceCandleTime > last || (dz.endTime !== null && dz.endTime < first)) continue;
        const x1 = revealEdge(dz.revealTime);
        const endRaw = dz.endTime == null || dz.endTime > last ? width : Math.min(width, timeToX(dz.endTime) + s.slot * 0.35);
        const x2 = endRaw;
        const y1 = priceToY(dz.top), y2 = priceToY(dz.bottom);
        queue('doubleReturn', () => borderBox('doubleReturn', x1, x2, dz.top, dz.bottom));
        pushZoneHits(dz.id, x1, x2, y1, y2, 1, target);
        if (dz.status === 'historical' && dz.id !== s.selectedId && target !== returns.at(-1)) continue;
        addLabel({
          id: dz.id,
          layer: 'doubleReturn',
          text: `${target.kind === 'returnArea' ? returnName(target.item) : dz.direction === 'bullish' ? 'Double top' : 'Double bottom'} return · ${dz.status} · ${sourceDate(dz.revealTime)}`,
          x: Math.min(width, x1 + 2),
          y: y1,
          status: dz.status,
          target,
        });
      }
    }
  }
  const visibleMothers = (s.structure?.motherCandles ?? []).filter((mc) => {
    if (mc.status === 'cancelled' || check || !overlays.showMotherCandles || !plane('mother')) return false;
    if (mc.resolvedAt != null && mc.resolvedAt > frameCutoff) return false;
    const resolutionBar = mc.evidence.at(-1);
    const endOpenTime = mc.decisionCandleTime ?? resolutionBar?.openTime ?? s.candles[s.candles.length - 1].openTime;
    return mc.openTime <= last && endOpenTime >= first;
  });
  const labelMotherIds = reduceDenseBadges
    ? new Set<string>([
        ...visibleMothers.filter((m) => m.status === 'active' || m.id === s.selectedId).map((m) => m.id),
        ...visibleMothers.filter((m) => m.status === 'qualified').slice(-1).map((m) => m.id),
        ...visibleMothers.filter((m) => m.status === 'unresolved').slice(-1).map((m) => m.id),
      ])
    : new Set<string>([
        ...visibleMothers.filter((m) => m.status === 'active' || m.id === s.selectedId).map((m) => m.id),
        ...visibleMothers.filter((m) => m.status === 'qualified').slice(-2).map((m) => m.id),
        ...visibleMothers.filter((m) => m.status === 'unresolved').slice(-3).map((m) => m.id),
      ]);
  for (const mc of visibleMothers) {
    if (!overlays.showHistoricalBoxes && !labelMotherIds.has(mc.id)) continue;
    const isRedMother = mc.direction === 'bullish';
    const farPrice = isRedMother ? mc.lowPrice : mc.highPrice;
    const tipPrice = isRedMother ? mc.highPrice : mc.lowPrice;
    const bandTop = Math.max(mc.openPrice, farPrice);
    const bandBottom = Math.min(mc.openPrice, farPrice);
    const resolutionBar = mc.evidence.at(-1);
    const endOpenTime = mc.decisionCandleTime ?? resolutionBar?.openTime ?? s.candles[s.candles.length - 1].openTime;

    const motherX = timeToX(mc.openTime);
    const xLeft = mc.openTime < first ? 0 : motherX;
    const rightRaw =
      mc.status === 'active' || endOpenTime > last
        ? Math.min(width, mc.status === 'active' ? timeToX(s.candles[s.candles.length - 1].openTime) + s.slot * 0.45 : width)
        : Math.min(width, timeToX(endOpenTime) + s.slot * 0.35);
    const xRight = Math.max(xLeft + 2, rightRaw);

    const yOpen = priceToY(mc.openPrice);
    const yFar = priceToY(farPrice);
    const yTip = priceToY(tipPrice);
    const yBandTop = Math.min(yOpen, yFar);
    const yBandH = Math.max(1, Math.abs(yFar - yOpen));
    const selected = s.selectedId === mc.id;

    const strokeColor =
      mc.status === 'qualified'
        ? '#cbd5e1'
        : mc.status === 'unresolved'
          ? '#f59e0b'
          : '#94a3b8';
    const tipColor =
      mc.status === 'qualified'
        ? '#f59e0b'
        : mc.status === 'unresolved'
          ? '#fb923c'
          : '#a78bfa';
    const bandDash: LinePattern =
      mc.status === 'qualified' ? 'solid' : mc.status === 'unresolved' ? 'dashed' : 'dotted';
    const fillAlpha = mc.status === 'qualified' ? 0.1 : mc.status === 'unresolved' ? 0.11 : 0.07;

    queue('mother', () => {
      // 1. Shaded open <-> far band
      ctx.save();
      ctx.fillStyle = strokeColor;
      ctx.globalAlpha = fillAlpha;
      ctx.fillRect(xLeft, yBandTop, xRight - xLeft, yBandH);
      ctx.restore();

      line(xLeft, yOpen, xRight, yOpen, strokeColor, selected ? 1.8 : 1.15, bandDash);
      line(xLeft, yFar, xRight, yFar, strokeColor, selected ? 1.8 : 1.15, bandDash);

      // 2. Separate dashed near wick tip line
      line(xLeft, yTip, xRight, yTip, tipColor, selected ? 1.6 : 1.1, 'dashed');

      // 3. Rounded outline on the original mother candle only when its timestamp is visible
      if (visibleTime(mc.openTime)) {
        const yHigh = priceToY(mc.highPrice) - 2;
        const yLow = priceToY(mc.lowPrice) + 2;
        const boxW = Math.max(s.candleWidth + 6, Math.min(s.slot * 0.88, s.candleWidth + 10));
        ctx.save();
        ctx.strokeStyle = selected ? '#ffffff' : strokeColor;
        ctx.lineWidth = selected ? 2 : 1.4;
        ctx.setLineDash(mc.status === 'active' ? [3, 2] : []);
        ctx.beginPath();
        ctx.roundRect(motherX - boxW / 2, yHigh, boxW, Math.max(6, yLow - yHigh), 3);
        ctx.stroke();
        ctx.restore();
      }

      // 4. Decision candle close dot
      if (mc.decisionCandleTime != null && mc.decisionClosePrice != null && visibleTime(mc.decisionCandleTime)) {
        const dx = timeToX(mc.decisionCandleTime);
        const dy = priceToY(mc.decisionClosePrice);
        ctx.save();
        ctx.fillStyle = strokeColor;
        ctx.strokeStyle = '#0f1318';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(dx, dy, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    });

    const target: WhyMarkTarget = { kind: 'mother', item: mc };
    pushZoneHits(mc.id, xLeft, xRight, yOpen, yFar, 2, target);
    hits.push({
      id: `${mc.id}-tip-edge`,
      x1: xLeft,
      x2: xRight,
      y1: yTip - 3,
      y2: yTip + 3,
      priority: 4,
      target,
    });
    if (visibleTime(mc.openTime)) {
      const boxW = Math.max(s.candleWidth + 6, Math.min(s.slot * 0.88, s.candleWidth + 10));
      hits.push({
        id: mc.id + '-outline',
        x1: motherX - boxW / 2,
        x2: motherX + boxW / 2,
        y1: priceToY(mc.highPrice) - 3,
        y2: priceToY(mc.lowPrice) + 3,
        priority: 3,
        target,
      });
    }

    if (labelMotherIds.has(mc.id)) {
      const mcBadgeText =
        mc.status === 'qualified'
          ? 'MC · QUAL'
          : mc.status === 'unresolved'
            ? `MC · UNRES${mc.unresolvedSubcase ? ` (${mc.unresolvedSubcase})` : ''}`
            : mc.formingNote?.startsWith('Conditional')
              ? 'MC · COND'
              : 'MC · PEND';
      addLabel({
        id: mc.id,
        layer: 'mother',
        text: mcBadgeText,
        x: visibleTime(mc.openTime) ? motherX : xLeft + 6,
        y: priceToY(isRedMother ? bandTop : bandBottom),
        high: isRedMother,
        color: strokeColor,
        target,
        status: mc.status === 'active' ? 'developing' : mc.status,
      });
    }
  }
  const pending = s.structure?.pendingMss;
  if (pending && !check && overlays.showMss && plane('mss') &&
      visibleTime(pending.firstCloseCandleOpenTime) && pending.firstCloseTime <= frameCutoff) {
    const bearish = pending.direction === 'bearish';
    addLabel({
      id: 'mss-pending', layer: 'mss', edge: true, high: !bearish, up: !bearish,
      x: timeToX(pending.firstCloseCandleOpenTime), y: priceToY(pending.price),
      text: `${bearish ? 'Bearish' : 'Bullish'} MSS pending 1/2`, color: '#e8a43c',
    });
  }
  // BOS records may use the close boundary, which is one millisecond beyond the last bar.
  const visibleEvents = (s.structure?.events ?? []).filter((e) =>
    !check && (e.candleOpenTime ?? e.time) >= first && e.time <= frameCutoff && (e.confirmationTime ?? e.time) <= frameCutoff);
  const recentMss = visibleEvents.filter(e => e.kind === 'MSS' && overlays.showMss && plane('mss') &&
    priceToY(e.price) >= 0 && priceToY(e.price) <= height).at(-1);
  const recentBos = visibleEvents.filter(e => e.kind === 'BOS' && overlays.showBos && plane('bos') &&
    priceToY(e.price) >= 0 && priceToY(e.price) <= height).at(-1);
  const latestRegimeAnchorEvent = visibleEvents
    .filter((e) => (e.confirmationTime ?? e.time) >= latestRegimeStart && (e.kind === 'MSS' || e.kind === 'HANDOFF'))
    .slice(-1);
  const focusedEventIds = reduceDenseBadges
    ? new Set<string>([
        ...visibleEvents.filter((e) => e.id === s.selectedId).map((e) => e.id),
        ...latestRegimeAnchorEvent.map((e) => e.id),
        ...visibleEvents.slice(-3).map((e) => e.id),
      ])
    : new Set<string>([
        ...visibleEvents.filter((e) => e.id === s.selectedId || (e.confirmationTime ?? e.time) >= latestRegimeStart).map((e) => e.id),
        ...visibleEvents.slice(-6).map((e) => e.id),
      ]);
  const sweeps = new Map<string, typeof visibleEvents>();
  for (const e of visibleEvents) {
    if (e.kind !== 'SWEEP') continue;
    const key = sweepKey(e);
    const group = sweeps.get(key) ?? [];
    group.push(e);
    sweeps.set(key, group);
  }
  for (const e of visibleEvents) {
    const key: ChartLayer =
      e.kind === 'BOS'
        ? 'bos'
        : e.kind === 'MSS'
          ? 'mss'
          : e.kind === 'CHoCH'
            ? 'choch'
            : e.kind === 'SWEEP' || e.kind === 'FAILED_MSS'
              ? 'sweep'
              : 'local';
    if (
      !plane(key) ||
      (key === 'bos' && !overlays.showBos) ||
      (key === 'mss' && !overlays.showMss) ||
      (key === 'sweep' && !overlays.showSweepsAndFailedMss) ||
      (key === 'local' && !overlays.showLocalAE)
    )
      continue;
    const anchorTime = e.candleOpenTime ?? e.time;
    const x = anchorTime > last ? clamp(scenarioStart, 0, width) : timeToX(anchorTime),
      y = priceToY(e.price),
      st = appearance.layers[key];
    queue(key, () =>
      line(
        e.referenceTime === undefined ? Math.max(0, x - s.slot * 3) : timeToX(e.referenceTime),
        y,
        x,
        y,
        st.color,
        st.width,
        st.dash,
      ),
    );
    const target: WhyMarkTarget = { kind: 'event', item: e };
    // Keep each wick clickable. A shared badge opens the individual times in the inspector.
    const group = e.kind === 'SWEEP' ? sweeps.get(sweepKey(e)) : undefined;
    const owner = group?.find(item => item.id === s.selectedId) ?? group?.at(-1);
    if ((!owner || owner === e) && (overlays.showHistoricalBoxes || focusedEventIds.has(e.id) || e === recentMss || e === recentBos)) {
      addLabel({
        id: e.id,
        layer: key,
        latest: e === recentMss || e === recentBos,
        text: e.kind === 'CHoCH' && e.assumption
          ? `${displayPointLabels([e.label])} (${e.assumption})`
          : !check && (e.kind === 'FAILED_MSS' || e.kind === 'HANDOFF' || (e.kind === 'BOS' && e.scope === 'local'))
            ? `${displayPointLabels([e.label])} · ${e.scope === 'parent' ? 'P' : 'L'}`
            : displayPointLabels([e.label]) + (group && group.length > 1 ? ' ×' + group.length : ''),
        x,
        y,
        up: e.direction === 'bullish',
        target,
      });
    } else if (x >= 0 && x <= width && y >= 0 && y <= height) {
      queue(key, () => {
        ctx.save();
        ctx.fillStyle = st.color;
        ctx.beginPath();
        ctx.arc(x, y, s.selectedId === e.id ? 3 : 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
      hits.push({ id: e.id, x1: x - 4, x2: x + 4, y1: y - 4, y2: y + 4, priority: 3, target });
    }
  }
  const knownPoints = (s.structure?.points ?? []).filter(p => pointKnownAt(p, s.structure?.lastClosedTime) <= frameCutoff);
  const pts = knownPoints.filter(
    (p) =>
      (p.scope === 'parent' ? overlays.showParent123 : !check && overlays.showLocalAE) &&
      plane(p.scope) &&
      (!check || ['1', '2', '3', '3?'].includes(p.pointKey)),
  );
  const seen = new Map<string, StructurePointMark>();
  const merged = new Map<string, { p: StructurePointMark; labels: string[]; records: StructurePointMark[] }>();
  for (const p of pts) {
    const path = p.scope + '-' + p.sequenceId + '-' + p.direction,
      prev = seen.get(path);
    if (prev && p.extremeTime > prev.extremeTime && prev.extremeTime <= last && p.extremeTime >= first) {
      const style = appearance.layers[p.scope];
      const start = Math.max(prev.extremeTime, first);
      const end = Math.min(p.extremeTime, last);
      const priceAt = (time: number) =>
        prev.price +
        ((p.price - prev.price) * (time - prev.extremeTime)) / (p.extremeTime - prev.extremeTime);
      queue(p.scope, () =>
        line(
          timeToX(start),
          priceToY(priceAt(start)),
          timeToX(end),
          priceToY(priceAt(end)),
          style.color,
          style.width,
          style.dash,
        ),
      );
    }
    seen.set(path, p);
    if (!visibleTime(p.extremeTime)) continue;
    // Only the old P3 and its promoted role span two sequences at one wick.
    const sharedP3 = p.scope === 'parent' && (p.pointKey === '3' || p.pointKey.startsWith('3.'));
    const group = [p.scope, p.sourceTf, sharedP3 ? 'P3' : p.sequenceId, p.direction, p.extremeTime, p.price].join(':');
    const g = merged.get(group) ?? { p, labels: [], records: [] };
    g.records.push(p);
    if (p.pointKey === 'E' && p.status === 'confirmed') {
      const localDate = new Date(p.extremeTime);
      const day = localDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
      g.labels.push(`Local E · ${day} ${localDate.toISOString().slice(11, 16)} UTC`);
    } else g.labels.push(p.label);
    if (
      p.id === s.selectedId ||
      (g.p.id !== s.selectedId &&
        (/^3\.\d+$/.test(p.pointKey) || ['C.1', 'D.2'].includes(displayPointLabels([p.label]))))
    )
      g.p = p;
    merged.set(group, g);
  }
  const pivots = [...merged.values()];
  const focusedPivotIds = reduceDenseBadges
    ? new Set<string>([
        ...pivots
          .filter(({ p }) => p.id === s.selectedId || p.status === 'developing')
          .map(({ p }) => p.id),
        ...pivots.filter(({ p }) => p.scope === 'parent').slice(-3).map(({ p }) => p.id),
        ...pivots.filter(({ p }) => p.scope === 'local').slice(-3).map(({ p }) => p.id),
      ])
    : new Set<string>([
        ...pivots
          .filter(({ p }) => p.id === s.selectedId || p.status === 'developing' || (p.confirmTime ?? p.extremeTime) >= latestRegimeStart)
          .map(({ p }) => p.id),
        ...pivots.filter(({ p }) => p.scope === 'parent').slice(-6).map(({ p }) => p.id),
        ...pivots.filter(({ p }) => p.scope === 'local').slice(-6).map(({ p }) => p.id),
      ]);
  for (const { p, labels: names, records } of pivots) {
    const members = records.length > 1 ? records.map(item => ({ kind: 'point' as const, item })) : undefined;
    const rolled = records.find(r => r.pointKey.startsWith('3.'));
    const shared = rolled && records.some(r => r.pointKey === '3');
    const px = timeToX(p.extremeTime);
    const py = priceToY(p.price);
    if (!check && !overlays.showHistoricalBoxes && !focusedPivotIds.has(p.id)) {
      if (px >= 0 && px <= width && py >= 0 && py <= height) {
        const st = appearance.layers[p.scope];
        queue(p.scope, () => {
          ctx.save();
          ctx.fillStyle = st.color;
          ctx.beginPath();
          ctx.arc(px, py, s.selectedId === p.id ? 3 : 2, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        });
        hits.push({ id: p.id, x1: px - 4, x2: px + 4, y1: py - 4, y2: py + 4, priority: 3, target: { kind: 'point', item: p }, members });
      }
      continue;
    }
    addLabel({
      id: p.id,
      layer: p.scope,
      text: shared ? `3 → ${rolled.pointKey}` : displayPointLabels(names),
      members,
      x: px,
      y: py,
      tf: p.sourceTf,
      high: isHighPoint(p),
      up: p.direction === 'bullish',
      target: { kind: 'point', item: p },
      status: p.status,
    });
  }
  if (!check && appearance.swingMode !== 'off') {
    for (const scope of ['parent', 'local'] as const) {
      const key = scope === 'parent' ? 'swingParent' : 'swingLocal';
      if (!plane(key)) continue;
      const sourcePoints = knownPoints.filter(
        (p) => p.scope === scope && p.status === 'confirmed' && visibleTime(p.extremeTime),
      );
      const swings = [...new Map(sourcePoints.map((p) => [p.extremeTime + '-' + p.price, p])).values()].sort(
        (a, b) => a.extremeTime - b.extremeTime,
      );
      const pair = [swings.filter(isHighPoint).at(-1), swings.filter((p) => !isHighPoint(p)).at(-1)];
      for (const p of appearance.swingMode === 'latest' ? pair : swings) {
        if (!p) continue;
        const high = isHighPoint(p),
          st = appearance.layers[key];
        addLabel({
          id: 'swing-' + p.id,
          layer: key,
          text: `${scope === 'parent' ? 'S' : 'L'}.${high ? 'SELL' : 'BUY'}`,
          x: timeToX(p.extremeTime),
          y: priceToY(p.price),
          high,
          up: !high,
          color: high ? st.downColor : st.upColor,
          target: { kind: 'point', item: p },
        });
      }
    }
  }
  if (!check && overlays.showCrossTfOverlays && appearance.layers.imports.visible) {
    const clusters = new Map<string, CrossTfOverlayItem[]>();
    for (const item of s.imports) {
      if ((item.knownAt ?? item.time) > frameCutoff) continue;
      if (!overlays.crossTfSources.includes(item.sourceTf) || !plane('imports', item.sourceTf)) continue;
      if (item.chartLayer && (!plane(item.chartLayer, item.sourceTf) || !enabledLayer(item.chartLayer)))
        continue;
      if (item.category === 'box' && item.top !== undefined && item.bottom !== undefined) {
        if (item.time > last || (item.endTime != null && item.endTime < first)) continue;
        const layer = item.status === 'historical' ? 'historical' : (item.chartLayer ?? 'imports');
        if (!plane(layer, item.sourceTf) || (layer === 'historical' && !overlays.showHistoricalBoxes))
          continue;
        const l = Math.max(0, timeToX(item.time)),
          r = item.endTime == null || item.endTime > last ? width : timeToX(item.endTime);
        queueArea(layer, l, r, item.top, item.bottom, item.direction, item.knownAt ?? item.time);
      } else if (!visibleTime(item.time)) continue;
      const y = priceToY(item.price ?? item.top ?? NaN);
      if (!Number.isFinite(y) || y < 0 || y > height) continue;
      const group = Math.floor(y / 84).toString();
      const items = clusters.get(group) ?? [];
      items.push(item);
      clusters.set(group, items);
    }
    const rankedClusters = [...clusters.entries()]
      .sort((a, b) => {
        const aActive = a[1].some((it) => it.status !== 'historical') ? 1 : 0;
        const bActive = b[1].some((it) => it.status !== 'historical') ? 1 : 0;
        if (bActive !== aActive) return bActive - aActive;
        const aMax = Math.max(...a[1].map((it) => it.time));
        const bMax = Math.max(...b[1].map((it) => it.time));
        return bMax - aMax;
      })
      .slice(0, reduceDenseBadges ? 1 : 3);
    for (const [id, items] of rankedClusters) {
      const item = items[items.length - 1];
      addLabel({
        id: 'imports-' + id,
        layer: 'imports',
        text: items.length === 1 ? displayPointLabels([item.label]) : `+${items.length} imports`,
        x: clamp(timeToX(item.time), 0, width),
        y: priceToY(item.price ?? item.top!),
        edge: true,
        tf: item.sourceTf,
        imports: items,
        up: item.direction === 'bullish',
      });
    }
  }

  if (!check && overlays.showFibs) {
    const st = appearance.layers.fib;
    let paintedFibs = 0;
    for (const fib of appearance.layers.fib.visible ? currentFibs : []) {
      const anchors = fib.anchors;
      if (!anchors.length) continue;
      const start = Math.max(0, timeToX(Math.max(first, Math.min(...anchors.map((a) => a.time))))),
        end = appearance.fibExtend ? width : timeToX(anchors[anchors.length - 1].time);
      if (end <= start || !autoFibIntersectsViewport(fib, first, appearance.fibExtend)) continue;
      paintedFibs += 1;
      const endpoints = fibLevels(anchors, anchors.length === 3 ? [1] : [0, 1]).filter(
        (x) => !fib.levels.some((l) => l.ratio === x.ratio),
      );
      const levels = [...fib.levels, ...endpoints].filter((l) =>
        appearance.fibRatios.some((r) => Math.abs(r - l.ratio) < 1e-6),
      );
      for (const [index, anchor] of anchors.entries()) {
        if (!visibleTime(anchor.time)) continue;
        const x = timeToX(anchor.time), y = priceToY(anchor.price);
        const previous = anchors[index - 1];
        if (previous && visibleTime(previous.time)) queue('fib', () =>
          line(timeToX(previous.time), priceToY(previous.price), x, y, st.color, st.width, 'dotted'));
        addLabel({id:fib.id + '-anchor-' + index, layer:'fib',
          text:`${fib.historical ? 'Historical ' : ''}Fib ${index + 1} · ${s.formatPrice(anchor.price)}`, x, y, status:fib.status});
      }
      if (appearance.fibBands && anchors.length === 2) {
        const bands = [
          { show: fib.kind === 'FIB-03' && appearance.fibShallowBand, color: appearance.fibShallowColor, ratios: [0.236, 0.382] },
          { show: fib.kind === 'FIB-02' && appearance.fibDeepBand, color: appearance.fibDeepColor, ratios: [0.5, 0.618] },
        ];
        for (const band of bands) {
          if (!band.show) continue;
          const levels = fibLevels(anchors, band.ratios);
          const [a, b] = levels.map(level => priceToY(level.price));
          const bottom = Math.min(...levels.map(level => level.price));
          const top = Math.max(...levels.map(level => level.price));
          const contextOverlap = fibOverlap(fib, s.structure?.boxes ?? [], bottom, top, frameCutoff);
          addLabel({id:fib.id + '-reaction-' + band.ratios[0],layer:'fib',
            text: fib.status === 'developing' || fib.historical || !contextOverlap ? fibBandCaption(fib)
              : 'Fib overlap · ' + overlapSource(contextOverlap),
            x:end,y:(a + b)/2,edge:true,status:fib.status});
          queue('fib', () => {
            ctx.save();
            ctx.globalAlpha = st.fillOpacity * (fib.status === 'developing' ? 0.55 : 1);
            ctx.fillStyle = band.color;
            ctx.fillRect(start, Math.min(a, b), end - start, Math.abs(b - a));
            ctx.restore();
          });
        }
      }
      for (const level of levels) {
        const y = priceToY(level.price);
        queue('fib', () => {
          ctx.save();
          if (fib.status === 'developing') ctx.globalAlpha = 0.55;
          line(start, y, end, y, st.color, st.width, fib.status === 'developing' ? 'dashed' : st.dash);
          ctx.restore();
        });
        addLabel({
          id: fib.id + '-' + level.ratio,
          layer: 'fib',
          text: `${fib.historical ? 'Hist. ' : ''}${level.ratio} · ${s.formatPrice(level.price)}${fib.status === 'developing' ? ' ?' : ''}`,
          x: end,
          y,
          edge: true,
          status: fib.status,
          tf: fib.sourceTf,
        });
      }
    }
    if (!paintedFibs) {
      const fibDisabledInLayers = !appearance.layers.fib.visible || !appearance.layers.fib.sources.includes(s.timeframe);
      const noFibKinds = !enabledFibKinds(appearance.fibKinds)
        .some(kind => !appearance.fibSelection || appearance.fibSelection === 'auto' || kind === appearance.fibSelection);
      const seriesLast = s.seriesCandles?.at(-1)?.closeTime ?? last;
      const fullFib = selectNativeAutoFib(
        nativeFibs, s.timeframe, appearance, overlays.showHistoricalBoxes, seriesLast, Math.min(seriesLast + 1, s.effectiveCutoff ?? Infinity),
      );
      const archivedOnly = !overlays.showHistoricalBoxes && selectNativeAutoFib(
        nativeFibs, s.timeframe, appearance, true, seriesLast, Math.min(seriesLast + 1, s.effectiveCutoff ?? Infinity),
      );
      const reason =
        fibDisabledInLayers || noFibKinds
          ? `Auto Fib (${s.timeframe}) · hidden by Layers`
          : fullFib
            ? `Auto Fib (${s.timeframe}) · outside viewport`
            : limited ? 'Auto Fib · limited history'
            : archivedOnly ? 'No current Fib · history hidden'
            : `Auto Fib (${s.timeframe}) · waiting for anchors`;
      queue('fib', () => {
        ctx.save();
        ctx.font = '11px ui-monospace, monospace';
        ctx.fillStyle = st.textColor;
        ctx.textAlign = 'left';
        ctx.fillText(reason, 8, height - 8, Math.max(1, width - 16));
        ctx.restore();
      });
    }
  }
  if (!check && overlays.showSignals) {
    const all = [
      ...s.signals,
      ...s.importedPlans.filter(
        (p) =>
          overlays.showCrossTfOverlays &&
          overlays.crossTfSources.includes(p.timeframe) &&
          plane('imports', p.timeframe),
      ),
    ];
    const signalInView = (plan: StudyTradeSignal) => knownPlan(plan) && plan.time >= first;
    const cutoff = s.effectiveCutoff ?? s.nextOpenTime ?? last;
    const native = all.filter(plan => plan.timeframe === s.timeframe && plane('signals', plan.timeframe));
    const current = s.currentPlan !== undefined
      ? s.currentPlan
      : selectFreshStudyPlan(native, s.seriesCandles ?? s.candles, cutoff, parentRegimeStart(s.structure, cutoff), s.structure?.parentDirection);
    for (const sig of current ? [current] : []) {
      if (!plane('signals', sig.timeframe) || !signalInView(sig)) continue;
      const candle = s.candles.find((c) => c.openTime <= sig.time && c.closeTime >= sig.time)
        ?? (sig.triggerCandleTime != null ? s.candles.find((c) => c.openTime === sig.triggerCandleTime) : undefined);
      const up = sig.direction === 'long';
      const missingP3 = /P3 (confirmation required|unconfirmed at trigger)/.test(sig.tp1Label ?? '');
      const statusSuffix = sig.lifecycleState === 'waiting-next-open'
        ? 'WAITING NEXT OPEN'
        : requiresStopReview(sig) ? 'WATCH · Stop unverified'
        : !Number.isFinite(sig.tp1) ? 'WATCH · ' + (missingP3 ? 'TP1 pending P3 at trigger' : sig.tp1Label || 'TP1 pending')
        : sig.planStatus === 'watch' ? 'WATCH · Provisional' : sig.planStatus?.toUpperCase() ?? '';
      const compactWatch = sig.lifecycleState === 'waiting-next-open' ? 'Waiting next open'
        : requiresStopReview(sig) ? 'WATCH · Stop unverified'
        : !Number.isFinite(sig.tp1) ? (missingP3 ? 'WATCH · TP1 pending P3 at trigger' : 'WATCH · TP1 pending')
        : 'Study watch';
      addLabel({
        id: sig.id,
        layer: 'signals',
        text: narrow ? `${sig.model} ${up ? 'LONG' : 'SHORT'} · ${compactWatch}`
          : `[${sig.timeframe}] ${sig.model} ${up ? 'LONG' : 'SHORT'}${statusSuffix ? ' · ' + statusSuffix : ''}`,
        x: sig.lifecycleState === 'waiting-next-open' ? Math.min(width - 4, timeToX(s.candles.at(-1)!.openTime) + s.slot * 0.5) : timeToX(sig.time),
        y: priceToY(candle ? (up ? candle.low : candle.high) : sig.entryPrice),
        high: !up,
        up,
        status: sig.planStatus ?? sig.lifecycleState,
        color: sig.planStatus || sig.lifecycleState === 'waiting-next-open'
          ? '#adb5c2'
          : up
            ? appearance.layers.signals.upColor
            : appearance.layers.signals.downColor,
        target: { kind: 'signal', item: sig },
      });
    }
    const selected = native.find(plan => plan.id === s.selectedId && signalInView(plan));
    const comparison = selected?.id === s.manualReviewPlan?.id ? s.manualReviewPlan : selected ?? s.manualReviewPlan;
    const displayed = [current,comparison].filter((plan,idx,all): plan is StudyTradeSignal =>
      plan != null && all.findIndex(other=>other?.id === plan.id) === idx);
    for (const plan of displayed) {
      const currentLine = plan.id === current?.id;
      if (!knownPlan(plan)) continue;
      if (!plane('signals', plan.timeframe)) continue;
      const historical = plan.lifecycleState && !isSignalCurrentLifecycleState(plan.lifecycleState);
      const reviewSpan = historical ? historicalStudySegment(plan, frameCutoff) : undefined;
      if (historical && (!reviewSpan || reviewSpan.end < first)) continue;
      const start = Math.min(width - 1, Math.max(0, timeToX(plan.time)));
      const end = reviewSpan ? Math.min(width, Math.max(start + 1, timeToX(reviewSpan.end))) : width;
      for (const level of eligibleStudyPlanLines(plan)) {
        if (!plane(level.key, plan.timeframe)) continue;
        const st = appearance.layers[level.key],
          y = priceToY(level.price),
          color = st.color;
        const risk = Math.abs(plan.entryPrice - plan.stopLoss);
        const ratio = Math.abs(level.price - plan.entryPrice) / risk;
        const targetR = (level.key === 'tp1' || level.key === 'tp2') && risk > 0 && Number.isFinite(ratio) && !requiresStopReview(plan)
          ? ` · ${ratio.toFixed(2)}R` : '';
        queue(level.key, () => line(start, y, end, y, currentLine ? color : '#94a3b8', st.width,
          currentLine ? st.dash : 'dashed'));
        addLabel({
          id: `${plan.id}-${level.key}`,
          layer: level.key,
          text: historical ? `History ${level.key.toUpperCase()} ${s.formatPrice(level.price)}${targetR}` : narrow && (requiresStopReview(plan) || !Number.isFinite(plan.tp1)) ? `${currentLine ? '' : 'Review '}${level.key.toUpperCase()} ${s.formatPrice(level.price)}` :
            `[${plan.timeframe}] ${level.key.toUpperCase()} ${s.formatPrice(level.price)}${targetR}${currentLine ? level.key === 'sl' && requiresStopReview(plan) ? ' · Stop unverified' : ' · Watch' : ' · Review ' + plan.model}`,
          x: width,
          y,
          edge: true,
          target: { kind: 'signal', item: plan },
          color: st.textColor,
        });
      }
    }
  }
  // Hypothetical bodies exist only in the paint pass. They have no OHLC, hit regions, or engine inputs.
  function drawScenario(x: number, startPrice: number, caption: string,
    stop: number, bars: HypotheticalScenarioBar[]) {
    const color = appearance.layers.signals.color;
    if (!bars.length) return;
    queue('signals', () => {
      const spacing = Math.max(s.slot, Math.min(7.5, (width - gutter - scenarioStart - 2) / 10));
      const xAt = (bar: number) => bar === 0 ? x : scenarioStart + (bar - 0.5) * spacing;
      const candleW = Math.max(1.5, Math.min(spacing * 0.64, 12));
      for (const bar of bars) {
        const center = xAt(bar.bar);
        const openY = priceToY(bar.open);
        const closeY = priceToY(bar.close);
        const highY = priceToY(bar.high);
        const lowY = priceToY(bar.low);
        const isUp = bar.close >= bar.open;
        const stroke = isUp ? '#8bb6ce' : '#c1a6d9';
        const bodyTop = Math.min(openY, closeY);
        const bodyH = Math.max(3, Math.abs(closeY - openY));

        ctx.save();
        ctx.strokeStyle = stroke;
        ctx.fillStyle = stroke;
        ctx.globalAlpha = 0.48;
        ctx.lineWidth = 1.25;
        ctx.setLineDash([]);
        // Upper and lower wicks around the hollow dashed body
        ctx.beginPath();
        ctx.moveTo(center, highY);
        ctx.lineTo(center, bodyTop);
        ctx.moveTo(center, bodyTop + bodyH);
        ctx.lineTo(center, lowY);
        ctx.stroke();

        // Hypothetical hollow dashed candlestick body
        ctx.globalAlpha = 0.16;
        ctx.fillRect(center - candleW / 2, bodyTop, candleW, bodyH);
        ctx.globalAlpha = 0.84;
        ctx.setLineDash([2, 2]);
        ctx.strokeRect(center - candleW / 2, bodyTop, candleW, bodyH);
        ctx.restore();
      }
      // Lead the eye from the actual close through the very same hypothetical closes.
      const boundary = x + s.slot / 2;
      if (boundary >= 0 && boundary < width) {
        ctx.save();
        ctx.fillStyle = '#8798c9';
        ctx.globalAlpha = 0.08;
        ctx.fillRect(boundary, 0, Math.min(10 * spacing, width - gutter - boundary), height);
        ctx.restore();
        line(boundary, 0, boundary, height, '#aab8df', 1.25, 'dashed');
      }
      let prev = { bar: 0, price: startPrice };
      for (const bar of bars) {
        line(xAt(prev.bar), priceToY(prev.price), xAt(bar.bar), priceToY(bar.close), color, 1.4, 'dotted');
        prev = {bar:bar.bar, price:bar.close};
      }
      if (stop != null && Number.isFinite(stop)) {
        line(x, priceToY(stop), xAt(10), priceToY(stop), appearance.layers.sl.color, 1, 'dashed');
      }
    });
    const lastBar = bars[bars.length - 1];
    const scenBull = lastBar.close >= bars[0].open;
    const scenExtreme = bars.reduce((acc, b) => (scenBull ? Math.max(acc, b.high) : Math.min(acc, b.low)), bars[0].open);
    const centerBar = Math.min(bars.length - 1, 5);
    addLabel({
      id: 'scenario-caption',
      layer: 'signals',
      text: labelRight < 250 ? 'Scenario only' : caption,
      edge: true,
      x: clamp(x + centerBar * s.slot, 4, width - 4),
      y: priceToY(scenExtreme),
      high: scenBull,
      status: 'watch',
      color,
    });
  }

  if (!check) {
    const areas = s.activeContextAreas ?? selectContextAreas(s.structure, s.seriesCandles ?? s.candles, frameCutoff);
    for (const area of areas) {
      if (area.revealTime > frameCutoff) continue;
      const key = area.kind === 'QML' ? 'qml' : 'breaker';
      if (!plane(key) || !enabledLayer(key) ||
          (area.scope === 'local' && (!plane('local') || !overlays.showLocalAE))) continue;
      const level = area.top === area.bottom ? ' level' : '';
      addLabel({
        id: 'context-' + area.id,
        layer: key,
        edge: true,
        x: width,
        y: priceToY((area.top + area.bottom) / 2),
        target: { kind: 'box', item: area },
        text: narrow || gutter
          ? `${area.sourceTf} ${area.kind}${level} · ${area.revealTime < latestRegimeStart ? 'Prior cycle · ' : ''}${sourceDate(area.revealTime)}`
          : `[${area.sourceTf}] ${area.kind === 'QML' ? 'Area 1 · QML' : 'Area 2 · Breaker'}${level} · ${area.scope} · ${area.status} · ${zoneHistory(area, latestRegimeStart)}`,
      });
    }
  }
  if (!check && s.contextScenario && !s.currentPlan && !s.projection) {
    const area = s.contextScenario;
    const candle = area.revealTime > frameCutoff ? undefined : lastReferenceCandle(s.seriesCandles ?? s.candles, frameCutoff);
    const ref = describeZoneReference(area, candle, latestRegimeStart);
    if (ref) {
      const y = priceToY(ref.price);
      const color = appearance.layers[area.kind === 'QML' ? 'qml' : 'breaker'].color;
      const right = width - gutter - 3;
      queue('signals', () => line(Math.max(0, right - 64), y, right, y, color, 1.5, 'dashed'));
      // A dedicated row carries the complete reference even off scale or in a narrow pane.
      // Keep the dashed edge visible without squeezing a second caption over phone candles.
      if (!narrow) addLabel({ id: 'scenario-caption', layer: 'signals', edge: true, x: right, y,
        color: '#f8fafc', status: 'watch', text: ref.caption });
    }
  }
  if (s.projection && !check && knownPlan(s.projection)) {
    const plan = s.projection;
    const candle = s.candles.at(-1)!;
    const { bars } = planScenario(plan, s.seriesCandles ?? s.candles);
    if (bars.length) drawScenario(timeToX(candle.openTime), bars[0].open,
      'Hypothetical study · 10 bars', plan.stopLoss, bars);
  }
  if (appearance.groupPivotLabels) {
    const groups = new Map<string, Label[]>();
    for (const label of labels) {
      if (label.target?.kind !== 'point') continue;
      const p = label.target.item;
      const key = [p.sourceTf, p.scope, p.sequenceId, p.direction, p.extremeTime, p.price].join(':');
      const group = groups.get(key) ?? [];
      group.push(label);
      groups.set(key, group);
    }
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const firstLabel = group[0];
      firstLabel.parts = group.map(label => ({...label, parts:undefined}));
      firstLabel.text = group.map(label => label.text).join(' / ');
      for (const extra of group.slice(1)) labels.splice(labels.indexOf(extra), 1);
    }
  }
  // One caption per actual zone record, not per price or label. The box and its
  // source/edge hit targets remain independent of where the caption is drawn.
  const captionsByZone = new Map<string, Label>();
  for (const label of labels) {
    if (label.target?.kind !== 'box') continue;
    const zone = label.target.item;
    const key = zone.sourceTf + ':' + zone.id;
    const previous = captionsByZone.get(key);
    if (!previous || label.id === s.selectedId || (previous.id !== s.selectedId && label.edge)) {
      captionsByZone.set(key, label);
    }
  }
  // Keep the most recent structural decision and its wick owners ahead of older history.
  const markTime = (l: Label) => l.target?.kind === 'point' ? pointKnownAt(l.target.item, s.structure?.lastClosedTime)
    : l.target?.kind === 'event' ? l.target.item.confirmationTime ?? l.target.item.time : 0;
  const labelPriority = (l: Label) => {
    if (l.latest) return -1;
    if (l.target?.kind === 'point' && (l.target.item.pointKey === 'E' || l.text.includes('3 → '))) return 1;
    if (l.target?.kind === 'point' && l.target.item.pointKey === 'A') return 2;
    if (l.layer === 'entry' || l.layer === 'sl' || l.layer === 'tp1' || l.layer === 'tp2' || l.layer === 'signals') return 0;
    if (l.id === 'mss-pending' || l.id === 'scenario-caption') return 0;
    if (l.id.startsWith('context-')) return 1;
    if (l.layer === 'parent' && l.status !== 'historical') return 2;
    if ((l.layer === 'qml' || l.layer === 'breaker') && l.status === 'active') return 2;
    if (l.layer === 'fib') return 2;
    if (l.layer === 'parent' || l.layer === 'local') return 3;
    if (l.layer === 'imports' || l.layer === 'historical') return 5;
    return 4;
  };
  labels.sort(
    (a, b) =>
      Number(isMobileWatch(b)) - Number(isMobileWatch(a)) ||
      Number(!!b.latest) - Number(!!a.latest) ||
      Number(b.id === s.selectedId) - Number(a.id === s.selectedId) ||
      labelPriority(a) - labelPriority(b) ||
      Number(Boolean(b.edge)) - Number(Boolean(a.edge)) || markTime(b) - markTime(a),
  );
  for (const front of [false, true]) {
    if (front) s.drawCandles();
    for (const item of drawQueue) if (item.front === front) item.run();
  }
  const compactCaptions = !check && (isDenseIntraday || s.timeframe === '1w' || width < 550);
  const optionalCaptionLimit = Math.max(4, Math.floor(width / (compactCaptions ? 110 : 72)));
  const orderedRail = !check ? labels.filter(label => label.edge &&
    (['entry', 'sl', 'tp1', 'tp2'].includes(label.layer) || (label.layer === 'fib' && label.tf != null))) : [];
  const railHeights = orderedRail.map(label => clamp(appearance.layers[label.layer].textSize + s.fontOffset, 8, 24) + 6);
  const railStart = narrow ? (labels.some(isMobileWatch) ? 78 : 44) : 0;
  const rail = placePriceRail(orderedRail.map((label, index) => ({
    index, y: Math.max(0, label.y - railStart), height: railHeights[index],
  })), height - railStart, narrow ? Math.max(8, Math.floor(height / 35)) : Infinity);
  // Reserve the ordered rows before placing any other captions.
  for (const row of rail) paintLabel(orderedRail[row.index], true, row.top + railStart);
  const railLabels = new Set(orderedRail);
  // Fold older captions into an inspectable list, preserving exact wick and zone hits.
  const older: WhyMarkTarget[] = [];
  let olderLayer: ChartLayer = 'parent';
  const keepRecent = Math.max(3, Math.floor(width / 150));
  let eventCount = 0, pivotCount = 0;
  let optionalCaptions = 0;
  for (const label of labels) {
    if (railLabels.has(label)) continue;
    const zone = label.target?.kind === 'box' ? label.target.item : undefined;
    if (zone && captionsByZone.get(zone.sourceTf + ':' + zone.id) !== label) continue;
    if (narrow && s.currentPlan && label.layer === 'fib' && !label.edge) continue;
    const essential = (s.selectedId != null && (label.id === s.selectedId || label.target?.item.id === s.selectedId)) ||
      labelPriority(label) <= 1;
    const optional = !check && (compactCaptions || s.reduceHistoryLabels || overlays.showHistoricalBoxes) && !essential;
    const olderThan = s.candles.at(-81)?.openTime;
    const quietHistory = !check && s.reduceHistoryLabels && !essential &&
      (label.status === 'historical' || label.layer === 'historical' ||
        (olderThan != null && !label.edge &&
          ['parent', 'local', 'events', 'imports', 'qml', 'breaker'].includes(label.layer) &&
          label.x < timeToX(olderThan)));
    const priorZone = zone != null && zone.revealTime < latestRegimeStart && !label.id.startsWith('context-');
    const fold = !check && !essential && overlays.showHistoricalBoxes &&
      ((isDenseIntraday || s.timeframe === '1w') && priorZone && (zone.status === 'historical' || zone.status === 'tested') ||
       (label.target?.kind === 'event' ? ++eventCount > keepRecent
        : label.target?.kind === 'point' ? ++pivotCount > keepRecent : false));
    const painted = paintLabel(label, !fold && !quietHistory && (!optional || optionalCaptions < optionalCaptionLimit));
    if (painted && optional) optionalCaptions++;
    if (!check && !painted && label.target && label.target.kind !== 'signal') {
      if (!older.length) olderLayer = label.layer;
      older.push(...(label.members ?? [label.target]));
    }
  }
  if (older.length > 0) {
    const members = [...new Map(older.map(m => [m.item.id, m])).values()];
    paintLabel({ id: 'older-marks', layer: olderLayer,
      text: `+${members.length} marks`, edge: true, x: labelRight, y: 7, members }, true);
  }
  for (const drawBadge of paintBadges) drawBadge();
  return hits;
}
