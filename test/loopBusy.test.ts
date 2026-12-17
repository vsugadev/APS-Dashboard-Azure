/** v0.62.0 — "server busy" (event-loop delay) for the [Perf] lines. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LoopBusy } from '../src/api/loopBusy';

test('server busy: longest block within the request time; hourly line with blocks over 1 s; old samples dropped', () => {
  let now = 1_000_000; const b = new LoopBusy(200, () => now);
  b.add(now - 30_000, 2500); b.add(now - 2000, 300); b.add(now - 500, 0);
  assert.equal(b.maxMs(5000), 300, 'only the last 5 s (+1 s)');
  assert.equal(b.maxMs(60_000), 2500);
  assert.equal(b.takeStats(), 'server busy: longest block 2.5 s, blocks over 1 s: 1');
  assert.equal(b.takeStats(), 'server busy: longest block 0.0 s, blocks over 1 s: 0', 'reset each hour');
  now += 700_000; b.add(now, 10); assert.equal(b.maxMs(3_600_000), 10, 'older than 10 min dropped');
});
