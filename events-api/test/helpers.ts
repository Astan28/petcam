import { buildApp } from '../src/app.ts';
import type { AlertRule, Rules } from '../src/alert-policy.ts';

export const start = new Date('2026-12-25T12:00:00Z');
export const at = (seconds: number) => new Date(start.getTime() + seconds * 1000);

const alertRule: AlertRule = { mode: 'alert', thresholdSeconds: 20, minGapSeconds: 600 };

export const defaultRules: Rules = {
  barking: alertRule,
  'forbidden-zone': alertRule,
  crash: alertRule,
};

export interface SentAlert {
  id: string;
  type: string;
}

export function buildTestApp(rules: Rules = defaultRules, options: { failing?: boolean } = {}) {
  const alerts: SentAlert[] = [];
  let current = start;
  const app = buildApp({
    rules,
    notifier: {
      async alert(event) {
        if (options.failing) throw new Error('Discord is down');
        alerts.push(event);
      },
    },
    now: () => current,
    databasePath: ':memory:',
  });

  return {
    app,
    alerts,
    setNow(date: Date) {
      current = date;
    },
    async report(body: object) {
      return app.inject({ method: 'POST', url: '/events', payload: body });
    },
    async update(id: string, body: object = {}) {
      return app.inject({ method: 'PATCH', url: `/events/${id}`, payload: body });
    },
    async list() {
      const response = await app.inject({ method: 'GET', url: '/events' });
      return response.json() as Array<Record<string, unknown>>;
    },
  };
}
