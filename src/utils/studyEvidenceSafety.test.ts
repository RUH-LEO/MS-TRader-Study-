import test from 'node:test';
import assert from 'node:assert/strict';
import type { LiveCandle, StructureBoxZone, StructurePointMark, StudyTradeSignal } from '../types/liveMarking';
import { eligibleStudyPlanLines, evaluateSbtStudySignals, evaluateSignalLifecycle, selectFreshStudyPlan } from './signalsAndOverlays';
import { evaluateTimeframeStructure, DEFAULT_LIVE_STUDY_SETTINGS } from './structureEngine';
import { aggregateCandlesUtc, mergeCandlesByOpenTime, isCompleteStudyEvidenceBar } from './timeframeAggregator';
import { manualStudyCandidates, replayEntrySeries, replayEvidenceBars } from './manualStudyDisplay';

const tf = '15m', step = 900000;
const bar = (i:number, open:number, high:number, low:number, close:number):LiveCandle => ({
  openTime:i*step, closeTime:(i+1)*step-1, open, high, low, close, trades:0, volume:0, isClosed:true,
});
const rule = {ruleId:'L04',lecture:'L04',summary:'Fixture',kind:'teacher-rule'} as const;

test('M2 fixes the target and M3 keeps the exact reference pending across all next opens', () => {
  for (const model of ['M2','M3'] as const) for (const bearish of [false,true]) {
    const m3 = model === 'M3';
    const direction: 'bearish' | 'bullish' = bearish ? 'bearish' : 'bullish';
    const px = (value:number) => bearish ? 220 - value : value;
    const flip = (c:LiveCandle):LiveCandle => ({...c,open:px(c.open),close:px(c.close),
      high:px(bearish ? c.low : c.high),low:px(bearish ? c.high : c.low)});
    const bars = [bar(0,100,103,98,101),bar(1,106,m3?106:108,100,102),bar(2,110,120,109,115),
      bar(3,115,117,m3?107.5:108,110),bar(4,110,111,105,108)].map(flip);
    const revealIdx=m3?3:2, sourceIdx=m3?1:0;
    const box:StructureBoxZone={id:'qml',kind:'QML',scope:'parent',sourceTf:tf,direction,sourcePointLabel:'1',
      sourceCandleTime:bars[sourceIdx].openTime,sourceCandleIdx:sourceIdx,revealTime:bars[revealIdx].closeTime+1,revealIdx,
      bottom:Math.min(px(100),px(107)),top:Math.max(px(100),px(107)),endTime:null,endIdx:null,status:'active',rule,evidence:[]};
    const point=(idx:number,confirmIdx:number,key:'1'|'3',price:number):StructurePointMark=>({id:'p'+key,
      scope:'parent',sourceTf:tf,direction,sequenceId:1,pointKey:key,label:key,price:px(price),extremeTime:bars[idx].openTime,
      extremeIdx:idx,confirmTime:bars[confirmIdx].closeTime+1,confirmIdx,status:'confirmed',rule,evidence:[]});
    const structure={...evaluateTimeframeStructure([],tf),parentDirection:direction,
      points:[point(sourceIdx,2,'1',100),point(2,3,'3',120)],boxes:[box]};
    if (!m3) {
      const probe = (candles:LiveCandle[]) => evaluateSbtStudySignals({primaryTf:tf,candles,
        structuresByTf:{[tf]:structure},settings:DEFAULT_LIVE_STUDY_SETTINGS}).find(p=>p.model==='M2');
      const sourceOnly = [flip(bar(0,103,107,98,101)),flip(bar(1,101,106,99,104)),...bars.slice(2)];
      assert.equal(probe(sourceOnly),undefined,'the P1 source cannot itself supply the FTR');
      const wickOnly = [bars[0],flip(bar(1,111,113,106,109)),...bars.slice(2)];
      assert.equal(probe(wickOnly),undefined,'a wick crossing Area 1 is not a pre-break FTR body');
      const boundaryBody = [bars[0],flip(bar(1,111,113,106,107)),...bars.slice(2)];
      assert.equal(probe(boundaryBody)?.evidence.find(e=>e.role==='Pre-break opposite candle')?.openTime,
        bars[1].openTime,'the body touching the Area 1 edge counts');
      const laterWick = [bars[0],bars[1],flip(bar(2,111,113,106,109)),
        flip(bar(3,110,120,109,115)),flip(bar(4,115,117,108,110)),flip(bar(5,110,111,105,108))];
      const shifted = {...structure, points:[point(0,3,'1',100),point(3,4,'3',120)],
        boxes:[{...box,revealIdx:3,revealTime:4*step}]};
      const preserved = evaluateSbtStudySignals({primaryTf:tf,candles:laterWick,
        structuresByTf:{[tf]:shifted},settings:DEFAULT_LIVE_STUDY_SETTINGS}).find(p=>p.model==='M2');
      assert.equal(preserved?.evidence.find(e=>e.role==='Pre-break opposite candle')?.openTime,
        bars[1].openTime,'a later wick-only candle must not replace the earlier valid body');
      const partialOverlap = [bars[0],flip(bar(1,101,102,96,98)),...bars.slice(2)];
      const signal = probe(partialOverlap)!;
      assert.equal(signal.evidence.find(e=>e.role==='Pre-break opposite candle')?.openTime,bars[1].openTime);
      assert.equal(signal.lifecycleState,'waiting-next-open','L07 permits an overlapping opposite candle');
      const failed = [...bars.slice(0,3),flip(bar(3,110,111,97,98)),bars[4]];
      assert.equal(probe(failed),undefined,'a close through the area cancels this FTR');
      // The target is known when FTR retests. It may be reached on that
      // candle, but the next-open model cannot have entered yet.
      const early = [...bars.slice(0,4),flip(bar(4,110,116,105,108))];
      const next = flip(bar(5,112,113,111,112.5));
      for (const candles of [early,[...early,next],[...early,next,flip(bar(6,112,113,89,91))],
        [...early,flip(bar(5,116,117,115,116.5))]]) {
        const cutoff=candles.at(-1)!.closeTime;
        const spent=probe(candles)!;
        assert.equal(spent.tp1ConfirmedAt,early[4].openTime);
        assert.equal(spent.lifecycleState,'spent');
        assert.equal(spent.planStatus,'watch','a hypothetical later open cannot invalidate an already-retired setup');
        assert.equal(spent.planReason,spent.lifecycleReason);
        assert.equal(spent.resolvedAt,early[4].closeTime+1);
        assert.match(spent.lifecycleReason ?? '',/TP1 reached on the retest before the scheduled entry/);
        assert.equal(Number.isNaN(spent.entryPrice),true);
        assert.deepEqual(eligibleStudyPlanLines(spent),[]);
        assert.equal(selectFreshStudyPlan([spent],candles,cutoff),undefined);
        const [history]=manualStudyCandidates([spent],candles,tf,cutoff);
        assert.equal(history.isCurrent,false);
        assert.equal(history.rows[0].note,'No entry');
        assert.equal(history.rows[2].ratio,null);
      }
      const spent=probe([...early,next])!;
      assert.equal(manualStudyCandidates([spent],early.slice(0,4),tf,early[4].closeTime-1).length,0);
      assert.notEqual(evaluateSignalLifecycle(spent,[...early.slice(0,4),{...early[4],isClosed:false}],early[4].closeTime).state,'spent');
      assert.notEqual(evaluateSignalLifecycle({...spent,tp1ConfirmedAt:early[4].closeTime+1},early,early[4].closeTime).state,'spent',
        'Do not retroactively label a target first confirmed at this retest close.');
      assert.notEqual(evaluateSignalLifecycle(spent,[...early,{...early[4],hasConflict:true}],early[4].closeTime).state,'spent');

    }
    for (const open of [undefined,112,115,116]) {
      const candles=open==null?bars:[...bars,flip(bar(5,open,open+1,open,open+0.5))];
      const cutoff=candles.at(-1)!.closeTime;
      const plan=evaluateSbtStudySignals({primaryTf:tf,candles,structuresByTf:{[tf]:structure},
        settings:DEFAULT_LIVE_STUDY_SETTINGS}).find(p=>p.model===model)!;
      const spent=!m3 && open!=null && open>=115;
      assert.equal(plan.tp1,m3?NaN:px(115));
      if (m3) assert.match(plan.tp1Label,/pending.*Area 3/);
      assert.equal(plan.lifecycleState,open==null?'waiting-next-open':spent?'spent':'active');
      assert.equal(Boolean(selectFreshStudyPlan([plan],candles,cutoff)),!spent);
      if(spent) {
        assert.deepEqual(eligibleStudyPlanLines(plan),[]);
        const [candidate]=manualStudyCandidates([plan],candles,tf,cutoff);
        assert.equal(candidate.rows[0].note,'No entry');
        assert.equal(candidate.rows[2].ratio,null);
      }
    }
  }
});

const touch = {id:'touch',model:'M1',timeframe:tf,entryTiming:'touch',time:0,direction:'long',
  entryPrice:100,stopLoss:95,tp1:110,tp2:NaN,planStatus:'watch',notes:'',rule} as StudyTradeSignal;

test('a disputed close has no order-dependent entry or stop and stays out of replay structure and aggregation', () => {
  const clean=bar(0,100,104,98,103);
  const variants=[clean,{...clean,low:94}];
  for (const rows of [variants,[...variants].reverse()]) {
    const merged=mergeCandlesByOpenTime([],rows,step);
    const [barWithConflict]=merged;
    assert.equal(barWithConflict.hasConflict,true);
    assert.equal(isCompleteStudyEvidenceBar(barWithConflict),false);
    assert.equal(mergeCandlesByOpenTime(merged,[clean],step)[0].hasConflict,true);
    const closed=replayEvidenceBars(merged,step-1);
    assert.deepEqual(closed,[]);
    const observation=replayEntrySeries(merged,closed,step-1,false);
    assert.equal(observation[0].hasConflict,true);
    assert.equal(evaluateSignalLifecycle(touch,observation,step).state,'blocked');
    assert.equal(aggregateCandlesUtc([...merged,bar(1,103,104,102,103)],'30m','15m',step*2)[0].isClosed,false);
  }
  assert.equal(mergeCandlesByOpenTime([clean],[clean],step)[0].isClosed,true);
  const later=mergeCandlesByOpenTime([clean],[bar(1,103,111,98,108),bar(1,103,105,94,101)],step*2);
  assert.equal(evaluateSignalLifecycle(touch,later,step*2).state,'data-gap-unverified');
});

test('same-bar touch from beyond SL is unscored, while an ordinary proved touch/stop remains stopped', () => {
  assert.equal(evaluateSignalLifecycle(touch,[bar(0,92,104,91,103)],step).state,'ambiguous');
  const short={...touch,direction:'short',stopLoss:105,tp1:90} as StudyTradeSignal;
  assert.equal(evaluateSignalLifecycle(short,[bar(0,108,109,96,98)],step).state,'ambiguous');
  assert.equal(evaluateSignalLifecycle(touch,[bar(0,104,105,94,103)],step).state,'stopped');
});

test('blocked touch history keeps the planned SL/TP but displays no entry, ratio or chart ladder', () => {
  const noTouch=bar(0,104,109,102,105);
  const [candidate]=manualStudyCandidates([touch],[noTouch],tf,step);
  assert.equal(candidate.signal.lifecycleState,'blocked');
  assert.equal(candidate.rows[0].price,null);
  assert.equal(candidate.rows[0].note,'No entry');
  assert.equal(candidate.rows[1].price,95);
  assert.equal(candidate.rows[2].price,110);
  assert.equal(candidate.rows[2].ratio,null);
  assert.deepEqual(eligibleStudyPlanLines({...touch,lifecycleState:'blocked'}),[]);
});
