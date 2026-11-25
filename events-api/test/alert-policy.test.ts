import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAlertPolicy, type AlertRule, type Rules } from '../src/alert-policy.ts';

const start = new Date('2026-12-25T12:00:00Z');
const at = (seconds: number) => new Date(start.getTime() + seconds * 1000);

const alertRule: AlertRule = { mode: 'alert', thresholdSeconds: 20, minGapSeconds: 600 };

function rulesWith(overrides: Partial<Rules> = {}): Rules {
  return {
    barking: alertRule,
    'forbidden-zone': alertRule,
    crash: alertRule,
    ...overrides,
  };
}

test('an event type whose rule is off is discarded', () => {
  const policy = createAlertPolicy(rulesWith({ barking: { ...alertRule, mode: 'off' } }));

  const decision = policy.evaluate({ id: 'e1', type: 'barking', startedAt: start }, at(60));

  assert.equal(decision, 'discard');
});

test('an event type whose rule is log only is logged without an alert', () => {
  const policy = createAlertPolicy(rulesWith({ crash: { ...alertRule, mode: 'log-only' } }));

  const decision = policy.evaluate({ id: 'e1', type: 'crash', startedAt: start }, at(60));

  assert.equal(decision, 'log-only');
});

test('an ongoing event alerts once it has lasted as long as the threshold', () => {
  const policy = createAlertPolicy(rulesWith());

  const decision = policy.evaluate({ id: 'e1', type: 'barking', startedAt: start }, at(20));

  assert.equal(decision, 'alert');
});

test('an ongoing event that has not reached the threshold is only logged', () => {
  const policy = createAlertPolicy(rulesWith());

  const decision = policy.evaluate({ id: 'e1', type: 'barking', startedAt: start }, at(19));

  assert.equal(decision, 'log-only');
});

test('an event that ended before the threshold is only logged, even when evaluated later', () => {
  const policy = createAlertPolicy(rulesWith());

  const decision = policy.evaluate(
    { id: 'e1', type: 'barking', startedAt: start, endedAt: at(5) },
    at(120),
  );

  assert.equal(decision, 'log-only');
});

test('one long event alerts only once, however many updates follow', () => {
  const policy = createAlertPolicy(rulesWith());
  const event = { id: 'e1', type: 'barking', startedAt: start } as const;

  const first = policy.evaluate(event, at(20));
  const second = policy.evaluate(event, at(30));
  const third = policy.evaluate({ ...event, endedAt: at(40) }, at(40));

  assert.deepEqual([first, second, third], ['alert', 'log-only', 'log-only']);
});

test('a second event of the same type inside the minimum gap is only logged', () => {
  const policy = createAlertPolicy(rulesWith());

  const first = policy.evaluate({ id: 'e1', type: 'barking', startedAt: start }, at(20));
  const second = policy.evaluate({ id: 'e2', type: 'barking', startedAt: at(100) }, at(130));

  assert.deepEqual([first, second], ['alert', 'log-only']);
});

test('the same type alerts again once the minimum gap has passed', () => {
  const policy = createAlertPolicy(rulesWith());

  const first = policy.evaluate({ id: 'e1', type: 'barking', startedAt: start }, at(20));
  const later = policy.evaluate({ id: 'e2', type: 'barking', startedAt: at(700) }, at(720));

  assert.deepEqual([first, later], ['alert', 'alert']);
});

test('the minimum gap applies to each event type separately', () => {
  const policy = createAlertPolicy(rulesWith());

  const barking = policy.evaluate({ id: 'e1', type: 'barking', startedAt: start }, at(20));
  const crash = policy.evaluate({ id: 'e2', type: 'crash', startedAt: at(30) }, at(50));

  assert.deepEqual([barking, crash], ['alert', 'alert']);
});

test('an event held back by the gap can still alert on a later update once the gap ends', () => {
  const policy = createAlertPolicy(rulesWith());
  const second = { id: 'e2', type: 'barking', startedAt: at(100) } as const;

  policy.evaluate({ id: 'e1', type: 'barking', startedAt: start }, at(20));
  const insideGap = policy.evaluate(second, at(130));
  const afterGap = policy.evaluate(second, at(620));

  assert.deepEqual([insideGap, afterGap], ['log-only', 'alert']);
});

test('a system event alerts immediately and only once while it is ongoing', () => {
  const policy = createAlertPolicy(rulesWith());
  const outage = { id: 's1', type: 'system', startedAt: start } as const;

  const first = policy.evaluate(outage, at(0));
  const update = policy.evaluate(outage, at(30));

  assert.deepEqual([first, update], ['alert', 'log-only']);
});

test('a system event alerts a second time, once, when it ends', () => {
  const policy = createAlertPolicy(rulesWith());
  const outage = { id: 's1', type: 'system', startedAt: start } as const;
  const recovered = { ...outage, endedAt: at(90) };

  const down = policy.evaluate(outage, at(0));
  const up = policy.evaluate(recovered, at(90));
  const repeat = policy.evaluate(recovered, at(100));

  assert.deepEqual([down, up, repeat], ['alert', 'alert', 'log-only']);
});

test('system events have no minimum gap, so two outages in a row both alert', () => {
  const policy = createAlertPolicy(rulesWith());

  const first = policy.evaluate({ id: 's1', type: 'system', startedAt: start }, at(0));
  const second = policy.evaluate({ id: 's2', type: 'system', startedAt: at(5) }, at(5));

  assert.deepEqual([first, second], ['alert', 'alert']);
});
