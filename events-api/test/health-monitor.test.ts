import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHealthMonitor } from '../src/health-monitor.ts';

const start = new Date('2026-12-25T12:00:00Z');
const at = (seconds: number) => new Date(start.getTime() + seconds * 1000);

test('a detector that keeps sending heartbeats raises nothing', () => {
  const monitor = createHealthMonitor(start);

  const changes = [
    ...monitor.heartbeat(at(5), true),
    ...monitor.check(at(10)),
    ...monitor.heartbeat(at(10), true),
    ...monitor.check(at(35)),
  ];

  assert.deepEqual(changes, []);
});

test('30 s without a heartbeat opens one detector-down problem, dated from the last sign of life', () => {
  const monitor = createHealthMonitor(start);
  monitor.heartbeat(at(10), true);

  const before = monitor.check(at(39));
  const after = monitor.check(at(40));
  const again = monitor.check(at(60));

  assert.deepEqual(before, []);
  assert.deepEqual(after, [{ change: 'open', reason: 'detector-down', at: at(10) }]);
  assert.deepEqual(again, []);
});

test('the first heartbeat after the detector went quiet closes the problem at once', () => {
  const monitor = createHealthMonitor(start);
  monitor.check(at(30));

  const back = monitor.heartbeat(at(45), true);
  const later = monitor.check(at(50));

  assert.deepEqual(back, [{ change: 'close', reason: 'detector-down', at: at(45) }]);
  assert.deepEqual(later, []);
});

test('the stream reported lost for 60 s opens a stream-lost problem, dated from the first report', () => {
  const monitor = createHealthMonitor(start);
  const changes: unknown[] = [];

  for (let seconds = 5; seconds <= 70; seconds += 5) {
    changes.push(...monitor.heartbeat(at(seconds), seconds < 10));
    changes.push(...monitor.check(at(seconds)));
  }

  assert.deepEqual(changes, [{ change: 'open', reason: 'stream-lost', at: at(10) }]);
});

test('a short stream hiccup raises nothing, and the stream coming back closes an open problem', () => {
  const hiccup = createHealthMonitor(start);
  hiccup.heartbeat(at(5), false);
  hiccup.heartbeat(at(30), true);
  const afterHiccup = [...hiccup.check(at(30)), ...hiccup.heartbeat(at(70), true), ...hiccup.check(at(70))];

  const outage = createHealthMonitor(start);
  outage.heartbeat(at(5), false);
  outage.heartbeat(at(30), false);
  outage.heartbeat(at(60), false);
  outage.check(at(65));
  const recovered = outage.heartbeat(at(80), true);

  assert.deepEqual(afterHiccup, []);
  assert.deepEqual(recovered, [{ change: 'close', reason: 'stream-lost', at: at(80) }]);
});

test('while the detector is silent, a stale lost-stream report does not raise a second problem', () => {
  const monitor = createHealthMonitor(start);
  monitor.heartbeat(at(5), false);

  const changes = [...monitor.check(at(35)), ...monitor.check(at(70)), ...monitor.check(at(120))];

  assert.deepEqual(changes, [{ change: 'open', reason: 'detector-down', at: at(5) }]);
});

test('the status says whether the detector and the stream are fine, and when the last heartbeat came', () => {
  const monitor = createHealthMonitor(start);
  const beforeAnyHeartbeat = monitor.status();
  monitor.heartbeat(at(5), false);
  const streamTrouble = monitor.status();
  monitor.check(at(40));
  const detectorSilent = monitor.status();

  assert.deepEqual(beforeAnyHeartbeat, { detector: 'waiting', stream: 'unknown', lastHeartbeatAt: null });
  assert.deepEqual(streamTrouble, { detector: 'ok', stream: 'lost', lastHeartbeatAt: at(5).toISOString() });
  assert.deepEqual(detectorSilent, { detector: 'down', stream: 'unknown', lastHeartbeatAt: at(5).toISOString() });
});
