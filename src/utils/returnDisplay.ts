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

export function returnGroupStatus(group: CourseReturnGroup) {
  if (group.status !== 'tested') return group.status;
  const surviving = group.areas.filter(a => a.status !== 'historical');
  if (surviving.some(a => a.status === 'tested')) return 'tested';
  return surviving.length ? 'previous test retired · remaining areas untested' : 'previous test retired';
}

export function returnSummary(group: CourseReturnGroup, close?: number, latestShift?: number,
  visibleGroups: readonly CourseReturnGroup[] = [group]) {
  const distance = (a:CourseReturnArea) => close == null ? Infinity : Math.max(a.bottom-close, close-a.top,0);
  // The heading describes the latest shift. The closest surviving return
  // can belong to a different shift, including one in the opposite direction.
  const nearest = visibleGroups.filter(g => g.status !== 'historical' && g.sourceTf === group.sourceTf)
    .flatMap(g => g.areas.filter(a => a.status !== 'historical').map(area => ({owner:g,area})))
    .sort((a,b) => distance(a.area)-distance(b.area) || b.owner.revealTime-a.owner.revealTime)[0];
  const origin = nearest && nearest.owner.id !== group.id
    ? ' · from ' + nearest.owner.direction + ' shift ' + new Date(nearest.owner.revealTime).toISOString().slice(0,16).replace('T',' ') + ' UTC' : '';
  const title = group.status === 'pending' ? 'Return areas pending' : group.areas.some(a=>['C','D'].includes(a.sourcePointLabel)) ?
    'C/D handoff' : group.areas.length + (group.areas.length === 1 ? ' return area' : ' return areas');
  const flag = group.ambiguousAt != null ? ' · touch order uncertain' : '';
  const date = new Date(group.revealTime).toISOString().slice(0,16).replace('T',' ') + ' UTC';
  const prefix = group.revealTime < (latestShift ?? 0) ? 'Prior cycle · ' : '';
  const retired = group.areas.filter(area => area.status === 'historical').length;
  return prefix + group.direction + ' shift ' + date + ' · ' + title +
    (group.status === 'historical' ? ' · retired' : retired ? ' · ' + retired + ' retired' : '') +
    flag + (nearest && close != null ? ' · closest listed MSS return: ' + returnName(nearest.area) + ' ' +
    returnPrice(nearest.area) + ' · ' + nearest.area.status + origin : '');
}

export function returnExport(result: TimeframeStructureResult | null | undefined, cutoff: number, close?:number, history = false) {
  const groups = returnView(result,cutoff,history);
  const group = groups.at(-1);
  if (!group) return [];
  return ['Post-MSS study · ' + returnSummary(group,close,latestReturnShift(result,cutoff),groups),
    group.areas.map(a=>[returnName(a),returnPrice(a),a.status].join(' ')).join(' · ') || group.reason || 'Source evidence pending'];
}
