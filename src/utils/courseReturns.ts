import type {
  CourseReturnArea, CourseReturnGroup, LiveCandle, StructurePointMark,
} from '../types/liveMarking';
import { areContiguousStudyEvidenceBars, isCompleteStudyEvidenceBar } from './timeframeAggregator';

function stop(area: CourseReturnArea, bar: LiveCandle, i: number, reason: string) {
  if (area.status === 'historical') return;
  area.status = 'historical';
  area.endTime = bar.openTime;
  area.endIdx = i;
  area.invalidatedAt = bar.closeTime + 1;
  area.invalidationCandle = { ...bar, role: reason };
  area.invalidationReason = reason;
}

/**
 * Replay only evidence after the reveal close. A parent 3 is emitted by the
 * engine only after that sequence's 1 and protected 2 have both confirmed.
 * The ordinary structure boxes and the signal engine never consume this state.
 */
export function updateCourseReturns(
  groups: CourseReturnGroup[],
  candles: readonly LiveCandle[],
  points: readonly StructurePointMark[],
  boxInvalidation: boolean,
) {
  const confirmations = new Map<number, StructurePointMark[]>();
  for (const point of points) {
    if (point.scope === 'parent' && point.pointKey === '3' && point.status === 'confirmed' &&
        point.confirmIdx != null && point.confirmTime != null) {
      const simultaneous = confirmations.get(point.confirmIdx);
      if (simultaneous) simultaneous.push(point);
      else confirmations.set(point.confirmIdx, [point]);
    }
  }
  for (const group of groups) {
    if (!group.areas.length) continue;
    const ordinary = group.status !== 'handoff';
    const bullish = group.direction === 'bullish';
    let uninterrupted = true;
    for (let i = group.revealIdx + 1; i < candles.length; i++) {
      const bar = candles[i], prior = candles[i - 1];
      const contiguous = areContiguousStudyEvidenceBars(prior, bar);
      if (!contiguous) uninterrupted = false;
      if (!isCompleteStudyEvidenceBar(bar)) continue;
      const time = bar.closeTime + 1;
      for (const area of group.areas) {
        if (area.status === 'historical') continue;
        // Record overlap first, even if the close also invalidates this area.
        if (area.touchedAt == null && bar.low <= area.top && bar.high >= area.bottom) {
          area.status = 'tested';
          area.touchedAt = time;
          area.touchCandle = { ...bar, role: 'First return after the shift' };
          group.firstTouchAt ??= time;
          if (ordinary) group.status = 'tested';
        }
        const beyond = (close: number) => bullish ? close < area.bottom : close > area.top;
        if (!boxInvalidation || !beyond(bar.close)) continue;
        const double = area.kind === 'DBL';
        if (double && (i === group.revealIdx + 1 || !contiguous || !beyond(prior.close))) continue;
        const count = double ? 'Two consecutive closes' : 'One close';
        stop(area, bar, i, `${count} strictly ${bullish ? 'below' : 'above'} the return area's far edge [Study setting]`);
      }

      const p3 = confirmations.get(i)?.find(point => point.sourceTf === group.sourceTf &&
        point.sequenceId > group.sourceSequenceId && point.confirmTime === time);
      if (ordinary && !group.replacementPointId && p3) {
        group.replacementPointId = p3.id;
        if (group.firstTouchAt === time) {
          group.ambiguousAt = time;
          group.reason = 'First touch and replacement P3 share a candle. Their order is uncertain.';
        } else if (group.firstTouchAt == null && !uninterrupted) {
          group.reason = 'Missing candles prevent verification of an untouched group at replacement.';
        } else if (group.firstTouchAt == null) {
          group.expiredAt = time;
          group.reason = 'Untouched when the replacement parent 1–2–3 confirmed (Follow-up 02).';
          for (const area of group.areas) stop(area, bar, i, group.reason);
        }
      }
      if (group.areas.every(a => a.status === 'historical')) {
        group.status = 'historical';
        break;
      }
    }
  }
}
