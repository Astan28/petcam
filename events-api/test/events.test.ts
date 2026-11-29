import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { at, buildTestApp, defaultRules, start } from './helpers.ts';

test('a reported event is stored and listed as ongoing', async () => {
  const api = buildTestApp();

  const response = await api.report({
    type: 'barking',
    startedAt: start.toISOString(),
    confidence: 0.9,
  });
  const events = await api.list();

  assert.equal(response.statusCode, 201);
  assert.equal(response.json().decision, 'log-only');
  assert.equal(events.length, 1);
  assert.deepEqual(events[0], {
    id: response.json().id,
    type: 'barking',
    startedAt: start.toISOString(),
    endedAt: null,
    confidence: 0.9,
    alerted: false,
    reason: null,
    zone: null,
    footageUrl: null,
  });
  await api.app.close();
});

test('a forbidden-zone event keeps the name of the zone the dog is in', async () => {
  const api = buildTestApp();

  await api.report({ type: 'forbidden-zone', startedAt: start.toISOString(), confidence: 0.6, zone: 'sofa' });
  const events = await api.list();

  assert.equal(events[0].zone, 'sofa');
  await api.app.close();
});

test('a database made before zones existed keeps its events and takes zone names', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'petcam-test-'));
  const databasePath = join(dir, 'petcam.db');
  try {
    const old = new DatabaseSync(databasePath);
    old.exec(`create table events (id text primary key, type text not null, started_at text not null,
      ended_at text, confidence real not null, alerted integer not null default 0, reason text)`);
    old.prepare('insert into events values (?, ?, ?, ?, ?, ?, ?)').run('old', 'barking', at(-60).toISOString(), at(-50).toISOString(), 0.7, 0, null);
    old.close();

    const api = buildTestApp(undefined, { databasePath });
    await api.report({ type: 'forbidden-zone', startedAt: start.toISOString(), confidence: 0.6, zone: 'sofa' });
    const events = await api.list();
    await api.app.close();

    assert.deepEqual(
      events.map((event) => [event.id === 'old' ? 'old' : 'new', event.zone]),
      [['new', 'sofa'], ['old', null]],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a heartbeat after the threshold sends one alert and marks the event as alerted', async () => {
  const api = buildTestApp();
  const created = await api.report({ type: 'barking', startedAt: start.toISOString(), confidence: 0.9 });
  const { id } = created.json();

  api.setNow(at(25));
  const heartbeat = await api.update(id);
  const events = await api.list();

  assert.equal(heartbeat.statusCode, 200);
  assert.equal(heartbeat.json().decision, 'alert');
  assert.deepEqual(api.alerts.map((alert) => alert.id), [id]);
  assert.equal(events[0].alerted, true);
  await api.app.close();
});

test('an update with endedAt closes the event and can raise its confidence', async () => {
  const api = buildTestApp();
  const { id } = (await api.report({ type: 'barking', startedAt: start.toISOString(), confidence: 0.6 })).json();

  api.setNow(at(8));
  await api.update(id, { endedAt: at(8).toISOString(), confidence: 0.8 });
  const events = await api.list();

  assert.equal(events[0].endedAt, at(8).toISOString());
  assert.equal(events[0].confidence, 0.8);
  await api.app.close();
});

test('an event whose type is switched off is discarded and not stored', async () => {
  const api = buildTestApp({
    ...defaultRules,
    barking: { ...defaultRules.barking, mode: 'off' },
  });

  const response = await api.report({ type: 'barking', startedAt: start.toISOString(), confidence: 0.9 });
  const events = await api.list();

  assert.equal(response.statusCode, 201);
  assert.equal(response.json().decision, 'discard');
  assert.equal(response.json().id, undefined);
  assert.deepEqual(events, []);
  await api.app.close();
});

test('an event that already qualifies when reported alerts immediately', async () => {
  const api = buildTestApp({
    ...defaultRules,
    crash: { ...defaultRules.crash, thresholdSeconds: 0 },
  });

  const response = await api.report({ type: 'crash', startedAt: start.toISOString(), confidence: 0.95 });
  const events = await api.list();

  assert.equal(response.json().decision, 'alert');
  assert.deepEqual(api.alerts.map((alert) => alert.id), [response.json().id]);
  assert.equal(events[0].alerted, true);
  await api.app.close();
});

test('repeated heartbeats on a long event alert only once', async () => {
  const api = buildTestApp();
  const { id } = (await api.report({ type: 'barking', startedAt: start.toISOString(), confidence: 0.9 })).json();

  for (const seconds of [25, 30, 35, 40]) {
    api.setNow(at(seconds));
    await api.update(id);
  }

  assert.equal(api.alerts.length, 1);
  await api.app.close();
});

test('a report with an unknown type, a missing time or a bad confidence is rejected', async () => {
  const api = buildTestApp();
  const good = { type: 'barking', startedAt: start.toISOString(), confidence: 0.9 };

  const unknownType = await api.report({ ...good, type: 'meowing' });
  const missingStart = await api.report({ type: good.type, confidence: good.confidence });
  const badConfidence = await api.report({ ...good, confidence: 7 });

  assert.deepEqual(
    [unknownType.statusCode, missingStart.statusCode, badConfidence.statusCode],
    [400, 400, 400],
  );
  assert.deepEqual(await api.list(), []);
  await api.app.close();
});

test('updating an event that does not exist is a 404, and a bad update body is a 400', async () => {
  const api = buildTestApp();
  const { id } = (await api.report({ type: 'barking', startedAt: start.toISOString(), confidence: 0.9 })).json();

  const unknown = await api.update('no-such-event');
  const badEnd = await api.update(id, { endedAt: 'yesterday-ish' });

  assert.deepEqual([unknown.statusCode, badEnd.statusCode], [404, 400]);
  await api.app.close();
});

test('when the notifier fails, the event is still stored and the request still succeeds', async () => {
  const api = buildTestApp({
    ...defaultRules,
    crash: { ...defaultRules.crash, thresholdSeconds: 0 },
  }, { failing: true });

  const response = await api.report({ type: 'crash', startedAt: start.toISOString(), confidence: 0.95 });
  const events = await api.list();

  assert.equal(response.statusCode, 201);
  assert.equal(response.json().decision, 'alert');
  assert.equal(events.length, 1);
  await api.app.close();
});

test('a system event alerts when it starts and again when it ends', async () => {
  const api = buildTestApp();

  const down = await api.report({ type: 'system', startedAt: start.toISOString(), confidence: 1 });
  api.setNow(at(90));
  await api.update(down.json().id, { endedAt: at(90).toISOString() });

  assert.equal(down.json().decision, 'alert');
  assert.equal(api.alerts.length, 2);
  await api.app.close();
});

test('listed events link to their footage: a fixed window while ongoing, the event plus 10 s around it once ended', async () => {
  const api = buildTestApp(defaultRules, { playbackUrl: 'http://petcam-laptop:9996' });
  const { id } = (await api.report({ type: 'barking', startedAt: start.toISOString(), confidence: 0.9 })).json();
  await api.report({ type: 'crash', startedAt: at(100).toISOString(), confidence: 0.9 });
  const ongoing = await api.list();

  await api.update(id, { endedAt: at(25).toISOString() });
  const ended = await api.list();

  assert.equal(
    ongoing.find((e) => e.type === 'barking')!.footageUrl,
    'http://petcam-laptop:9996/get?path=dog&start=2026-12-25T11%3A59%3A50.000Z&duration=70',
  );
  assert.equal(
    ended.find((e) => e.type === 'barking')!.footageUrl,
    'http://petcam-laptop:9996/get?path=dog&start=2026-12-25T11%3A59%3A50.000Z&duration=45',
  );
  await api.app.close();
});

test('without a playback address, and for system events, the footage link is empty', async () => {
  const api = buildTestApp();
  await api.report({ type: 'barking', startedAt: start.toISOString(), confidence: 0.9 });
  const withPlayback = buildTestApp(defaultRules, { playbackUrl: 'http://petcam-laptop:9996' });
  await withPlayback.report({ type: 'system', startedAt: start.toISOString(), confidence: 1 });

  assert.equal((await api.list())[0].footageUrl, null);
  assert.equal((await withPlayback.list())[0].footageUrl, null);
  await api.app.close();
  await withPlayback.app.close();
});
