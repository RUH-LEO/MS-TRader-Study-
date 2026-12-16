import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { LiveCandle, LiveTimeframe } from '../types/liveMarking';
import { classifyMarkForInspector } from './chartDisplayModes';
import { manualStudyStructureLinks } from './manualStudyDisplay';
import { parentRegimeStart, selectContextAreas } from './signalsAndOverlays';
import { DEFAULT_LIVE_STUDY_SETTINGS, evaluateTimeframeStructure } from './structureEngine';
import { TIMEFRAME_APPROX_MS } from './timeframeAggregator';

const fixture = JSON.parse(readFileSync('fixtures/step2_fixtureA.json', 'utf8')) as LiveCandle[];
const settings = { ...DEFAULT_LIVE_STUDY_SETTINGS, wickFilterEnabled: false };
function bar(i: number, open: number, high: number, low: number, close: number): LiveCandle {
  const step = TIMEFRAME_APPROX_MS['15m'];
  const openTime = fixture[0].openTime + i * step;
  return { ...fixture[0], openTime, closeTime: openTime + step - 1, open, high, low, close };
}
const first = bar(20, 117, 118, 97, 99);
const second = bar(21, 99, 100, 96, 98);
function run(rows: LiveCandle[], tf: LiveTimeframe, mirror = false) {
  const step = TIMEFRAME_APPROX_MS[tf];
  const candles = rows.map(row => {
    const index = (row.openTime - fixture[0].openTime) / TIMEFRAME_APPROX_MS['15m'];
    const openTime = (tf === '1w' ? Date.UTC(2026, 0, 5) : fixture[0].openTime) + index * step;
    return { ...row, openTime, closeTime: openTime + step - 1, sourceTimeframe: tf,
      ...(mirror ? { open: 220 - row.open, high: 220 - row.low, low: 220 - row.high, close: 220 - row.close } : {}),
    };
  });
  return evaluateTimeframeStructure(candles, tf, settings);
}

for (const mirrored of [false, true]) {
  const side = mirrored ? 'bearish' : 'bullish';
  test(side + ' parent changes context only at the MSS decision, preserving pre-shift local history', () => {
    const rows = [...fixture, first, second];
    const shifted = run(rows, '15m', mirrored);
    const turn = shifted.events.find(event => event.kind === 'MSS')!;
    const open = second.openTime;
    const decision = second.closeTime + 1;
    assert.equal(turn.time, open);
    assert.equal(turn.confirmationTime, decision);
    // Survivor from the old parent and a local handoff on the first close.
    // Replay the complete snapshot to ensure the future parent direction cannot leak.
    const survivor = run(fixture, '15m', mirrored).boxes[0];
    const early = { ...survivor, id: 'local-before', scope: 'local' as const,
      direction: turn.direction, revealTime: open };
    const snapshot = { ...shifted, boxes: [survivor, early] };
    const original = JSON.stringify(snapshot);
    for (const cutoff of [open, decision - 1]) {
      assert.equal(parentRegimeStart(snapshot, cutoff), undefined);
      assert.deepEqual(selectContextAreas(snapshot, rows, cutoff), [survivor]);
    }
    assert.equal(parentRegimeStart(snapshot, decision), decision);
    assert.deepEqual(selectContextAreas(snapshot, rows, decision), []);
    const atClose = { ...early, id: 'local-at-close', revealTime: decision };
    assert.deepEqual(selectContextAreas({ ...snapshot, boxes: [...snapshot.boxes, atClose] },
      rows, decision), [atClose]);
    assert.equal(JSON.stringify(snapshot), original);
  });

  test(side + ' parent retains one weekly close as pending until a contiguous decision', () => {
    const weekly = (...extra: LiveCandle[]) => run([...fixture, ...extra], '1w', mirrored);
    const pending = weekly(first, { ...second, isClosed: false });
    assert.equal(pending.counts.mss, 0);
    assert.deepEqual(pending.pendingMss, {
      direction: mirrored ? 'bullish' : 'bearish', sourceTf: '1w', price: mirrored ? 120 : 100,
      referenceTime: pending.points.find(p => p.pointKey === '2')!.extremeTime,
      firstCloseCandleOpenTime: Date.UTC(2026, 4, 25), firstCloseTime: Date.UTC(2026, 5, 1),
      closePrice: mirrored ? 121 : 99, count: 1, required: 2,
    });
    assert.equal(weekly(first, second).counts.mss, 1);
    assert.equal(weekly(first, second).pendingMss, undefined);
    const gap = weekly(first, bar(22, 99, 100, 96, 98));
    assert.equal(gap.counts.mss, 0);
    assert.equal(gap.pendingMss?.firstCloseTime, gap.lastClosedTime);
    assert.equal(weekly(first, bar(21, 99, 117, 98, 105)).pendingMss, undefined);
  });

  test(side + ' return area requires consecutive complete closes, including after a gap', () => {
    const third = bar(22, 98, 128, 97, 126);
    const next = (i: number) => bar(i, 126, 130, 125, 127);
    const zone = (...extra: LiveCandle[]) =>
      run([...fixture, first, second, third, ...extra], '15m', mirrored).courseDoubleReturns![0];
    assert.equal(zone(next(23)).status, 'historical');
    assert.equal(zone(next(24)).invalidatedAt, undefined);
    assert.notEqual(zone({ ...next(23), isPartial: true }, next(24)).status, 'historical');
    assert.equal(zone(next(24), next(25)).invalidatedAt, next(25).closeTime + 1);
  });

  test(side + ' rolled H1 imports preserve native identity before and after P3 confirmation', () => {
    const rolled = [...fixture, bar(20, 117, 129, 114, 128)];
    for (const rows of [rolled, [...rolled, bar(21, 128, 135, 127, 131),
      bar(22, 131, 133, 126, 127), bar(23, 127, 128, 117, 121)]]) {
      const native = run(rows, '1h', mirrored);
      const link = manualStudyStructureLinks('5m', { '1h': native }, {}, native.lastClosedTime!)
        .find(row => row.tf === '1h')!;
      assert.deepEqual(link.points.map(p => p.pointKey), rows === rolled ? ['3.1', '2'] : ['3.1', '2', '3']);
      assert.equal(link.points[0], native.points.find(p => p.pointKey === '3.1'));
      assert.equal(link.points[0].price, mirrored ? 95 : 125);
      assert.ok(link.points.every(p => p.sequenceId === native.activeParentSequenceId));
      assert.ok(link.points[0].extremeTime < link.points[0].confirmTime!);
    }
  });
}

test('legacy MSS times and continuation BOS decision times remain valid, local events never reset the parent', () => {
  const rolled = run([...fixture, bar(20, 117, 129, 114, 128)], '15m');
  const roll = rolled.events.find(event => event.rule.ruleId === 'L03-BOS-ROLL')!;
  const explicit = { ...roll, time: roll.time - TIMEFRAME_APPROX_MS['15m'], confirmationTime: roll.time };
  for (const event of [roll, explicit]) {
    const snapshot = { ...rolled, events: [event] };
    assert.equal(parentRegimeStart(snapshot, roll.time - 1), undefined);
    assert.equal(parentRegimeStart(snapshot, roll.time), roll.time);
    assert.equal(parentRegimeStart({ ...snapshot, events: [{ ...event, scope: 'local' }] }, roll.time), undefined);
  }
  const shifted = run([...fixture, first, second], '15m');
  const mss = shifted.events.find(event => event.kind === 'MSS')!;
  const legacy = { ...mss, confirmationTime: undefined, time: second.closeTime + 1 };
  assert.equal(parentRegimeStart({ ...shifted, events: [legacy] }, legacy.time), legacy.time);
});

test('sweep and failed MSS stay on their original bars with the inspector showing decision close', () => {
  for (const [kind, rows, expected] of [
    ['SWEEP', [...fixture, bar(20, 117, 118, 97, 103)], '2026-11-02 13:15 UTC'],
    ['FAILED_MSS', [...fixture, first, bar(21, 99, 117, 98, 105)], '2026-11-02 13:30 UTC'],
  ] as const) {
    const result = run([...rows], '15m');
    const item = result.events.find(event => event.kind === kind)!;
    assert.equal(item.time, rows.at(-1)!.openTime);
    assert.equal(item.confirmationTime, rows.at(-1)!.closeTime + 1);
    assert.equal(classifyMarkForInspector({ kind: 'event', item }, []).confirmationUtc, expected);
    assert.equal(result.pendingMss, undefined);
  }
});
