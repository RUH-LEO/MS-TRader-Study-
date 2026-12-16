import type { LiveCandle, TimeframeStructureResult } from '../types/liveMarking';
import { eligibleStudyPlanLines, parentRegimeStart } from './signalsAndOverlays';
import { passesManualStudyFloor, type manualStudyCandidates } from './manualStudyDisplay';
import { isCompleteStudyEvidenceBar } from './timeframeAggregator';

const when = (ms: number) => new Date(ms).toISOString().slice(0,16).replace('T',' ') + ' UTC';
const price = (x:number) => x.toLocaleString('en-US',{maximumSignificantDigits:10});

// Use the same cutoff and observed lifecycle as the selector. A zone may
// survive its one-time model, and a prior screen may have a different cutoff.
export function explainEmptySetup(structure:TimeframeStructureResult | undefined | null,
  candidates: ReturnType<typeof manualStudyCandidates>, last:LiveCandle | undefined, cutoff:number,
  boxInvalidation=true) {
  if (!last || !structure || !Number.isFinite(cutoff) || last.closeTime >= cutoff || !isCompleteStudyEvidenceBar(last)) return null;
  const regime = parentRegimeStart(structure,cutoff);
  const known = candidates.filter(({signal:s}) => s.timeframe===structure.timeframe &&
    (s.triggerConfirmedAt ?? s.time)<=cutoff && (s.resolvedAt == null || s.resolvedAt<=cutoff));
  const live = known.find(c=>c.isCurrent && passesManualStudyFloor(c.signal)) ?? known.find(c=>c.isCurrent);
  const recent = live ?? known[0];
  const s = recent?.signal;
  let reason = '';
  if (s && live) {
    if (!passesManualStudyFloor(s)) reason='Below the 0.5R display floor';
    else if (regime != null && s.time < regime) reason='Earlier structure · current sequence began '+when(regime);
    else if (structure.parentDirection !== 'neutral' &&
      s.direction !== (structure.parentDirection==='bullish'?'long':'short') &&
      !(s.time>(regime ?? -Infinity) && s.notes.includes('local'))) reason='Opposes current parent direction';
    else if (!eligibleStudyPlanLines(s).length) reason='Required entry or anchor evidence missing';
    else reason='Available for manual review';
  } else if (s) reason=(s.lifecycleReason || s.lifecycleState || 'History')+
    (s.resolvedAt != null?' · '+when(s.resolvedAt):'');
  const label = s ? s.model+' '+s.direction+' · '+when(s.triggerConfirmedAt ?? s.time)
    : 'No recorded model in the calculation window';
  const context:string[]=[];
  if (structure.history?.limited) context.push('Limited source history · calculations are provisional');
  const m=structure.pendingMss;
  if (m && m.firstCloseTime<=cutoff) context.push(m.direction+' shift pending · one of two consecutive closes beyond P2 '+price(m.price));
  const boxes = structure.boxes.filter(b=>b.scope==='parent' && b.status!=='historical' && b.revealTime<=cutoff &&
    (b.invalidatedAt==null || b.invalidatedAt>cutoff));
  const dist=(b:typeof boxes[number])=>Math.max(b.bottom-last.close,last.close-b.top,0);
  const nearest=boxes.sort((a,b)=>dist(a)-dist(b)||b.revealTime-a.revealTime)[0];
  if (nearest) {
    const b=nearest, name=b.kind==='BRK'?'breaker':b.kind;
    const desc = structure.history?.limited?'test history unverified'
      : b.revealTime===last.closeTime+1?'just revealed · no later closed candle yet'
      : b.touchedAt!=null && b.touchedAt<=cutoff?'first tested '+when(b.touchedAt)+' · a tested area alone cannot renew a trigger'
      : 'untested since '+when(b.revealTime);
    context.push('Parent '+name+' '+price(b.bottom)+'–'+price(b.top)+' · '+desc);
  }
  if (s?.lifecycleState==='stopped' && nearest && nearest.id===s.stopEvidence?.sourceId && nearest.status==='tested')
    context.push(boxInvalidation
      ? 'A stop counts on contact. The structural area can remain until a close beyond its far edge.'
      : 'A stop counts on contact. Zone invalidation is disabled in Study Rules.');
  return {label, reason, context, review:!!live};
}
