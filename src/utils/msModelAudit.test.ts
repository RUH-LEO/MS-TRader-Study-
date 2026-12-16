import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { AutoFib, LiveCandle, StructureBoxZone, StructurePointMark, StudyTradeSignal, TimeframeStructureResult } from '../types/liveMarking';
import { DEFAULT_LIVE_STUDY_SETTINGS, evaluateTimeframeStructure } from './structureEngine';
import { manualStudyCandidates, manualStudyEvidenceStatus } from './manualStudyDisplay';
import {
  eligibleStudyPlanLines, evaluateSbtStudySignals, evaluateSignalLifecycle, requiresStopReview, selectFreshStudyPlan,
} from './signalsAndOverlays';

const tf = '1m';
const step = 60_000;
const rule = { ruleId: 'fixture', lecture: 'test', summary: 'Synthetic example', kind: 'draft' } as const;
function bar(i: number, open: number, high: number, low: number, close: number): LiveCandle {
  return { openTime: i * step, closeTime: (i + 1) * step - 1, open, high, low, close,
    isClosed: true, trades: 1, volume: 10 };
}
function generate(candles: LiveCandle[], structure = evaluateTimeframeStructure(candles, tf)) {
  return evaluateSbtStudySignals({ primaryTf: tf, candles, structuresByTf: { [tf]: structure },
    settings: DEFAULT_LIVE_STUDY_SETTINGS });
}

test('real structure replay keeps M8 spent from the exact target open through a later pullback and stop', () => {
  const series = [
    bar(0, 96, 105, 95.5, 104), bar(1, 104, 104.2, 98, 99), bar(2, 99, 99.5, 95, 96),
    bar(3, 96, 108, 95.8, 107), bar(4, 107, 112, 106.5, 111.5), bar(5, 111.5, 111.8, 105, 105),
    bar(6, 106, 109, 103, 107), bar(7, 112, 112, 110, 111), bar(8, 111, 123, 110, 122),
    bar(9, 122, 123, 109, 110), bar(10, 110, 112, 102, 105),
  ];
  const waiting = generate(series.slice(0, 7)).find(s => s.model === 'M8')!;
  assert.equal(waiting.lifecycleState, 'waiting-next-open');
  assert.equal(waiting.tp1, 112);
  for (let count = 8; count <= series.length; count++) {
    const signals = generate(series.slice(0, count));
    const plan = signals.find(s => s.id === waiting.id)!;
    assert.equal(plan.tp1, waiting.tp1);
    assert.equal(plan.lifecycleState, 'spent');
    assert.equal(plan.resolvedAt, series[7].openTime);
    assert.deepEqual(eligibleStudyPlanLines(plan), []);
    assert.equal(signals.find(s => s.model === 'M2')?.lifecycleState, 'spent');
  }
});

function sweepFixture(model: 'M7' | 'M8', bearish = false, twoBars = false) {
  const m7 = model === 'M7';
  const direction = bearish ? 'bearish' : 'bullish';
  const px = (value: number) => bearish ? 200 - value : value;
  const flip = (c: LiveCandle): LiveCandle => bearish
    ? { ...c, open: px(c.open), close: px(c.close), low: px(c.high), high: px(c.low) } : c;
  const level = m7 ? 90 : 100;
  const candles = [
    bar(0, 98, 100, 95, 98), bar(1, 98, 99, 90, 94), bar(2, 94, 106, 94, 105),
    bar(3, 105, 110, level, 108), // prior contact before either sweep variant
    twoBars ? bar(4, 108, 109, level - 4, level - 1) : bar(4, 108, 109, 102, 103),
    bar(5, twoBars ? level - 1 : 103, 105, level - 2, 104),
  ].map(flip);
  const point = (key: '1' | '2' | '3', price: number, extremeIdx: number, confirmIdx: number): StructurePointMark => ({
    id: 'p' + key, scope: 'parent', sourceTf: tf, direction, sequenceId: 1, pointKey: key, label: key,
    price: px(price), extremeTime: candles[extremeIdx].openTime, extremeIdx, confirmIdx,
    confirmTime: candles[confirmIdx].closeTime + 1, status: 'confirmed', rule, evidence: [],
  });
  const structure: TimeframeStructureResult = { ...evaluateTimeframeStructure([], tf), parentDirection: direction,
    points: [point('1', 100, 0, 2), point('2', 90, 1, 2), point('3', 110, 3, 4)] };
  const planAt = (bars: LiveCandle[]) => generate(bars, structure).find(s => s.model === model)!;
  return { candles, flip, px, structure, planAt };
}

test('a rolled P1 needs earlier mitigation and a wick or immediate recovery, with a new sweep allowed later', () => {
  for (const bearish of [false, true]) {
    const { candles, flip, structure, planAt } = sweepFixture('M8', bearish, true);
    structure.points[0].pointKey = '3.2';
    const original = planAt(candles);
    assert.ok(original.evidence.some(e => e.role === 'Source rolled P1'));
    assert.equal(original.evidence.find(e => e.role === 'Prior area visit')?.openTime, candles[3].openTime);
    const fresh = candles.map((c, i) => i === 3 ? flip(bar(3,105,110,104,108)) : c);
    assert.equal(planAt(fresh), undefined, 'both bars of the initial test belong to the same sweep');
    const delayed = [...candles.slice(0,5), flip(bar(5,99,100,98,99)), flip(bar(6,99,106,98,104))];
    assert.equal(planAt(delayed), undefined, 'a second close through is too late for the original recovery');
    const clean = [...delayed, flip(bar(7,104,105,98,103))];
    assert.equal(planAt(clean).triggerCandleTime, clean[7].openTime);
    const replaced = { ...structure.points[1], id:'next-p2', sequenceId:2,
      confirmIdx:6, confirmTime:clean[6].closeTime+1 };
    structure.points.push(replaced);
    assert.equal(planAt(clean), undefined, 'the later parent formation retires this sweep level');
  }
});

test('a first wick, a gap opening beyond the level or an untested FVG cannot earn a clean sweep', () => {
  for (const bearish of [false, true]) for (const model of ['M7','M8'] as const) {
    const { candles, flip, px, structure, planAt } = sweepFixture(model, bearish);
    const level = model === 'M7' ? 90 : 100;
    const fresh = candles.map((c, i) => i === 3 ? flip(bar(3,105,110,104,108)) : c);
    assert.equal(planAt(fresh), undefined);
    assert.equal(planAt([...candles.slice(0,5), flip(bar(5, level-1,105,level-2,104))]), undefined);
    const area: NonNullable<TimeframeStructureResult['fvgs']>[number] = {id:'gap', sourceTf:tf, direction:structure.points[0].direction, status:'active' as const,
      bottom:px(level)-1, top:px(level)+1, rule, evidence:[], startTime:2*step, leftCandleTime:2*step,
      middleCandleTime:3*step, rightCandleTime:4*step, revealTime:5*step, revealIdx:4, endTime:null, endIdx:null};
    structure.fvgs = [area];
    assert.equal(planAt(candles), undefined);
    structure.fvgs = [{...area, revealTime:6*step, revealIdx:5}];
    assert.ok(planAt(candles), 'a later gap was not known at sweep start');
  }
});

test('M8 keeps the external wick across later opens and M7 never scores that wick as its own target', () => {
  for (const model of ['M7', 'M8'] as const) for (const bearish of [false, true]) {
    const { candles, flip, px, planAt } = sweepFixture(model, bearish);
    const waiting = planAt(candles);
    assert.equal(waiting.lifecycleState, 'waiting-next-open');
    assert.equal(waiting.tp1, model === 'M8' ? px(110) : NaN);
    for (const open of [105, 110, 111]) {
      const bars = [...candles, flip(bar(6, open, open + 1, open - 1, open))];
      const plan = planAt(bars);
      assert.equal(plan.id, waiting.id);
      assert.equal(plan.tp1, waiting.tp1);
      const spent = model === 'M8' && open >= 110;
      assert.equal(plan.lifecycleState, spent ? 'spent' : 'active');
      assert.equal(Boolean(selectFreshStudyPlan([plan], bars, bars.at(-1)!.closeTime)), !spent);
      if (spent) assert.deepEqual(eligibleStudyPlanLines(plan), []);
      if (model === 'M7') {
        const [candidate] = manualStudyCandidates([plan], bars, tf, bars.at(-1)!.closeTime);
        assert.equal(candidate.geometry.ratio, null);
        assert.ok(candidate.rows.every(row => row.ratio == null));
        assert.deepEqual(eligibleStudyPlanLines(plan).map(l => l.key), ['entry','sl']);
      }
    }
  }
});

test('M8 keeps TP1 pending when the recovery touches or crosses the selected external wick before entry', () => {
  for (const bearish of [false, true]) for (const twoBars of [false, true]) {
    const { candles, flip, px, structure, planAt } = sweepFixture('M8', bearish, twoBars);
    // The filtered point is 109, but the original wick is 110. An older swing
    // at 115 must not silently become the target if the trigger reaches 110.
    const swing = structure.points[2];
    candles[2] = flip(bar(2, 94, 115, 94, 105));
    structure.points.push({ ...swing, id: 'older', price: px(115), extremeIdx: 2, extremeTime: candles[2].openTime,
      confirmIdx: 3, confirmTime: candles[3].closeTime + 1 });
    swing.price = px(109);
    swing.evidence = [{ ...candles[3], role: 'Original wick' }];
    const recovery = (high: number) => [...candles.slice(0, 5), flip(bar(5, twoBars ? 99 : 103, high, 98, 104))];
    assert.equal(planAt(recovery(109)).tp1, px(110));

    for (const high of [110, 111]) {
      const trigger = recovery(high);
      const waiting = planAt(trigger);
      assert.equal(waiting.lifecycleState, 'waiting-next-open');
      assert.ok(Number.isNaN(waiting.tp1));
      const bars = [...trigger, flip(bar(6, 105, 111, 104, 106))];
      const plan = planAt(bars);
      assert.equal(plan.id, waiting.id);
      assert.equal(plan.entryPrice, px(105));
      assert.equal(plan.stopLoss, px(twoBars ? 96 : 98));
      assert.equal(plan.lifecycleState, 'active');
      assert.equal(plan.planStatus, 'watch');
      assert.match(plan.planReason!, /TP1 pending.*trigger.*external swing/i);
      assert.ok(Number.isNaN(plan.tp1) && Number.isNaN(plan.tp2));
      assert.equal(plan.riskReward, null);
      assert.deepEqual(eligibleStudyPlanLines(plan).map(line => line.key), ['entry', 'sl']);
      assert.equal(plan.evidence.find(e => e.role.startsWith('External swing for review'))?.openTime, candles[3].openTime);
    }
  }
});

test('sweep stop evidence belongs to the extreme candle, independently of the recovery close', () => {
  for (const model of ['M7', 'M8'] as const) for (const bearish of [false, true]) {
    for (const twoBars of [false, true]) {
      const { candles, planAt } = sweepFixture(model, bearish, twoBars);
      const plan = planAt(candles);
      const owner = candles[twoBars ? 4 : 5];
      const evidence = plan.evidence.find(e => e.role.startsWith('SL source'))!;
      assert.equal(plan.triggerCandleTime, candles[5].openTime);
      assert.equal(evidence.openTime, owner.openTime);
      assert.equal(bearish ? evidence.high : evidence.low, plan.stopLoss);
      assert.equal(plan.stopEvidence?.sourceKind, 'sweep');
      assert.equal(plan.stopEvidence?.sourceTime, owner.openTime);
      assert.equal(plan.stopEvidence?.distance, null, 'no distance before a verified next open');
      assert.equal(requiresStopReview(plan), false);
    }
  }
});

test('a pending target stays spent from its first 1R close, and same-bar stops take precedence', () => {
  for (const bearish of [false, true]) {
    const { candles, flip, structure, planAt } = sweepFixture('M8', bearish);
    structure.points.pop(); // No confirmed P3 target. Entry 103 and stop 98 imply 1R = 5.
    const entry = flip(bar(6, 103, 109, 102, 108));
    const tail = [entry, flip(bar(7, 108, 109, 102, 104)), flip(bar(8, 104, 105, 97, 99))];
    for (let length = 1; length <= tail.length; length++) {
      const bars = [...candles, ...tail.slice(0, length)];
      const plan = planAt(bars);
      assert.ok(Number.isNaN(plan.tp1));
      assert.equal(plan.lifecycleState, 'spent');
      assert.equal(plan.resolvedAt, entry.closeTime + 1);
      assert.equal(selectFreshStudyPlan([plan], bars, bars.at(-1)!.closeTime), undefined);
      assert.equal(evaluateSignalLifecycle(plan, bars, entry.openTime).state, 'active');
    }
    assert.equal(planAt([...candles, flip(bar(6, 103, 109, 97, 108))]).lifecycleState, 'stopped');
  }
});

test('TP2 requires a fresh extension at the trigger, regardless of later supersession or retirement', () => {
  const { candles, structure, planAt } = sweepFixture('M8');
  const bars = [...candles, bar(6, 105, 106, 104, 105), bar(7, 105, 106, 104, 105)];
  const zone: StructureBoxZone = { id: 'qml', kind: 'QML', scope: 'parent', sourceTf: tf, direction: 'bearish',
    sourcePointLabel: '1', sourceCandleTime: 0, sourceCandleIdx: 0, revealTime: 3 * step, revealIdx: 2,
    top: 121, bottom: 119, status: 'active', endTime: null, endIdx: null, rule, evidence: [] };
  const extension = (idx: number, price: number, historical = false): AutoFib => ({
    id: 'ext' + idx, kind: 'FIB-06', sourceTf: tf, scope: 'local', direction: 'bullish', status: 'confirmed',
    triggerTime: (idx + 1) * step, confirmedTime: (idx + 1) * step, historical, levels: [{ price, ratio: 1 }], anchors: [],
  });
  const target = (fibs: AutoFib[], linked?: StructureBoxZone) => {
    structure.autoFibs = fibs;
    structure.boxes = linked ? [zone, linked] : [zone];
    return planAt(bars).tp2;
  };
  const archived = extension(2, 120, true);
  assert.equal(target([extension(2, 120)]), 120);
  assert.ok(Number.isNaN(target([archived])));
  for (const kind of ['FIB-06', 'FIB-03'] as const) {
    assert.ok(Number.isNaN(target([archived, { ...extension(4, 130), kind }])));
    assert.equal(target([archived, { ...extension(7, 130), kind }]), 120);
  }
  const retired: StructureBoxZone = { ...zone, id: 'origin', scope: 'local', top: 139, bottom: 138,
    status: 'historical', endIdx: 5, invalidatedAt: 6 * step };
  assert.ok(Number.isNaN(target([archived], retired)));
  assert.equal(target([archived], { ...retired, endIdx: 7, invalidatedAt: 8 * step }), 120);
});

// Synthetic sequence isolating the PAXG stop geometry. Only the prices mirror
// the observed example. The trigger and earlier zone have different owners.
function shortTouchFixture(top: number, touchedAt?: number) {
  const candles = [
    bar(0, 3617, 3617.7, 3612.7, 3614.6), bar(1, 3614.6, 3615, 3609, 3610),
    bar(2, 3610, 3613, 3608, 3613), bar(3, 3614.5, top, 3606.8, 3606.8),
    bar(4, 3606.8, 3608, 3601, 3601.3), bar(5, 3601.3, 3603.1, 3597.8, 3603.1),
    bar(6, 3603.1, 3611.3, 3603, 3611.3), bar(7, 3611.3, 3614.5, 3610.4, 3612.8),
  ];
  const common = { sourceTf: tf, scope: 'parent', direction: 'bearish', rule, evidence: [] } as const;
  const point = (key: '2' | '3', price: number, extremeIdx: number, confirmIdx: number): StructurePointMark => ({
    ...common, id: 'p' + key, sequenceId: 2, pointKey: key, label: key, price, extremeIdx, confirmIdx,
    extremeTime: candles[extremeIdx].openTime, confirmTime: candles[confirmIdx].closeTime + 1,
    status: 'confirmed', evidence: [],
  });
  const qml: StructureBoxZone = { ...common, id: 'earlier', kind: 'QML', sourcePointLabel: '1',
    sourceCandleTime: 0, sourceCandleIdx: 0, revealTime: 2 * step, revealIdx: 1,
    bottom: 3612.7, top: 3614.6, endIdx: null, endTime: null, status: 'tested', touchedAt, evidence: [] };
  const breaker: StructureBoxZone = { ...common, id: 'entry', kind: 'BRK', sourcePointLabel: '2',
    sourceCandleTime: 3 * step, sourceCandleIdx: 3, revealTime: 5 * step, revealIdx: 4,
    bottom: 3614.5, top, endIdx: null, endTime: null, status: 'tested', touchedAt: 8 * step, evidence: [] };
  const structure = { ...evaluateTimeframeStructure([], tf),
    points: [point('2', top, 3, 4), point('3', 3597.8, 5, 6)], boxes: [qml, breaker] };
  const evaluate = () => generate(candles, structure).find(s => s.model === 'M1')!;
  return { candles, structure, evaluate };
}

test('the first P2 touch needs prior P3, and a close through the breaker cannot erase a proved touch', () => {
  for (const mirror of [false,true]) {
    const { candles, structure } = shortTouchFixture(3615);
    const px = (value: number) => mirror ? 7200-value : value;
    const direction = mirror ? 'bullish' : 'bearish';
    const bars = [...candles.slice(0,7),bar(7,3611.3,3617,3610,3616)].map(c => ({...c,
      open:px(c.open),close:px(c.close),high:px(mirror?c.low:c.high),low:px(mirror?c.high:c.low)}));
    const box = structure.boxes[1];
    const breaker: StructureBoxZone = {...box,direction,top:px(mirror?box.bottom:box.top),bottom:px(mirror?box.top:box.bottom),
      status:'historical' as const,endIdx:7,endTime:bars[7].openTime,invalidatedAt:bars[7].closeTime+1};
    const run = (confirmIdx:number, input=bars) => generate(input,{...structure,boxes:[breaker],
      points:structure.points.map(p=>({...p,direction,price:px(p.price),...(p.pointKey==='3' ?
        {confirmIdx,confirmTime:input[confirmIdx].closeTime+1} : {})}))}).find(s=>s.model==='M1');
    assert.equal(run(7),undefined,'no assumption about confirmation before touch within a single bar');
    const early = bars.map((c,i) => i===6 ? {...c,...(mirror ? {low:px(3614.6)} : {high:px(3614.6)})} : c);
    assert.equal(run(6,early),undefined,'an early return cannot become fresh again after confirmation');
    const observed = run(6)!;
    assert.equal(observed.lifecycleState,'stopped');
    assert.equal(observed.entryPrice,px(3614.5));
    assert.equal(observed.stopLoss,px(3615));
    assert.equal(observed.stopEvidence?.sourceId,breaker.id);
  }
});

test('H1 touch reads only its matching confirmed H4 parent leg available before the touch', () => {
  const { candles, structure } = shortTouchFixture(3615);
  const local = {...structure, boxes:structure.boxes.slice(1)};
  const higher = evaluateTimeframeStructure([], '4h');
  const box = local.boxes[0];
  higher.lastClosedTime = candles[6].closeTime + 1;
  higher.boxes = [{...box,sourceTf:'4h', id:'higher-zone'}];
  higher.points = local.points.map(p => ({...p,sourceTf:'4h',id:'higher-'+p.id, evidence:[
    {...candles[p.extremeIdx],role:'H4 source',low:3585,close:3590},
  ]}));
  const run = () => evaluateSbtStudySignals({primaryTf:'1h',candles,structuresByTf:{'1h':local,'4h':higher},
    settings:{...DEFAULT_LIVE_STUDY_SETTINGS, firstTpRule:'h4-p3'}}).find(s=>s.model==='M1')!;
  assert.equal(run().tp1,3590);
  higher.lastClosedTime = null;
  assert.equal(run().tp1,3603.1,'missing H4 cutoff cannot override the local target');
  higher.lastClosedTime = candles[6].closeTime + 1;
  higher.history = {limited:true} as typeof higher.history;
  assert.equal(run().tp1,3603.1,'incomplete H4 evidence cannot override the local target');
  higher.history = undefined;
  higher.points[1].confirmTime = candles[7].closeTime+1;
  assert.equal(run().tp1,3603.1,'same-bar close cannot change a touch target');
  higher.points[1].confirmTime = candles[6].closeTime+1;
  higher.points[1].sequenceId++;
  assert.equal(run().tp1,3603.1,'a separate H4 leg cannot supply this objective');
  higher.points[1].sequenceId--;
  higher.boxes[0].scope = 'local';
  assert.equal(run().tp1,3603.1,'local H4 area is not a parent confirmation');
});

test('a zero-width M1 with a borrowed tested stop preserves all prices and life history without awarding R', () => {
  const { candles, structure, evaluate } = shortTouchFixture(3614.5, 3 * step);
  // An unrelated zone with the same boundary must not be attributed as the stop.
  structure.boxes.unshift({ ...structure.boxes[0], id: 'unrelated', direction: 'bullish',
    sourceCandleIdx: 1, sourceCandleTime: step });
  const plan = evaluate();
  assert.equal(plan.lifecycleState, 'active');
  assert.equal(plan.approvalStatus, 'provisional');
  assert.equal(plan.riskReward, null);
  assert.equal(requiresStopReview(plan), true);
  assert.match(plan.stopEvidence!.reviewReason!, /zero width.*previously tested/);
  assert.equal(plan.stopEvidence!.entrySourceId, 'entry');
  assert.equal(plan.stopEvidence!.sourceId, 'earlier');
  assert.equal(plan.stopEvidence!.sourceKind, 'QML');
  assert.equal(plan.stopEvidence!.sourceTime, 0);
  assert.equal(plan.stopEvidence!.revealTime, 2 * step);
  assert.equal(plan.stopEvidence!.touchedAt, 3 * step);
  assert.equal(plan.stopEvidence!.statusAtTrigger, 'tested');
  assert.equal(plan.stopEvidence!.distance!.toFixed(2), '0.10');
  assert.equal(plan.evidence.find(e => e.role.startsWith('SL source'))?.openTime, 0);
  assert.deepEqual(eligibleStudyPlanLines(plan).map(l => l.price), [3614.5, 3614.6, 3603.1]);
  const candidates = manualStudyCandidates([{ ...plan, tp2: 3590 }], candles, tf, 8 * step);
  assert.deepEqual(candidates[0].rows.map(row => row.price), [3614.5, 3614.6, 3603.1, 3590]);
  assert.ok(candidates[0].rows.every(row => row.ratio == null));
  assert.equal(candidates[0].geometry.ratio, null);
  assert.equal(manualStudyEvidenceStatus({ loading: false, dataAvailable: true, replay: true,
    closed: candles, candidates }).code, 'stop-review');
  const later = bar(8, 3613.9, 3614.7, 3612.8, 3612.9);
  assert.equal(evaluateSignalLifecycle(plan, [...candles, { ...later, isClosed: false }], later.closeTime).state, 'active');
  assert.equal(evaluateSignalLifecycle(plan, [...candles, later], later.closeTime).state, 'stopped');
});

test('stop review uses the actual owner and its trigger-time contact history, never a later snapshot', () => {
  const { candles, evaluate, structure } = shortTouchFixture(3615, 3 * step);
  const borrowed = evaluate();
  assert.equal(requiresStopReview(borrowed), true);
  assert.doesNotMatch(borrowed.stopEvidence!.reviewReason!, /zero width/);
  // An unrelated later zone contact cannot turn a first touch into a prior test.
  const prior = structure.boxes[0];
  prior.bottom = 3614.55;
  prior.touchedAt = 10 * step;
  const untouched = evaluate();
  assert.equal(untouched.stopEvidence?.statusAtTrigger, 'untested');
  assert.equal(untouched.stopEvidence?.touchedAt, undefined);
  assert.equal(requiresStopReview(untouched), false);
  structure.boxes.shift();
  const own = evaluate();
  assert.equal(own.stopEvidence?.sourceId, 'entry');
  assert.equal(own.stopEvidence?.statusAtTrigger, 'first-touch');
  assert.equal(requiresStopReview(own), false);
  assert.equal(manualStudyCandidates([own], candles, tf, 8 * step)[0].rows[2].ratio?.toFixed(2), '22.80');
});

// Keep the project's actual Fixture A bars intact and vary only the study levels.
const fixtureA: LiveCandle[] = JSON.parse(readFileSync(new URL('../../fixtures/step2_fixtureA.json', import.meta.url), 'utf8'));
function fixturePlan(
  index: number, entryTiming: 'touch' | 'next-open', direction: 'long' | 'short',
  stopLoss: number, tp1: number, entryPrice = fixtureA[index].open,
): StudyTradeSignal {
  const trigger = fixtureA[entryTiming === 'touch' ? index : index - 1];
  return {
    id: 'fixture-a', model: entryTiming === 'touch' ? 'M1' : 'M2', modelTitle: 'Fixture A', direction,
    timeframe: '15m', htfContextTf: '4h', time: fixtureA[index].openTime, candleIdx: index,
    triggerCandleTime: trigger.openTime, triggerConfirmedAt: trigger.closeTime + 1,
    entryTiming, entryPrice, entryZone: [entryPrice, entryPrice], stopLoss, tp1, tp1Label: 'TP1',
    tp2: NaN, tp2Label: 'Pending', riskReward: null, planStatus: 'watch', approvalStatus: 'provisional',
    newsCaution: false, rule, evidence: [], notes: 'Study only',
  };
}

test('Fixture A preserves ambiguity when SL and TP1 are both reached, on entry or later, in both directions', () => {
  // Bar 4 stays inside (105.5, 109). Bar 5 reaches both 105 and 110.
  for (const direction of ['long', 'short'] as const) for (const timing of ['touch', 'next-open'] as const) {
    for (const index of [4, 5]) {
      const plan = direction === 'long' ? fixturePlan(index, timing, direction, 105.5, 109)
        : fixturePlan(index, timing, direction, 109, 105.5);
      const both = fixtureA[5];
      if (index === 4 || timing === 'next-open') {
        assert.equal(evaluateSignalLifecycle(plan, fixtureA, both.openTime).state, 'active');
      }
      const result = evaluateSignalLifecycle(plan, fixtureA, both.closeTime);
      assert.equal(result.state, 'ambiguous');
      assert.ok(result.ambiguousOrderReason);
      assert.equal(result.resolvedAt, both.closeTime + 1);
      assert.equal(result.resolvedCandleTime, both.openTime);
      assert.deepEqual(evaluateSignalLifecycle(plan, fixtureA, fixtureA.at(-1)!.closeTime), result);
      assert.equal(selectFreshStudyPlan([plan], fixtureA, both.closeTime), undefined);
    }
  }
});

test('Fixture A distinguishes a stop or target before a possible touch from a proved outcome', () => {
  // O101 H103 L100 C102.5. Switching H and L changes whether the isolated
  // extreme occurs before or after entry, without changing any OHLC value.
  const cutoff = fixtureA[1].closeTime;
  for (const [direction, entry, sl, tp1] of [
    ['long', 101.5, 100.25, 111], ['short', 100.5, 102.75, 91],
    ['long', 100.5, 98, 102.75], ['short', 101.5, 104, 100.25],
  ] as const) {
    const plan = fixturePlan(1, 'touch', direction, sl, tp1, entry);
    const result = evaluateSignalLifecycle(plan, fixtureA, cutoff);
    assert.equal(result.state, 'ambiguous');
    assert.ok(result.ambiguousOrderReason);
    assert.equal(selectFreshStudyPlan([plan], fixtureA, cutoff), undefined);
    const fromOpen = { ...plan, entryPrice: fixtureA[1].open };
    const reachesStop = direction === 'long' ? fixtureA[1].low <= sl : fixtureA[1].high >= sl;
    assert.equal(evaluateSignalLifecycle(fromOpen, fixtureA, cutoff).state, reachesStop ? 'stopped' : 'completed');
  }
  // Whatever the intrabar order, this short closes beyond SL after touching entry.
  const proved = fixturePlan(1, 'touch', 'short', 102, 91, 100.5);
  assert.equal(evaluateSignalLifecycle(proved, fixtureA, cutoff).state, 'stopped');
});

test('Fixture A never substitutes a later candle for a missing scheduled open, even on a stale plan', () => {
  const [trigger, scheduled, later] = fixtureA;
  const gapped = [trigger, later];
  for (const direction of ['long', 'short'] as const) {
    const plan = direction === 'long' ? fixturePlan(1, 'next-open', direction, 95, 110)
      : fixturePlan(1, 'next-open', direction, 110, 95);
    assert.equal(evaluateSignalLifecycle(plan, gapped, trigger.closeTime).state, 'waiting-next-open');
    const missing = evaluateSignalLifecycle(plan, gapped, later.closeTime);
    assert.equal(missing.state, 'blocked');
    assert.equal(missing.resolvedAt, later.closeTime + 1);
    assert.equal(missing.expectedNextOpenTime, scheduled.openTime);
    const stale = { ...plan, time: later.openTime, entryPrice: later.open };
    const rejected = evaluateSignalLifecycle(stale, gapped, later.closeTime);
    assert.equal(rejected.state, 'blocked');
    assert.equal(rejected.expectedNextOpenTime, scheduled.openTime);
    assert.equal(selectFreshStudyPlan([stale], gapped, later.closeTime), undefined);
    assert.equal(evaluateSignalLifecycle(plan, fixtureA, later.closeTime).state, 'active');
  }
});
