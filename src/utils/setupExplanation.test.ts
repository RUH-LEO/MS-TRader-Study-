import test from 'node:test';
import assert from 'node:assert/strict';
import type { LiveCandle, StudyTradeSignal, TimeframeStructureResult } from '../types/liveMarking';
import { explainEmptySetup } from './setupExplanation';
import { evaluateMotherCandleStep, evaluateTimeframeStructure } from './structureEngine';
import { studyPlanContext } from './signalsAndOverlays';
import { manualStudyCandidates } from './manualStudyDisplay';

const cutoff = Date.UTC(2026,11,16,21,34);
const minute = 60_000;
const last:LiveCandle = {openTime:cutoff-minute,closeTime:cutoff-1,open:104,high:106,low:98,
  close:103,trades:1,volume:2,isClosed:true};
const structure = evaluateTimeframeStructure([last],'1m');
const area = {id:'one',scope:'parent',kind:'QML',status:'tested',bottom:98,top:107,
  revealTime:cutoff-7*minute, touchedAt:cutoff-6*minute} as TimeframeStructureResult['boxes'][number];
const signal = {model:'M2',direction:'long',timeframe:'1m',time:cutoff-6*minute,
  triggerConfirmedAt:cutoff-6*minute,entryPrice:108,stopLoss:98,stopEvidence:{sourceId:area.id},
  tp1:NaN,tp1Label:'TP1 pending · P3 confirmation required',lifecycleState:'stopped',
  lifecycleReason:'Stopped',resolvedAt:cutoff-4*minute} as StudyTradeSignal;

test('a stopped setup explains a surviving tested zone and preserves what was known at trigger time',()=>{
  const candidates = manualStudyCandidates([signal],[last],'1m',cutoff,true);
  const x = explainEmptySetup({...structure,boxes:[area]},candidates,last,cutoff)!;
  assert.match(x.label,/M2 long.*21:28/);
  assert.match(x.reason,/Stopped.*21:30/);
  assert.match(x.context.join(' '),/stop counts on contact/);
  assert.equal(candidates[0].rows[2].note,'P3 unconfirmed at trigger');
  assert.equal(explainEmptySetup(structure,candidates,{...last,isClosed:false},cutoff),null);
  const limited={...structure,boxes:[area],history:{limited:true} as TimeframeStructureResult['history']};
  const notes=explainEmptySetup(limited,candidates,last,cutoff,false)!.context.join(' ');
  assert.match(notes,/test history unverified.*invalidation is disabled/);
  assert.doesNotMatch(notes,/first tested|until a close/);
  const rewound=explainEmptySetup(structure,candidates,{...last,closeTime:cutoff-10*minute-1},cutoff-10*minute)!;
  assert.doesNotMatch(rewound.label,/M2/);
});

test('fresh areas, unconfirmed shifts and a study below the display floor are independent reasons',()=>{
  const candidates=manualStudyCandidates([signal],[last],'1m',cutoff,true);
  const hidden={...candidates[0],isCurrent:true,signal:{...candidates[0].signal,lifecycleState:'active' as const,tp1:110,resolvedAt:undefined}};
  const x=explainEmptySetup({...structure,boxes:[{...area,revealTime:cutoff,status:'active',touchedAt:undefined}],
    pendingMss:{firstCloseTime:cutoff,price:101,direction:'bearish'} as TimeframeStructureResult['pendingMss']},
    [hidden],last,cutoff)!;
  assert.match(x.reason,/0.5R/);
  assert.match(x.context.join(' '),/one of two.*just revealed/);
  const shift = {kind:'MSS',scope:'parent',confirmationTime:cutoff-minute} as TimeframeStructureResult['events'][number];
  const older=explainEmptySetup({...structure,events:[shift]},[{...hidden,signal:{...hidden.signal,tp1:128}}],last,cutoff)!;
  assert.match(older.reason,/Earlier structure/);
});

test('an intrabar wick is distinct from a wrong-side body close on the mother candle',()=>{
  const mother={...last,open:105,high:110,low:98,close:100};
  assert.equal(evaluateMotherCandleStep(mother,{...last,high:113,close:104},'bullish').status,'unresolved');
  assert.equal(evaluateMotherCandleStep(mother,{...last,high:113,close:111},'bullish').status,'cancelled');
  assert.equal(evaluateMotherCandleStep({...mother,open:100,close:105},{...last,low:97,close:101},'bearish').status,'unresolved');
  assert.equal(evaluateMotherCandleStep({...mother,open:100,close:105},{...last,low:96,close:97},'bearish').status,'cancelled');
});

test('M5 confirmation cannot complete a 15m shift or turn the higher P2 into a reversal',()=>{
  const event={scope:'parent',kind:'MSS',sourceTf:'5m',time:cutoff-5*minute,
    confirmationTime:cutoff,direction:'bullish'} as TimeframeStructureResult['events'][number];
  const m5={...structure,timeframe:'5m' as const,events:[event]};
  const m15={...structure,timeframe:'15m' as const,activeParentP2:105,
    events:[{...event,sourceTf:'15m' as const,kind:'FAILED_MSS' as const}]};
  const snapshot=structuredClone(m15);
  const context=studyPlanContext(signal,{'5m':m5,'15m':m15},{cutoff});
  assert.deepEqual(context.confirmations.map(c=>c.status),['MSS','confirmation pending']);
  assert.deepEqual(m15,snapshot);
});
