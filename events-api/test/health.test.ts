import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { at, buildTestApp, start } from './helpers.ts';

test('GET /health answers ok', async () => {
  const { app } = buildTestApp();
  const response = await app.inject({ method: 'GET', url: '/health' });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { status: 'ok' });
  await app.close();
});

test('a detector heartbeat is accepted and shows in the status', async () => {
  const api = buildTestApp();
  api.setNow(at(5));

  const response = await api.heartbeat(true);
  const status = await api.get('/status');

  assert.equal(response.statusCode, 204);
  assert.deepEqual(status, { detector: 'ok', stream: 'ok', lastHeartbeatAt: at(5).toISOString() });
  await api.app.close();
});

test('a silent detector becomes a stored system event with an alert, closed by the next heartbeat', async () => {
  const api = buildTestApp();
  await api.heartbeat(true);

  api.setNow(at(40));
  await api.app.runHealthCheck();
  const whileDown = await api.list();
  api.setNow(at(55));
  await api.heartbeat(true);
  const afterRecovery = await api.list();

  assert.equal(whileDown.length, 1);
  assert.deepEqual(
    { type: whileDown[0].type, reason: whileDown[0].reason, startedAt: whileDown[0].startedAt, endedAt: whileDown[0].endedAt },
    { type: 'system', reason: 'detector-down', startedAt: start.toISOString(), endedAt: null },
  );
  assert.equal(afterRecovery[0].endedAt, at(55).toISOString());
  assert.deepEqual(
    api.alerts.map((alert) => [alert.reason, alert.endedAt]),
    [['detector-down', null], ['detector-down', at(55).toISOString()]],
  );
  await api.app.close();
});

test('starting and stopping the API starts and ends a session, with a message each time', async () => {
  const api = buildTestApp();

  const session = await api.get('/session');
  api.setNow(at(3600));
  await api.app.close();

  assert.deepEqual(session, { startedAt: start.toISOString(), endedAt: null });
  assert.deepEqual(api.sessionMessages, [
    { kind: 'started', startedAt: start.toISOString(), endedAt: null },
    { kind: 'stopped', startedAt: start.toISOString(), endedAt: at(3600).toISOString() },
  ]);
});

test('stopping the API ends every event still open, without an alert, so nothing stays ongoing', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'petcam-test-'));
  const databasePath = join(dir, 'petcam.db');
  try {
    const first = buildTestApp(undefined, { databasePath });
    await first.heartbeat(true);
    first.setNow(at(10));
    await first.report({ type: 'barking', startedAt: at(10).toISOString(), confidence: 0.8 });
    first.setNow(at(40));
    await first.app.runHealthCheck();
    first.setNow(at(100));
    await first.app.close();

    const second = buildTestApp(undefined, { databasePath, now: at(200) });
    const events = await second.list();
    await second.app.close();

    assert.deepEqual(
      events.map((event) => [event.type, event.endedAt]).sort(),
      [['barking', at(100).toISOString()], ['system', at(100).toISOString()]],
    );
    // Only the problem's opening alert: the stop itself is told by the "PetCam stopped" message.
    assert.deepEqual(first.alerts.map((alert) => [alert.type, alert.endedAt ?? null]), [['system', null]]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the web app can ask where the live view is, whether footage can be played and where phones open PetCam', async () => {
  const configured = buildTestApp(undefined, {
    liveUrl: '/live/dog',
    playbackUrl: '/playback',
    remoteUrl: 'https://petcam.example.ts.net',
  });
  const bare = buildTestApp();

  assert.deepEqual(await configured.get('/config'), {
    liveUrl: '/live/dog',
    footage: true,
    remoteUrl: 'https://petcam.example.ts.net',
  });
  assert.deepEqual(await bare.get('/config'), { liveUrl: null, footage: false, remoteUrl: null });
  await configured.app.close();
  await bare.app.close();
});
