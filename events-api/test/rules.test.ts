import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRules } from '../src/rules.ts';

const valid = {
  barking: { mode: 'alert', thresholdSeconds: 20, minGapSeconds: 600 },
  'forbidden-zone': { mode: 'log-only', thresholdSeconds: 5, minGapSeconds: 600 },
  crash: { mode: 'off', thresholdSeconds: 0, minGapSeconds: 60 },
};

const withChange = (change: object) => JSON.stringify({ ...valid, ...change });

test('a valid rules file gives one rule per event type', () => {
  const rules = parseRules(JSON.stringify(valid));

  assert.deepEqual(rules, {
    barking: { mode: 'alert', thresholdSeconds: 20, minGapSeconds: 600 },
    'forbidden-zone': { mode: 'log-only', thresholdSeconds: 5, minGapSeconds: 600 },
    crash: { mode: 'off', thresholdSeconds: 0, minGapSeconds: 60 },
  });
});

test('a rules file missing an event type is rejected and names the type', () => {
  const { crash, ...withoutCrash } = valid;

  assert.throws(() => parseRules(JSON.stringify(withoutCrash)), /crash/);
});

test('an unknown mode is rejected and the message says where', () => {
  const text = withChange({ barking: { ...valid.barking, mode: 'push' } });

  assert.throws(() => parseRules(text), /barking.*mode/);
});

test('a negative or non-numeric time is rejected and the message says which one', () => {
  const negativeGap = withChange({ crash: { ...valid.crash, minGapSeconds: -1 } });
  const textThreshold = withChange({ barking: { ...valid.barking, thresholdSeconds: '20' } });

  assert.throws(() => parseRules(negativeGap), /crash\.minGapSeconds/);
  assert.throws(() => parseRules(textThreshold), /barking\.thresholdSeconds/);
});

test('a rule for system events is rejected, because they cannot be turned off', () => {
  const text = withChange({ system: { mode: 'off', thresholdSeconds: 0, minGapSeconds: 0 } });

  assert.throws(() => parseRules(text), /system/);
});

test('an unknown event type or a misspelled field is rejected, not ignored', () => {
  const unknownType = withChange({ barkng: valid.barking });
  const misspelledField = withChange({ barking: { ...valid.barking, minGapSecond: 300 } });

  assert.throws(() => parseRules(unknownType), /barkng/);
  assert.throws(() => parseRules(misspelledField), /barking\.minGapSecond\b/);
});

test('text that is not a JSON object is rejected with a rules error', () => {
  assert.throws(() => parseRules('{ "barking": '), /^Error: rules: /);
  assert.throws(() => parseRules('[]'), /^Error: rules: /);
  assert.throws(() => parseRules(withChange({ crash: 'alert' })), /crash/);
});
