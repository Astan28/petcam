export type AlertMode = 'alert' | 'log-only' | 'off';
export type UserEventType = 'barking' | 'forbidden-zone' | 'crash';
export type EventType = UserEventType | 'system';

export interface AlertRule {
  mode: AlertMode;
  thresholdSeconds: number;
  minGapSeconds: number;
}

export type Rules = Record<UserEventType, AlertRule>;

export interface PetEvent {
  id: string;
  type: EventType;
  startedAt: Date;
  endedAt?: Date;
}

export type Decision = 'alert' | 'log-only' | 'discard';

export function createAlertPolicy(rules: Rules) {
  const alerted = new Set<string>();
  const recoveryAlerted = new Set<string>();
  const lastAlertAt = new Map<EventType, Date>();

  return {
    evaluate(event: PetEvent, now: Date): Decision {
      if (event.type === 'system') {
        if (event.endedAt && !recoveryAlerted.has(event.id)) {
          alerted.add(event.id);
          recoveryAlerted.add(event.id);
          return 'alert';
        }
        if (alerted.has(event.id)) return 'log-only';
        alerted.add(event.id);
        return 'alert';
      }
      const rule = rules[event.type];
      if (rule.mode === 'off') return 'discard';
      if (rule.mode !== 'alert') return 'log-only';
      if (alerted.has(event.id)) return 'log-only';
      const until = event.endedAt ?? now;
      const lastedSeconds = (until.getTime() - event.startedAt.getTime()) / 1000;
      if (lastedSeconds < rule.thresholdSeconds) return 'log-only';
      const last = lastAlertAt.get(event.type);
      if (last && (now.getTime() - last.getTime()) / 1000 < rule.minGapSeconds) return 'log-only';
      alerted.add(event.id);
      lastAlertAt.set(event.type, now);
      return 'alert';
    },
  };
}
