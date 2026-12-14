import { LIVE_TIMEFRAMES } from '../types/liveMarking';
import type { LiveCandle, LiveTimeframe, StructurePointMark, StudyTradeSignal, TimeframeCapability, TimeframeStructureResult } from '../types/liveMarking';
import { assessStudyPlan, evaluateSignalLifecycle, isSignalCurrentLifecycleState } from './signalsAndOverlays';

const price = (value: number) => Number.isFinite(value) && value > 0 ? value : null;

export const MS_STUDY_MIN_TP1_R = 0.5;

/** Presentation only: keep unknown next-open/targets as pending, with no fabricated R. */
export function passesManualStudyFloor(signal: StudyTradeSignal): boolean {
  if (signal.lifecycleState === 'waiting-next-open') return true;
  const entry = price(signal.entryPrice), sl = price(signal.stopLoss), tp1 = price(signal.tp1);
  if (entry == null || sl == null || tp1 == null) return true;
  const direction = signal.direction === 'long' ? 1 : -1;
  const risk = direction * (entry - sl), reward = direction * (tp1 - entry);
  return risk > 0 && reward > 0 && reward / risk >= MS_STUDY_MIN_TP1_R - 1e-10;
}

export function manualStudyCandidates(
  signals: readonly StudyTradeSignal[], candles: readonly LiveCandle[], timeframe: LiveTimeframe, cutoff: number,
) {
  const candidates = signals.filter(signal => {
    const knownAt = signal.triggerConfirmedAt ?? signal.time;
    // Feed closeTime is inclusive; a contiguous next open is known at the boundary, not from its later OHLC.
    const waiting = signal.entryTiming === 'next-open' && signal.triggerConfirmedAt != null && knownAt - 1 <= cutoff;
    return signal.timeframe === timeframe && (knownAt <= cutoff || waiting) && (signal.time <= cutoff || waiting);
  }).map(signal => {
    const lifecycle = signal.lifecycleState && !isSignalCurrentLifecycleState(signal.lifecycleState) &&
      signal.resolvedAt != null && signal.resolvedAt <= cutoff
      ? {state:signal.lifecycleState,reason:signal.lifecycleReason,resolvedAt:signal.resolvedAt,
          resolvedCandleTime:signal.resolvedCandleTime,expectedNextOpenTime:signal.expectedNextOpenTime,ambiguousOrderReason:signal.ambiguousOrderReason}
      : evaluateSignalLifecycle(signal,candles,cutoff);
    const isCurrent = isSignalCurrentLifecycleState(lifecycle.state);
    const entry = lifecycle.state === 'waiting-next-open' ||
      (lifecycle.state === 'blocked' && lifecycle.expectedNextOpenTime != null) || signal.time > cutoff ? null : price(signal.entryPrice);
    const stop = price(signal.stopLoss), tp1 = price(signal.tp1), tp2 = price(signal.tp2);
    const sign = signal.direction === 'long' ? 1 : -1;
    const geometry = assessStudyPlan(signal.direction,entry ?? NaN,stop ?? NaN,tp1 ?? NaN);
    const rr = (target: number | null) => entry != null && stop != null && target != null &&
      (entry-stop)*sign>0 && (target-entry)*sign>0 ? (target-entry)/(entry-stop) : null;
    const orderedTp2 = tp1 != null && tp2 != null && (tp2-tp1)*sign >= 0;
    const rows = [
      {label:'Entry',price:entry,ratio:null,note:lifecycle.state === 'waiting-next-open' ? 'Next open pending' : 'Pending'},
      {label:'SL',price:stop,ratio:null,note:'Pending anchor'},
      {label:'TP1',price:tp1,ratio:rr(tp1),note:'Pending anchor'},
      {label:'TP2',price:orderedTp2 ? tp2 : null,ratio:orderedTp2 ? rr(tp2) : null,note:tp2 != null ? 'Check target evidence' : 'Pending / not defined'},
    ] as const;
    const observed = {...signal,entryPrice:entry ?? NaN,lifecycleState:lifecycle.state,lifecycleReason:lifecycle.reason,
      resolvedAt:lifecycle.resolvedAt,resolvedCandleTime:lifecycle.resolvedCandleTime,expectedNextOpenTime:lifecycle.expectedNextOpenTime,ambiguousOrderReason:lifecycle.ambiguousOrderReason};
    return {signal:observed,isCurrent,rows,geometry};
  });
  return candidates.filter(candidate => passesManualStudyFloor(candidate.signal)).sort((a,b) => Number(b.isCurrent)-Number(a.isCurrent) ||
    (b.signal.triggerConfirmedAt ?? b.signal.time) - (a.signal.triggerConfirmedAt ?? a.signal.time));
}

/** Source records are reused as-is across charts; no new model confirmation is inferred from alignment alone. */
export function manualStudyStructureLinks(
  timeframe: LiveTimeframe, structures: Partial<Record<LiveTimeframe, TimeframeStructureResult>>,
  capabilities: Partial<Record<LiveTimeframe, TimeframeCapability>>, cutoff: number,
  direction?: 'bullish' | 'bearish' | 'neutral',
) {
  const index = LIVE_TIMEFRAMES.indexOf(timeframe);
  return LIVE_TIMEFRAMES.filter(tf => tf !== timeframe).map(tf => {
    const structure = structures[tf];
    const role = LIVE_TIMEFRAMES.indexOf(tf) > index ? 'Top-down' : 'Bottom-up';
    const closedKnown = structure?.lastClosedTime != null && structure.lastClosedTime <= cutoff;
    const active = closedKnown
      ? [structure.activeParentP1,structure.activeParentP2,structure.activeParentP3]
          .map((level,i)=> level == null ? undefined : structure.points.reduce<StructurePointMark | undefined>((latest,point)=>
            point.sourceTf === tf && point.scope === 'parent' && point.pointKey === String(i+1) &&
            point.direction === structure.parentDirection && point.price === level && point.confirmTime != null &&
            point.confirmTime <= cutoff && point.extremeTime <= cutoff && (!latest || point.confirmTime >= latest.confirmTime!)
            ? point : latest, undefined))
          .filter((point): point is StructurePointMark => point != null)
      : [];
    const p2 = active.find(p=>p.pointKey === '2');
    const status = capabilities[tf]?.mode === 'unavailable' ? 'Unavailable' :
      !structure || structure.closedCandleCount === 0 ? 'Not loaded' :
      !closedKnown ? 'No comparable snapshot at this cutoff' :
      !p2 || structure.parentDirection === 'neutral' ? 'Structure pending' :
      direction == null || direction === 'neutral' ? 'Structure available' :
      structure.parentDirection === direction ? 'Aligned structure' : 'Conflicting structure';
    return {tf,role,status,points:capabilities[tf]?.mode === 'unavailable' ? [] : active,lastClosed:closedKnown ? structure.lastClosedTime : null};
  });
}
