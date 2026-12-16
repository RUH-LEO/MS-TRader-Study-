import type { LiveCandle, StudyTradeSignal } from '../types/liveMarking';
import { eligibleStudyPlanLines, requiresStopReview, validatedStudyTp2 } from './signalsAndOverlays';

export interface HypotheticalScenarioBar {
  bar: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export function buildHypotheticalScenarioBars(
  waypoints: readonly { bar: number; price: number }[],
  avgBarSpan: number,
): HypotheticalScenarioBar[] {
  const safeSpan = Math.max(1e-6, avgBarSpan);
  const bars: HypotheticalScenarioBar[] = [];
  let open = waypoints[0].price;
  let segment = 1;
  for (let bar = 1; bar <= 10; bar++) {
    while (segment < waypoints.length - 1 && bar > waypoints[segment].bar) segment++;
    const previous = waypoints[segment - 1];
    const next = waypoints[segment];
    const fraction = (bar - previous.bar) / Math.max(1, next.bar - previous.bar);
    const progress = fraction * fraction * (3 - 2 * fraction);
    const baseClose = previous.price + (next.price - previous.price) * progress;
    // Slight deterministic counter-bar wiggle so hypothetical bars read as individual candlesticks, never a flat line
    const pullbackTick = bar % 3 === 0 ? -Math.sign(next.price - previous.price || 1) * safeSpan * 0.22 : 0;
    const minBody = Math.max(safeSpan * 0.14, Math.abs(next.price - previous.price) * 0.03);
    let close = baseClose + pullbackTick;
    if (bar === 10) {
      close = next.price;
    } else if (Math.abs(close - open) < minBody) {
      const dir = next.price >= open ? 1 : -1;
      close = open + dir * minBody;
    }
    const wickPad = Math.max(safeSpan * 0.28, Math.abs(close - open) * 0.35);
    const high = Math.max(open, close) + wickPad * (bar % 2 === 0 ? 1.05 : 0.72);
    const low = Math.min(open, close) - wickPad * (bar % 2 === 1 ? 1.05 : 0.72);
    bars.push({ bar, open, high, low, close });
    open = close;
  }
  return bars;
}

export function recentRange(candles: readonly LiveCandle[]) {
  const recent = candles.slice(-14);
  return Math.max(1e-6, recent.reduce((sum, c) => sum + (c.high - c.low), 0) / Math.max(1, recent.length));
}

/** The scenario is illustrative. Never redraw a past entry as a new trigger or
 * show a target path that violates the watch's stop, even on a synthetic wick. */
export function planScenario(plan: StudyTradeSignal, candles: readonly LiveCandle[]) {
  const paused = (reason: string) => ({ bars: [] as HypotheticalScenarioBar[], reason });
  if (plan.lifecycleState === 'waiting-next-open') return paused('Waiting for next open');
  if (plan.lifecycleState && plan.lifecycleState !== 'active') return paused('Watch no longer active');
  if (requiresStopReview(plan)) return paused('Stop unverified');
  if (!Number.isFinite(plan.tp1)) return paused(plan.tp1Label || 'TP1 pending');
  const completed = candles.filter(c => c.isClosed && !c.isPartial);
  const start = completed.at(-1)?.close;
  if (start == null || !Number.isFinite(start) || !Number.isFinite(plan.stopLoss) ||
      !eligibleStudyPlanLines(plan).some(x => x.key === 'tp1')) return paused('Incomplete study levels');
  const long = plan.direction === 'long';
  if (long ? start <= plan.stopLoss : start >= plan.stopLoss) return paused('Price at or past stop');
  if (long ? start >= plan.tp1 : start <= plan.tp1) return paused('Price already at or past TP1');
  const tp2 = validatedStudyTp2(plan);
  const points = [{ bar: 0, price: start }, { bar: tp2 === undefined ? 10 : 7, price: plan.tp1 }];
  if (tp2 !== undefined) points.push({ bar: 10, price: tp2 });
  const bars = buildHypotheticalScenarioBars(points, recentRange(completed));
  for (const bar of bars) {
    if (![bar.open, bar.high, bar.low, bar.close].every(Number.isFinite)) return paused('Incomplete study levels');
    if (long ? bar.low <= plan.stopLoss : bar.high >= plan.stopLoss) {
      const both = long ? bar.high >= plan.tp1 : bar.low <= plan.tp1;
      return paused(both ? 'Stop and target in one bar · order unknown' : 'Illustration would cross the stop');
    }
  }
  return { bars, reason: null };
}

export function stopSummary(plan: StudyTradeSignal) {
  const source = plan.stopEvidence;
  if (!source) return '';
  const utc = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  const distance = source.distance == null ? '' :
    ' · distance ' + source.distance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 9 });
  return [source.sourceTf, source.scope, source.sourceKind, utc(source.sourceTime)].join(' ') +
    ' · ' + source.statusAtTrigger + (source.touchedAt == null ? '' : ' ' + utc(source.touchedAt)) + distance;
}
