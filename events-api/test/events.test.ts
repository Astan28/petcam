import assert from 'node:assert/strict';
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
  });
  await api.app.close();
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
