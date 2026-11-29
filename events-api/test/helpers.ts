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
  reason?: string | null;
  endedAt?: string | null;
}

export interface SessionMessage {
  kind: 'started' | 'stopped';
  startedAt: string;
  endedAt: string | null;
}

export function buildTestApp(
  rules: Rules = defaultRules,
  options: {
    failing?: boolean;
    playbackUrl?: string;
    liveUrl?: string;
    remoteUrl?: string;
    databasePath?: string;
    now?: Date;
  } = {},
) {
  const alerts: SentAlert[] = [];
  const sessionMessages: SessionMessage[] = [];
  let current = options.now ?? start;
  const app = buildApp({
    rules,
    notifier: {
      async alert(event) {
        if (options.failing) throw new Error('Discord is down');
        alerts.push(event);
      },
      async sessionStarted(session) {
        sessionMessages.push({ kind: 'started', ...session });
      },
      async sessionStopped(session) {
        sessionMessages.push({ kind: 'stopped', ...session });
      },
    },
    watchdogIntervalMs: 0,
    playbackUrl: options.playbackUrl,
    liveUrl: options.liveUrl,
    remoteUrl: options.remoteUrl,
    now: () => current,
    databasePath: options.databasePath ?? ':memory:',
  });

  return {
    app,
    alerts,
    sessionMessages,
    setNow(date: Date) {
      current = date;
    },
    async report(body: object) {
      return app.inject({ method: 'POST', url: '/events', payload: body });
    },
    async update(id: string, body: object = {}) {
      return app.inject({ method: 'PATCH', url: `/events/${id}`, payload: body });
    },
    async heartbeat(streamOk: boolean) {
      return app.inject({ method: 'POST', url: '/heartbeat', payload: { streamOk } });
    },
    async get(url: string) {
      return (await app.inject({ method: 'GET', url })).json();
    },
    async list() {
      const response = await app.inject({ method: 'GET', url: '/events' });
      return response.json() as Array<Record<string, unknown>>;
    },
  };
}
