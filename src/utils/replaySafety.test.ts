import test from 'node:test';
import assert from 'node:assert/strict';
import type { LiveCandle } from '../types/liveMarking';
import { replayEvidenceBars, replayHistoryWindow, replayTimeline, replayViewBarIndex } from './manualStudyDisplay';
import { drawingAccess, parseDrawings, reverseChanges, serializeDrawings, visibleDrawings, type ManualDrawing } from './chartDrawings';
import { buildTimeframeCapabilities } from './timeframeAggregator';
import { fetchCandleHistoryRange } from './hyperliquidClient';
import { referenceStart } from './studyHistory';

const pin = Date.UTC(2026, 10, 19) - 1;
const step = 5 * 60_000;
function bar(openTime: number, duration = step): LiveCandle {
  return { openTime, closeTime: openTime + duration - 1, open: 100, close: 102, high: 103, low: 99,
    isClosed: true, trades: 1, volume: 1 };
}
const bars = Array.from({length: 8}, (_, i) => bar(pin + 1 + (i - 2) * step));

test('switching from H4 on Nov 19 to a December-only 5m page cannot move the pin', () => {
  const recent = [bar(Date.UTC(2026, 11, 15, 4, 35))];
  for (const delta of [-1, 1, 5]) assert.equal(replayViewBarIndex(recent, pin, delta), -1);
  assert.equal(bars[replayViewBarIndex(bars, pin, 1)].closeTime + 1, Date.UTC(2026, 10, 19, 0, 5));
});

test('replay refuses to skip a missing close and never shortens a five-bar step', () => {
  const gap = bars.filter((_, i) => i !== 3);
  assert.equal(replayViewBarIndex(gap, pin, 5), -1);
  assert.equal(replayViewBarIndex(gap, pin + step, 1), -1);
  assert.equal(replayViewBarIndex(gap, pin + 3 * step, -1), -1);
  assert.equal(replayViewBarIndex(bars.slice(0, 4), pin, 5), -1);
});

const drawing: ManualDrawing = {
  id: 'line', symbol: 'BTC', timeframe: '5m', tool: 'trend',
  points: [{time: pin - step, price: 99}, {time: pin, price: 102}],
  color: '#67e8f9', width: 2, locked: false, dashed: false, text: '',
};
test('no drawing is eligible on a replay pane with no evidence', () => {
  assert.deepEqual(visibleDrawings([drawing], 'BTC', '5m', true, pin, false), []);
});

test('a stale page before a missing close cannot authorize drawings or show a previous replay session', () => {
  const stale = [bars[0], ...bars.slice(2)];
  assert.equal(replayTimeline(stale, pin, '5m').covered, false);
  const evidence = replayEvidenceBars(stale, pin, '5m');
  assert.deepEqual(evidence, []);
  const access = drawingAccess([drawing], 'BTC', '5m', false, pin + 1, evidence.length > 0);
  assert.deepEqual(access.visible, []);
  assert.deepEqual(access.clear, []);
  assert.equal(access.allows([{ before: drawing, after: null }]), false);
  assert.deepEqual(replayEvidenceBars(bars, pin, '5m'), bars.slice(0, 2));
  // An H4 pane remains covered by the previous close until its next close is due.
  const h4 = [bar(pin + 1 - 48 * step, 48 * step)];
  assert.deepEqual(replayEvidenceBars(h4, pin + 47 * step, '4h'), h4);
  assert.deepEqual(replayEvidenceBars(h4, pin + 48 * step, '4h'), []);
});

test('aggregated replay fetches include the pin and five following intervals within the source page limit', () => {
  const now = Date.UTC(2026, 11, 16);
  const sourceBudget = 4800 * 3_600_000;
  for (const [tf, at, priorOpen, fifthClose] of [
    ['1w', Date.UTC(2023, 0, 9), Date.UTC(2023, 0, 2), Date.UTC(2023, 1, 13)],
    ['1M', Date.UTC(2023, 1, 1), Date.UTC(2023, 0, 1), Date.UTC(2023, 6, 1)],
  ] as const) {
    const window = replayHistoryWindow([], replayTimeline([], at - 1, tf), at - 1, tf, now, '1h');
    assert.ok(window.requestThrough && window.requestThrough + 1 >= fifthClose);
    assert.ok(Math.min(now, window.requestThrough + 1) - sourceBudget <= priorOpen);
  }
});

test('a pinned history request includes the prior seed and upcoming closes but only past evidence is visible', async () => {
  const recent = [bar(Date.UTC(2026, 11, 15, 4, 35))];
  const now = Date.UTC(2026, 11, 16);
  const window = replayHistoryWindow(recent, replayTimeline(recent, pin, '5m'), pin, '5m', now);
  assert.equal(window.status, 'missing');
  assert.ok(window.requestThrough && window.requestThrough >= pin + 5 * step && window.requestThrough < now);
  const fetched = await fetchCandleHistoryRange({
    coin:'BTC', targetTimeframe:'5m', capability:buildTimeframeCapabilities(new Set(['5m']))['5m'],
    endTimeMs:window.requestThrough, targetBars:window.targetBars,
  }, async ({ req }) => {
    const {startTime, endTime} = req as {startTime:number; endTime:number};
    const result = [];
    for (let t = Math.ceil(startTime / step) * step; t <= endTime; t += step)
      result.push({t, T:t + step - 1, i:'5m', s:'BTC', o:100, c:101, h:102, l:99, n:1, v:1});
    return result;
  }, now);
  const data = [...fetched.candles, ...recent];
  const timeline = replayTimeline(data, pin, '5m');
  const evidence = replayEvidenceBars(data, pin);
  assert.ok(evidence[0].openTime <= referenceStart(pin + 1 - step, '5m'));
  assert.equal(evidence.at(-1)?.closeTime, pin);
  assert.equal(data[timeline.step(1)].closeTime, pin + step);
  assert.equal(data[timeline.step(5)].closeTime, pin + 5*step);
  assert.equal(data[timeline.step(-1)].closeTime, pin - step);
  assert.equal(timeline.canSeek(data.length - 1), false);
  assert.equal(replayHistoryWindow(data, timeline, pin, '5m', now).requestThrough, null);
});

test('H4 replay reaches the live checkpoint through quarter end and the following warmup month', () => {
  const span = 4 * 3_600_000;
  for (const close of [Date.UTC(2026, 9, 1) - 1, Date.UTC(2026, 10, 1) - 1]) {
    const seed = referenceStart(close + 1 - span, '4h');
    const data = Array.from({length: (close + 1 - seed) / span + 5}, (_, i) => bar(seed + i*span, span));
    const request = (rows: LiveCandle[]) => replayHistoryWindow(rows, replayTimeline(rows, close, '4h'), close, '4h');
    assert.equal(request(data).requestThrough, null);
    for (const rows of [[], data.slice(1)]) {
      const window = request(rows);
      assert.ok(window.requestThrough && window.requestThrough + 1 - window.targetBars * span <= seed);
    }
  }
});

test('linked 5m and H4 views keep one UTC pin at 03:55 and update H4 only at 04:00', () => {
  const span = 48 * step;
  const h4 = [bar(pin + 1 - span, span), bar(pin + 1, span)];
  const m5 = Array.from({length: 49}, (_, i) => bar(pin + 1 + (i - 1)*step));
  const before = pin + 47*step, after = m5[replayTimeline(m5, before, '5m').step(1)].closeTime;
  assert.equal(after, pin + span);
  assert.deepEqual(replayEvidenceBars(h4, before), h4.slice(0, 1));
  assert.deepEqual(replayEvidenceBars(h4, after), h4);
  const partial = replayTimeline(h4, before, '4h');
  assert.equal(partial.step(-1), 0);
  assert.equal(partial.step(1), 1);
  assert.equal(replayTimeline([], before, '4h').step(1), -1);
});

test('missing history, an open candle and a blocked gap produce distinct replay statuses', () => {
  const only = bars.slice(0, 2), timeline = replayTimeline(only, pin, '5m');
  assert.equal(replayHistoryWindow(only, timeline, pin, '5m', pin + 100).status, 'forming');
  assert.equal(replayHistoryWindow(only, timeline, pin, '5m', pin + step + 1).status, 'gap');
  const stale = replayTimeline(only, pin + step, '5m');
  assert.equal(stale.step(-1), -1);
  assert.equal(replayHistoryWindow(only, stale, pin + step, '5m').status, 'missing');
  for (const flags of [{isPartial:true}, {isClosed:false}, {hasConflict:true}, {hasGap:true}]) {
    const disputed = [...bars];
    disputed[2] = {...bars[2], ...flags};
    const blocked = replayTimeline(disputed, pin, '5m');
    assert.equal(blocked.step(1), -1);
    assert.equal(blocked.step(5), -1);
    assert.equal(blocked.canSeek(4), false);
  }
});

test('display, export, clear preview and reversible edits share the replay scope without storage writes', () => {
  const before = {...drawing, id:'before', points:drawing.points.map(p=>({...p, time:p.time-step}))};
  const after = {...drawing, id:'after', points:drawing.points.map(p=>({...p, time:p.time+2*step}))};
  const crossing = {...drawing, id:'crossing', points:[drawing.points[0], after.points[1]]};
  const locked = {...drawing, id:'locked', locked:true};
  const linked = {...drawing, id:'linked', timeframe:'4h' as const};
  const source = [before, drawing, after, crossing, locked, linked, {...drawing, symbol:'SOL'}];
  for (const hasEvidence of [false,true]) {
    const access = drawingAccess(source, 'BTC', '5m', false, pin, hasEvidence);
    const allowed = hasEvidence ? [before, drawing, locked] : [];
    assert.deepEqual(access.visible, allowed);
    assert.deepEqual(parseDrawings(serializeDrawings(access.visible, 'BTC'), 'BTC'), allowed);
    assert.deepEqual(access.clear.map(c=>c.before), allowed.filter(d=>!d.locked));
    assert.equal(access.allows(reverseChanges(access.clear)), hasEvidence);
    for (const hidden of [after, crossing, linked]) {
      const batch = [{before:drawing, after:hidden}];
      assert.equal(access.allows(batch), false);
      assert.equal(access.allows(reverseChanges(batch)), false);
      assert.equal(access.allows([...access.clear, {before:hidden, after:null}]), false);
    }
  }
  assert.deepEqual(drawingAccess(source, 'BTC', '5m', true, pin, true).visible, [before, drawing, locked, linked]);
});
