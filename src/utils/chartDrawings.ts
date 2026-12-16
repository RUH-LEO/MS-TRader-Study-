import { LIVE_TIMEFRAMES, type LiveCandle, type LiveTimeframe } from '../types/liveMarking';

export const DRAWING_TOOLS = {
  level: ['Horizontal line', 1], ray: ['Horizontal ray', 1], trend: ['Trend line', 2],
  vertical: ['Vertical line', 1], rectangle: ['Rectangle / zone', 2], note: ['Text note', 1],
  measure: ['Price / time', 2], long: ['Long R:R', 3], short: ['Short R:R', 3],
  retracement: ['Fib retracement', 2], extension: ['Fib extension', 3],
} as const;
export type DrawingTool = keyof typeof DRAWING_TOOLS;
export interface DrawingAnchor { time: number; price: number }
export interface ManualDrawing {
  id: string;
  symbol: string;
  timeframe: LiveTimeframe;
  tool: DrawingTool;
  points: DrawingAnchor[];
  text: string;
  color: string;
  width: number;
  dashed: boolean;
  locked: boolean;
}
export interface DrawingChange { before: ManualDrawing | null; after: ManualDrawing | null }
export interface DrawingAxes {
  candles: readonly LiveCandle[];
  slotWidth: number;
  plotHeight: number;
  minPrice: number;
  maxPrice: number;
}

const RETRACEMENT = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
const EXTENSION = [1, 1.414, 1.618, 2];

export function manualFibLevels(tool: 'retracement' | 'extension', points: readonly DrawingAnchor[]) {
  if (points.length !== DRAWING_TOOLS[tool][1]) return [];
  const leg = points[1].price - points[0].price;
  return (tool === 'retracement' ? RETRACEMENT : EXTENSION).map(ratio => ({
    ratio, price: tool === 'retracement' ? points[1].price - ratio * leg : points[2].price + ratio * leg,
  }));
}

export function measuredRR(tool: 'long' | 'short', points: readonly DrawingAnchor[]): number | null {
  if (points.length !== 3) return null;
  const sign = tool === 'long' ? 1 : -1;
  const risk = sign * (points[0].price - points[1].price);
  const reward = sign * (points[2].price - points[0].price);
  return risk > 0 && reward > 0 ? reward / risk : null;
}

function interval(candle: LiveCandle) {
  return Math.max(1, candle.closeTime + 1 - candle.openTime);
}

// Time and price stay in the document. Interpolate between visible bar centres so
// an annotation also remains attached when the chart interval or its scale changes.
export function projectDrawingPoint(point: DrawingAnchor, axes: DrawingAxes) {
  const { candles, slotWidth, plotHeight, minPrice, maxPrice } = axes;
  if (!candles.length) return { x: 0, y: 0 };
  let lo = 0, hi = candles.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (candles[mid].openTime <= point.time) lo = mid + 1;
    else hi = mid;
  }
  const index = Math.max(0, lo - 1);
  const bar = candles[index];
  const span = candles[index + 1] ? candles[index + 1].openTime - bar.openTime : interval(bar);
  const fraction = (point.time - bar.openTime) / Math.max(1, span);
  return { x: (index + 0.5 + fraction) * slotWidth, y: plotHeight * (maxPrice - point.price) / Math.max(1e-12, maxPrice - minPrice) };
}

export function readDrawingPoint(x: number, y: number, axes: DrawingAxes, snap: boolean): DrawingAnchor | null {
  const { candles, slotWidth, plotHeight, minPrice, maxPrice } = axes;
  if (!candles.length || slotWidth <= 0 || plotHeight <= 0) return null;
  const index = x / slotWidth - 0.5;
  const price = maxPrice - y / plotHeight * (maxPrice - minPrice);
  if (snap) {
    const bar = candles[Math.max(0, Math.min(candles.length - 1, Math.round(index)))];
    return { time: bar.openTime, price: [bar.open, bar.high, bar.low, bar.close].reduce((best, candidate) =>
      Math.abs(candidate - price) < Math.abs(best - price) ? candidate : best) };
  }
  const base = Math.max(0, Math.min(candles.length - 1, Math.floor(index)));
  const bar = candles[base];
  const step = candles[base + 1] ? candles[base + 1].openTime - bar.openTime : interval(bar);
  return { time: Math.round(bar.openTime + (index - base) * step), price };
}

/** The same scope governs the SVG, JSON, selection and both sides of each write.
 * Reject mixed batches atomically so an undo cannot partially restore a hidden edit. */
export function drawingAccess(drawings: readonly ManualDrawing[], symbol: string, tf: LiveTimeframe,
  allTf: boolean, cutoff: number | undefined, hasEvidence: boolean) {
  const eligible = (d: ManualDrawing) => hasEvidence && d.symbol === symbol && (d.timeframe === tf || allTf) &&
    (cutoff === undefined || d.points.every(p => p.time <= cutoff));
  const visible = drawings.filter(eligible);
  const clear = visible.filter(d => !d.locked).map(before => ({ before, after: null }));
  const allows = (changes?: readonly DrawingChange[]) => !!changes?.length &&
    changes.every(({before, after}) => !!(before || after) &&
      (!before || eligible(before)) && (!after || eligible(after)));
  return { visible, clear, eligible, allows };
}

export function visibleDrawings(drawings: readonly ManualDrawing[], symbol: string, tf: LiveTimeframe,
  allTf: boolean, cutoff?: number, hasEvidence = true) {
  return drawingAccess(drawings, symbol, tf, allTf, cutoff, hasEvidence).visible;
}

export function serializeDrawings(drawings: readonly ManualDrawing[], symbol: string) {
  return JSON.stringify({ format: 'ms-study-drawings', version: 1, symbol, drawings }, null, 2);
}

export function parseDrawings(json: string, symbol: string): ManualDrawing[] {
  if (json.length > 4_000_000) throw Error('Drawing file exceeds 4 MB.');
  const file = JSON.parse(json);
  if (file?.format !== 'ms-study-drawings' || file.version !== 1 || file.symbol !== symbol ||
      !Array.isArray(file.drawings) || file.drawings.length > 2000) throw Error('Choose a Study Desk drawing export for this symbol (up to 2,000 drawings).');
  const ids = new Set<string>();
  return file.drawings.map((item: ManualDrawing) => {
    if (!item || item.symbol !== symbol || !LIVE_TIMEFRAMES.includes(item.timeframe) ||
        typeof item.tool !== 'string' || !Object.hasOwn(DRAWING_TOOLS, item.tool) ||
        !Array.isArray(item.points) || item.points.length !== DRAWING_TOOLS[item.tool][1] ||
        item.points.some(p => !p || !Number.isSafeInteger(p.time) || !Number.isFinite(p.price)) ||
        typeof item.id !== 'string' || !item.id || item.id.length > 100 || ids.has(item.id) ||
        typeof item.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(item.color) ||
        !Number.isInteger(item.width) || item.width < 1 || item.width > 5 ||
        typeof item.locked !== 'boolean' || typeof item.dashed !== 'boolean' ||
        typeof item.text !== 'string' || item.text.length > 300)
      throw Error('Invalid drawing in file. The import was cancelled.');
    ids.add(item.id);
    return { id: item.id, symbol, timeframe: item.timeframe, tool: item.tool,
      points: item.points.map(p => ({ time: p.time, price: p.price })), text: item.text,
      color: item.color, width: item.width, dashed: item.dashed, locked: item.locked };
  });
}

export function reverseChanges(changes: readonly DrawingChange[]): DrawingChange[] {
  return changes.map(({ before, after }) => ({ before: after, after: before }));
}
