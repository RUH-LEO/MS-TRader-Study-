import type {
  AutoFib, LiveCandle, LiveTimeframe, StructureBoxZone, StructureEventMark, StructurePointMark,
} from '../types/liveMarking';

const retracementRatios = [0.236, 0.382, 0.5, 0.618, 0.786];
const extensionRatios = [1, 1.414, 1.618, 2];

export function fibLevels(anchors: AutoFib['anchors'], ratios: readonly number[]) {
  if (anchors.length !== 2 && anchors.length !== 3) return [];
  const leg = anchors[1].price - anchors[0].price;
  return ratios.map(ratio => ({
    ratio,
    price: anchors.length === 2 ? anchors[1].price - leg * ratio : anchors[2].price + leg * ratio,
  }));
}

export function fibConfluence(fibs: readonly AutoFib[], box: StructureBoxZone) {
  if (box.status !== 'active') return [];
  return fibs.filter(fib => !fib.historical && fib.status === 'confirmed')
    .flatMap(fib => fib.levels.filter(level => level.ratio !== 0.786 && level.price >= box.bottom && level.price <= box.top)
      .map(level => ({ fibId: fib.id, ratio: level.ratio, price: level.price })));
}

export function buildAutoFibs(
  candles: readonly LiveCandle[], points: readonly StructurePointMark[],
  events: readonly StructureEventMark[], sourceTf: LiveTimeframe,
  boxes: readonly StructureBoxZone[] = [],
): AutoFib[] {
  const parentFibs: AutoFib[] = [];
  const extensions: AutoFib[] = [];
  const triggers = events.filter(event => event.scope === 'parent' &&
    (event.kind === 'MSS' || event.rule.ruleId === 'L03-BOS-ROLL' && event.kind === 'BOS'));
  for (const [index, event] of triggers.entries()) {
    const trigger = candles[event.candleIdx];
    if (!trigger) continue;
    const endIdx = triggers[index + 1]?.candleIdx ?? candles.length;
    const up = event.direction === 'bullish';
    const originSide = up ? 'low' : 'high';
    const endSide = up ? 'high' : 'low';
    let startIdx: number | undefined;
    let end: StructurePointMark | undefined;
    if (event.kind === 'BOS') {
      const start = points.find(p => p.scope === 'parent' && p.pointKey === '2' && p.confirmIdx === event.candleIdx && p.direction === event.direction);
      if (!start) continue;
      startIdx = start.extremeIdx;
      end = points.find(p => p.scope === 'parent' && p.sequenceId === start.sequenceId && (p.pointKey === '3' || p.pointKey === '3?'));
    } else {
      startIdx = event.fibOriginIdx;
      end = points.find(p => p.scope === 'parent' && p.pointKey === '1' &&
        p.sequenceId === event.sequenceId && p.direction === event.direction && p.confirmIdx != null &&
        p.confirmIdx >= event.candleIdx && p.confirmIdx < endIdx);
    }
    if (startIdx == null || !candles[startIdx]) continue;
    let extremeIdx = end?.extremeIdx;
    if (extremeIdx == null) {
      // A discarded developing leg must not be reconstructed from unrelated future bars.
      if (endIdx < candles.length) continue;
      extremeIdx = event.kind === 'MSS' ? Math.min(event.candleIdx, startIdx + 1) : event.candleIdx;
      for (let i = extremeIdx + 1; i < endIdx; i++) {
        if (up ? candles[i].high >= candles[extremeIdx].high : candles[i].low <= candles[extremeIdx].low) extremeIdx = i;
      }
    }
    const a = candles[startIdx], b = candles[extremeIdx];
    const anchors = [{ time: a.openTime, price: a[originSide] }, { time: b.openTime, price: b[endSide] }];
    if (anchors[0].time > anchors[1].time || (up ? anchors[1].price <= anchors[0].price : anchors[1].price >= anchors[0].price)) continue;
    parentFibs.push({
      id: event.id + '-fib', kind: event.kind === 'MSS' ? 'FIB-02' : 'FIB-03', scope: 'parent',
      sourceTf, direction: event.direction, triggerTime: trigger.closeTime + 1,
      confirmedTime: event.fibOriginDeveloping ? null : end?.confirmTime ?? null,
      status: !event.fibOriginDeveloping && end?.status === 'confirmed' ? 'confirmed' : 'developing',
      historical: false, anchors, levels: fibLevels(anchors, retracementRatios),
    });
  }
  for (const fib of parentFibs.slice(0, -1)) fib.historical = true;
  const latestParentTriggerTime = parentFibs.at(-1)?.triggerTime ?? -Infinity;

  // Following the local close through C, the preceding parent P3, A and B are
  // three known anchors. An extension projects from B and is only a later target.
  for (const event of events.filter(e => e.kind === 'HANDOFF')) {
    const handoff = points.find(p => p.scope === 'local' && p.pointKey === '1' && p.confirmIdx === event.candleIdx);
    if (!handoff) continue;
    const match = (key: 'A' | 'B' | '3', scope: 'local' | 'parent') =>
      points.find(p => p.sequenceId === handoff.sequenceId && p.scope === scope && p.pointKey === key &&
        p.status === 'confirmed' && p.confirmIdx != null && p.confirmIdx <= event.candleIdx);
    const start = match('3', 'parent'), a = match('A','local'), b = match('B','local');
    if (!start || !a || !b || !(start.extremeIdx < a.extremeIdx && a.extremeIdx < b.extremeIdx)) continue;
    const up = event.direction === 'bullish';
    const anchors = [start, a, b].map((p, index) => ({
      time: p.extremeTime, price: candles[p.extremeIdx][(index === 1) === up ? 'high' : 'low'],
    }));
    const triggerTime = candles[event.candleIdx].closeTime + 1;
    const handoffBoxes = boxes.filter(box => box.scope === 'local' && box.revealIdx === event.candleIdx);
    const allHandoffBoxesHistorical = handoffBoxes.length > 0 && handoffBoxes.every(box => box.status === 'historical');
    extensions.push({
      id: event.id + '-extension', kind: 'FIB-06', sourceTf, scope: 'local', direction: event.direction,
      triggerTime, confirmedTime: triggerTime, status: 'confirmed',
      historical: triggerTime < latestParentTriggerTime || allHandoffBoxesHistorical,
      anchors, levels: fibLevels(anchors, extensionRatios),
    });
  }
  for (const ext of extensions.slice(0, -1)) ext.historical = true;
  return [...parentFibs, ...extensions];
}

export function selectFreshAutoFib(fibs: readonly AutoFib[], cutoff: number): AutoFib | undefined {
  const available = fibs.filter(fib => !fib.historical && fib.triggerTime <= cutoff &&
    (fib.confirmedTime == null || fib.confirmedTime <= cutoff));
  return available.reduce<AutoFib | undefined>((latest, fib) =>
    !latest || fib.triggerTime > latest.triggerTime ? fib : latest, undefined);
}
