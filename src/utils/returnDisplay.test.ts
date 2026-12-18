import test from 'node:test';
import assert from 'node:assert/strict';
import type { CourseReturnArea, CourseReturnGroup, TimeframeStructureResult } from '../types/liveMarking';
import { returnExport, returnGroupStatus, returnSummary, returnView } from './returnDisplay';

const early = Date.UTC(2026, 9, 30, 4);
const shift = Date.UTC(2026, 10, 9, 4);
const expiry = Date.UTC(2026, 10, 11);
function group(id: string, revealTime: number, retired: boolean): CourseReturnGroup {
  const areas = [['BRK','P2'],['QML','P1'],['DBL','P3']].map(([kind,sourcePointLabel], i) => ({
    id: id + '-' + kind, sourceTf:'4h', kind, sourcePointLabel, revealTime,
    status: retired ? 'historical' : 'active', invalidatedAt:retired ? expiry : undefined,
    bottom:100+i,top:101+i, direction:'bullish',endTime:retired ? expiry-14400000 : null,
  })) as CourseReturnArea[];
  return {id, sourceTf:'4h', scope:'parent', revealIdx:5, direction:'bearish', sourceSequenceId:1, mssEventId:id,
    revealTime, status:retired ? 'historical' : 'active', expiredAt:retired ? expiry : undefined, areas};
}
const old = group('older',early,false);
const retired = group('recent',shift,true);
const structure = {timeframe:'4h',courseReturnGroups:[old,retired]} as TimeframeStructureResult;

test('Full research and compact exports use exactly the same return group as the selected history layer',()=>{
  for (const history of [true,false]) {
    const visible = returnView(structure,expiry,history).at(-1)!;
    const [summary,areas] = returnExport(structure,expiry,98,history);
    assert.equal(summary,'Post-MSS study · '+returnSummary(visible,98,shift,returnView(structure,expiry,history)));
    assert.equal(visible.id,history ? 'recent':'older');
    assert.equal(areas.includes('historical'),history);
    assert.equal(summary.includes('Prior cycle'),!history);
  }
  assert.equal(returnExport({...structure,courseReturnGroups:[retired]},expiry,98,false).length,0);
  assert.match(returnExport({...structure,courseReturnGroups:[retired]},expiry,98,true)[0],/retired/);
});

test('a later shift cannot label an earlier return as a prior cycle before its reveal',()=>{
  const [summary] = returnExport(structure,shift-1,98,true);
  assert.doesNotMatch(summary,/Prior cycle/);
  assert.match(summary,/2026-10-30/);
});

test('the chart and PNG distinguish partial retirement from three active areas',()=>{
  const partial = group('partial',shift,false);
  Object.assign(partial.areas[1],{status:'historical',invalidatedAt:expiry});
  const result = {...structure,courseReturnGroups:[partial]};
  const shown=returnExport(result,expiry,98,true);
  assert.match(shown[0],/3 return areas.*1 retired/);
  assert.match(shown[1],/P1 QML 101–102 historical/);
  assert.match(returnExport(result,expiry,98,false)[0],/2 return areas/);
  assert.doesNotMatch(returnExport(result,expiry,98,false)[1],/P1 QML/);
});

test('nearest return across groups identifies the earlier shift and ignores retired tests',()=>{
  const current=group('new',shift,false);
  for (const a of current.areas) { a.bottom+=25; a.top+=25; }
  const result={...structure,courseReturnGroups:[old,current]};
  assert.match(returnExport(result,expiry,100.5)[0],/closest listed MSS return: P2 Breaker 100–101.*from bearish shift 2026-10-30/);
  assert.match(returnExport(result,expiry,125.5)[0],/closest listed MSS return: P2 Breaker 125–126/);
  assert.doesNotMatch(returnExport(result,expiry,125.5)[0],/from bearish/);
  current.status='tested';
  current.areas[0].status='historical';
  assert.match(returnGroupStatus(current),/remaining areas untested/);
  assert.doesNotMatch(returnExport(result,expiry,125.5,true)[0],/closest listed MSS return: P2 Breaker 125/);
});
