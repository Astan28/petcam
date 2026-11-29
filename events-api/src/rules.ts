import { existsSync, readFileSync } from 'node:fs';
import type { Rules, UserEventType } from './alert-policy.ts';

const eventTypes: UserEventType[] = ['barking', 'forbidden-zone', 'crash'];
const modes = ['alert', 'log-only', 'off'];
const fields = ['mode', 'thresholdSeconds', 'minGapSeconds'];

export function parseRules(text: string): Rules {
  return checkRules(parseJson(text));
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`rules: not valid JSON (${(error as Error).message})`);
  }
}

function checkRules(parsed: unknown): Rules {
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

/**
 * Her own rules file (not in git, so updates never touch it) over the defaults that come with
 * PetCam: a rule or field her file leaves out takes its default, and with no file of her own the
 * defaults are used as they are.
 */
export function loadRules(path: string, defaultsPath?: string): Rules {
  if (!defaultsPath) return parseRules(readFileSync(path, 'utf8'));
  const defaults = parseJson(readFileSync(defaultsPath, 'utf8'));
  if (!existsSync(path)) return checkRules(defaults);
  return checkRules(merge(defaults, parseJson(readFileSync(path, 'utf8'))));
}

function merge(defaults: unknown, own: unknown): unknown {
  if (!isObject(defaults) || !isObject(own)) return own;
  const merged: Record<string, unknown> = { ...defaults };
  for (const [key, value] of Object.entries(own)) merged[key] = merge(defaults[key], value);
  return merged;
}
