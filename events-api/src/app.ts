import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyServerOptions } from 'fastify';
import { createAlertPolicy, type EventType, type Rules } from './alert-policy.ts';
import { createEventStore, type StoredEvent } from './event-store.ts';

export interface Notifier {
  alert(event: StoredEvent): Promise<void>;
}

export interface AppDeps {
  rules: Rules;
  notifier: Notifier;
  now: () => Date;
  databasePath: string;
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
    },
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

  async function sendAlert(event: StoredEvent) {
    try {
      await deps.notifier.alert({ ...event, alerted: true });
      store.markAlerted(event.id);
    } catch (error) {
      app.log.error({ err: error, eventId: event.id }, 'alert could not be sent');
    }
  }

  app.addHook('onClose', async () => store.close());

  app.get('/health', async () => ({ status: 'ok' }));

  app.post('/events', { schema: reportSchema }, async (request, reply) => {
    const body = request.body as { type: EventType; startedAt: string; confidence: number };
    const event: StoredEvent = {
      id: randomUUID(),
      type: body.type,
      startedAt: body.startedAt,
      endedAt: null,
      confidence: body.confidence,
      alerted: false,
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
    const event = store.get(id)!;
    const decision = policy.evaluate(
      {
        id,
        type: event.type as EventType,
        startedAt: new Date(event.startedAt),
        ...(event.endedAt && { endedAt: new Date(event.endedAt) }),
      },
      deps.now(),
    );
    if (decision === 'alert') await sendAlert(event);
    return reply.send({ id, decision });
  });

  app.get('/events', async () => store.list());

  return app;
}
