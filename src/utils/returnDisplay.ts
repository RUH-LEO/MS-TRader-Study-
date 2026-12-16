import type { CourseReturnArea, CourseReturnGroup, TimeframeStructureResult } from '../types/liveMarking';

export function returnName(area: CourseReturnArea) {
  const name = area.kind === 'DBL' ? area.direction === 'bullish' ? 'Double top' : 'Double bottom'
    : area.kind === 'BRK' ? 'Breaker' : 'QML';
  return area.sourcePointLabel + ' ' + name + (area.bottom === area.top ? ' level' : '');
}

export const returnPrice = (area: CourseReturnArea) => {
  const number = (v:number) => v.toLocaleString('en-US', {maximumFractionDigits: 10});
  return area.bottom === area.top ? number(area.bottom) : number(area.bottom) + '–' + number(area.top);
};

export function returnView(result: TimeframeStructureResult | null | undefined, cutoff: number, history: boolean) {
  return (result?.courseReturnGroups ?? []).filter(group =>
    group.sourceTf === result?.timeframe && group.revealTime <= cutoff &&
    (history || group.status !== 'historical')
  ).map(group => ({...group, areas: group.areas.filter(area => area.revealTime <= cutoff &&
    (history || area.status !== 'historical'))})).filter(g => g.areas.length || g.status === 'pending');
}

// Find the last shift independently of the history toggle, so a surviving
// older group stays dated even when the most recent group has retired.
export function latestReturnShift(result: TimeframeStructureResult | null | undefined, cutoff: number) {
  return result?.courseReturnGroups?.filter(g => g.sourceTf === result.timeframe && g.revealTime <= cutoff).at(-1)?.revealTime;
}

export function returnSummary(group: CourseReturnGroup, close?: number, latestShift?: number) {
  const distance = (a:CourseReturnArea) => close == null ? Infinity : Math.max(a.bottom-close, close-a.top,0);
  const nearest = group.areas.filter(a => a.status !== 'historical').sort((a,b) => distance(a)-distance(b))[0];
  const title = group.status === 'pending' ? 'Return areas pending' : group.areas.some(a=>['C','D'].includes(a.sourcePointLabel)) ?
    'C/D handoff' : group.areas.length + (group.areas.length === 1 ? ' return area' : ' return areas');
  const flag = group.ambiguousAt != null ? ' · touch order uncertain' : '';
  const date = new Date(group.revealTime).toISOString().slice(0,16).replace('T',' ') + ' UTC';
  const prefix = group.revealTime < (latestShift ?? 0) ? 'Prior cycle · ' : '';
  const retired = group.areas.filter(area => area.status === 'historical').length;
  return prefix + group.direction + ' shift ' + date + ' · ' + title +
    (group.status === 'historical' ? ' · retired' : retired ? ' · ' + retired + ' retired' : '') +
    (nearest && close != null ? ' · nearest to last close ' + returnName(nearest) + ' ' +
    returnPrice(nearest) + ' · ' + nearest.status : '') + flag;
}

export function returnExport(result: TimeframeStructureResult | null | undefined, cutoff: number, close?:number, history = false) {
  const group = returnView(result,cutoff,history).at(-1);
  if (!group) return [];
  return ['Post-MSS study · ' + returnSummary(group,close,latestReturnShift(result,cutoff)),
    group.areas.map(a=>[returnName(a),returnPrice(a),a.status].join(' ')).join(' · ') || group.reason || 'Source evidence pending'];
}
