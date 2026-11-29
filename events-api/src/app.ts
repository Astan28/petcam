import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyServerOptions } from 'fastify';
import { createAlertPolicy, type EventType, type Rules } from './alert-policy.ts';
import { createEventStore, type StoredEvent } from './event-store.ts';
import { footageUrl } from './footage.ts';
import { createHealthMonitor, type HealthChange, type SystemReason } from './health-monitor.ts';

declare module 'fastify' {
  interface FastifyInstance {
    /** Checks for a silent detector or a lost stream; the watchdog timer calls it. */
    runHealthCheck(): Promise<void>;
  }
}

export interface Session {
  startedAt: string;
  endedAt: string | null;
}

export interface Notifier {
  alert(event: StoredEvent): Promise<void>;
  sessionStarted(session: Session): Promise<void>;
  sessionStopped(session: Session): Promise<void>;
}

export interface AppDeps {
  rules: Rules;
  notifier: Notifier;
  now: () => Date;
  databasePath: string;
  /** How often to check for a silent detector or a lost stream. 0 turns the timer off (tests). */
  watchdogIntervalMs?: number;
  /** MediaMTX playback server as the viewers reach it; without it events have no footage link. */
  playbackUrl?: string;
  /** MediaMTX live player page as the viewers reach it. */
  liveUrl?: string;
  /** Where phones open PetCam (the laptop's Tailscale address), for the "Open on your phone" page. */
  remoteUrl?: string;
}

const eventTypes = ['barking', 'forbidden-zone', 'crash', 'system'];

const reportSchema = {
  body: {
    type: 'object',
    required: ['type', 'startedAt', 'confidence'],
    additionalProperties: false,
    properties: {
      type: { enum: eventTypes },
      startedAt: { type: 'string', format: 'date-time' },
      confidence: { type: 'number', minimum: 0, maximum: 1 },
      zone: { type: 'string', minLength: 1, maxLength: 40 },
    },
  },
};

const heartbeatSchema = {
  body: {
    type: 'object',
    required: ['streamOk'],
    additionalProperties: false,
    properties: { streamOk: { type: 'boolean' } },
  },
};

const updateSchema = {
  body: {
    type: ['object', 'null'],
    additionalProperties: false,
    properties: {
      endedAt: { type: 'string', format: 'date-time' },
      confidence: { type: 'number', minimum: 0, maximum: 1 },
    },
  },
};

export function buildApp(deps: AppDeps, options: FastifyServerOptions = {}) {
  const app = Fastify(options);
  const store = createEventStore(deps.databasePath);
  const policy = createAlertPolicy(deps.rules);
  const session: Session = { startedAt: deps.now().toISOString(), endedAt: null };
  const sessionId = store.startSession(session.startedAt);
  const monitor = createHealthMonitor(new Date(session.startedAt));

  /** Session messages are a courtesy: a failure is logged and never stops the API. */
  async function tell(send: () => Promise<void>, what: string) {
    try {
      await send();
    } catch (error) {
      app.log.error({ err: error }, `${what} message could not be sent`);
    }
  }

  async function sendAlert(event: StoredEvent) {
    try {
      await deps.notifier.alert({ ...event, alerted: true });
      store.markAlerted(event.id);
    } catch (error) {
      app.log.error({ err: error, eventId: event.id }, 'alert could not be sent');
    }
  }

  /** Runs the alert policy for a stored event as it stands now, and alerts if it says so. */
  async function reevaluate(event: StoredEvent) {
    const decision = policy.evaluate(
      {
        id: event.id,
        type: event.type as EventType,
        startedAt: new Date(event.startedAt),
        ...(event.endedAt && { endedAt: new Date(event.endedAt) }),
      },
      deps.now(),
    );
    if (decision === 'alert') await sendAlert(event);
    return decision;
  }

  const openSystemEvents = new Map<SystemReason, string>();

  async function applyHealthChanges(changes: HealthChange[]) {
    for (const change of changes) {
      if (change.change === 'open') {
        const event: StoredEvent = {
          id: randomUUID(),
          type: 'system',
          startedAt: change.at.toISOString(),
          endedAt: null,
          confidence: 1,
          alerted: false,
          reason: change.reason,
          zone: null,
        };
        store.insert(event);
        openSystemEvents.set(change.reason, event.id);
        await reevaluate(event);
      } else {
        const id = openSystemEvents.get(change.reason);
        if (!id) continue;
        openSystemEvents.delete(change.reason);
        store.update(id, { endedAt: change.at.toISOString() });
        await reevaluate(store.get(id)!);
      }
    }
  }

  app.decorate('runHealthCheck', async () => applyHealthChanges(monitor.check(deps.now())));

  const interval = deps.watchdogIntervalMs ?? 5000;
  const timer = interval > 0 ? setInterval(() => void app.runHealthCheck(), interval) : undefined;

  app.addHook('onReady', async () => tell(() => deps.notifier.sessionStarted({ ...session }), 'session started'));

  app.addHook('onClose', async () => {
    clearInterval(timer);
    session.endedAt = deps.now().toISOString();
    store.endSession(sessionId, session.endedAt);
    await tell(() => deps.notifier.sessionStopped({ ...session }), 'session stopped');
    store.close();
  });

  app.get('/health', async () => ({ status: 'ok' }));

  app.post('/events', { schema: reportSchema }, async (request, reply) => {
    const body = request.body as { type: EventType; startedAt: string; confidence: number; zone?: string };
    const event: StoredEvent = {
      id: randomUUID(),
      type: body.type,
      startedAt: body.startedAt,
      endedAt: null,
      confidence: body.confidence,
      alerted: false,
      reason: null,
      zone: body.zone ?? null,
    };
    const decision = policy.evaluate(
      { id: event.id, type: body.type, startedAt: new Date(body.startedAt) },
      deps.now(),
    );
    if (decision === 'discard') return reply.code(201).send({ decision });
    store.insert(event);
    if (decision === 'alert') await sendAlert(event);
    return reply.code(201).send({ id: event.id, decision });
  });

  app.patch('/events/:id', { schema: updateSchema }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const changes = (request.body ?? {}) as { endedAt?: string; confidence?: number };
    if (!store.get(id)) return reply.code(404).send({ error: 'event not found' });
    store.update(id, changes);
    const decision = await reevaluate(store.get(id)!);
    return reply.send({ id, decision });
  });

  app.get('/events', async () =>
    store.list().map((event) => ({ ...event, footageUrl: footageUrl(deps.playbackUrl, event) })),
  );

  app.post('/heartbeat', { schema: heartbeatSchema }, async (request, reply) => {
    const { streamOk } = request.body as { streamOk: boolean };
    await applyHealthChanges(monitor.heartbeat(deps.now(), streamOk));
    return reply.code(204).send();
  });

  app.get('/status', async () => monitor.status());

  app.get('/session', async () => session);

  app.get('/config', async () => ({
    liveUrl: deps.liveUrl ?? null,
    footage: Boolean(deps.playbackUrl),
    remoteUrl: deps.remoteUrl ?? null,
  }));

  return app;
}
