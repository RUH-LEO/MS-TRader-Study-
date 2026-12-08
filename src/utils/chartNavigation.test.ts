import assert from 'node:assert/strict';
import test from 'node:test';
import { barAtOrBefore, zoomPrice, zoomTime } from '../components/chartNavigation';
import { displayPointLabels } from '../components/chartMarkRenderer';

test('Price zoom preserves the quote at the cursor with an independent vertical range', () => {
  const input = { min: 100, max: 200 };
  assert.deepEqual(zoomPrice(input, 0.25, 0.5), { min: 137.5, max: 187.5 });
  assert.deepEqual(input, { min: 100, max: 200 });
  assert.equal(zoomPrice(input, 0, 0.5).max, 200);
  assert.equal(zoomPrice(input, 1, 0.5).min, 100);
});

test('Time zoom preserves the bar beneath the pointer at live edge and in history', () => {
  for (const end of [800, 1000]) {
    const start = end - 120;
    for (const fraction of [0.05, 0.25, 0.7, 0.95]) {
      const { bars, end: nextEnd } = zoomTime(1000, start, end, 120, fraction, 0.7);
      assert.ok(Math.abs(nextEnd - bars + fraction * bars - (start + fraction * 120)) <= 0.5);
    }
  }
  const first = zoomTime(80, 0, 80, 120, 0, 3);
  assert.equal(first.end, 80);
});

test('A paused time anchor stays on its bar as live bars append or history is prepended', () => {
  const times = [10, 20, 30].map((openTime) => ({ openTime }));
  const after = [{ openTime: 0 }, ...times, { openTime: 40 }];
  assert.equal(times[barAtOrBefore(times, 21)].openTime, 20);
  assert.equal(after[barAtOrBefore(after, 21)].openTime, 20);
  assert.equal(barAtOrBefore([], 21), -1);
});

test('Local promotion and parent rollover retain distinct display names', () => {
  assert.equal(displayPointLabels(['C', 'C→1']), 'C.1');
  assert.equal(displayPointLabels(['D', 'D→2']), 'D.2');
  assert.equal(displayPointLabels(['3', '3·1']), '3.1');
});
