import { readFileSync } from 'node:fs';
import type { Rules, UserEventType } from './alert-policy.ts';

const eventTypes: UserEventType[] = ['barking', 'forbidden-zone', 'crash'];
const modes = ['alert', 'log-only', 'off'];
const fields = ['mode', 'thresholdSeconds', 'minGapSeconds'];

export function parseRules(text: string): Rules {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`rules: not valid JSON (${(error as Error).message})`);
  }
  if (!isObject(parsed)) throw new Error('rules: the file must be a JSON object with one rule per event type');
  const data = parsed;
  if ('system' in data) {
    throw new Error('rules: "system" cannot have a rule; system events always alert');
  }
  for (const key of Object.keys(data)) {
    if (!(eventTypes as string[]).includes(key)) {
      throw new Error(`rules: unknown event type "${key}"; expected ${eventTypes.join(', ')}`);
    }
  }
  for (const type of eventTypes) {
    if (!(type in data)) throw new Error(`rules: missing a rule for "${type}"`);
    const rule = data[type];
    if (!isObject(rule)) throw new Error(`rules: "${type}" must be an object with ${fields.join(', ')}`);
    for (const field of Object.keys(rule)) {
      if (!fields.includes(field)) {
        throw new Error(`rules: unknown field ${type}.${field}; expected ${fields.join(', ')}`);
      }
    }
    if (!modes.includes(rule.mode as string)) {
      throw new Error(`rules: ${type}.mode must be one of ${modes.join(', ')}, not ${JSON.stringify(rule.mode)}`);
    }
    for (const field of ['thresholdSeconds', 'minGapSeconds']) {
      const value = rule[field];
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        throw new Error(`rules: ${type}.${field} must be a number of seconds, 0 or more, not ${JSON.stringify(value)}`);
      }
    }
  }
  return data as Rules;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function loadRules(path: string): Rules {
  return parseRules(readFileSync(path, 'utf8'));
}
