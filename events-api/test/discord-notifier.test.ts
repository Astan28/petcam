import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDiscordNotifier } from '../src/discord-notifier.ts';
import type { StoredEvent } from '../src/event-store.ts';

const webhookUrl = 'https://discord.example/api/webhooks/123/secret';

function fakeDiscord(...statuses: Array<number | { status: number; retryAfter: number }>) {
  const requests: Array<{ url: string; method: string; body: any }> = [];
  const waits: number[] = [];
  const fetch = async (url: string | URL | Request, init?: RequestInit) => {
    requests.push({ url: String(url), method: init?.method ?? 'GET', body: JSON.parse(String(init?.body)) });
    const next = statuses.shift() ?? 204;
    if (typeof next === 'number') return new Response(null, { status: next });
    return new Response(JSON.stringify({ retry_after: next.retryAfter }), { status: next.status });
  };
  const sleep = async (ms: number) => {
    waits.push(ms);
  };
  return { requests, waits, fetch: fetch as typeof globalThis.fetch, sleep };
}

const event = (overrides: Partial<StoredEvent> = {}): StoredEvent => ({
  id: 'e1',
  type: 'barking',
  startedAt: '2026-12-25T12:00:00.000Z',
  endedAt: null,
  confidence: 0.9,
  alerted: true,
  reason: null,
  zone: null,
  ...overrides,
});

test('an ongoing barking event sends one message to the webhook, with no pings', async () => {
  const discord = fakeDiscord();
  const notifier = createDiscordNotifier({ webhookUrl, timeZone: 'UTC', fetch: discord.fetch, sleep: discord.sleep });

  await notifier.alert(event());

  assert.equal(discord.requests.length, 1);
  assert.equal(discord.requests[0].url, webhookUrl);
  assert.equal(discord.requests[0].method, 'POST');
  assert.deepEqual(discord.requests[0].body, {
    content: 'Barking since 12:00:00',
    allowed_mentions: { parse: [] },
  });
});

test('with a playback address, the message links 10 s before to 60 s after the start', async () => {
  const discord = fakeDiscord();
  const notifier = createDiscordNotifier({
    webhookUrl,
    playbackUrl: 'http://petcam-laptop:9996',
    timeZone: 'UTC',
    fetch: discord.fetch,
    sleep: discord.sleep,
  });

  await notifier.alert(event());

  assert.equal(
    discord.requests[0].body.content,
    'Barking since 12:00:00 - footage: http://petcam-laptop:9996/get?path=dog&start=2026-12-25T11%3A59%3A50.000Z&duration=70',
  );
});

test('each dog event type has its own wording', async () => {
  const discord = fakeDiscord();
  const notifier = createDiscordNotifier({ webhookUrl, timeZone: 'UTC', fetch: discord.fetch, sleep: discord.sleep });

  await notifier.alert(event({ type: 'forbidden-zone', startedAt: '2026-12-25T12:05:31.000Z' }));
  await notifier.alert(event({ type: 'crash', startedAt: '2026-12-25T12:07:02.000Z' }));

  assert.deepEqual(
    discord.requests.map((request) => request.body.content),
    ['Dog in the forbidden zone since 12:05:31', 'Crash or sudden noise at 12:07:02'],
  );
});

test('a forbidden-zone alert names the zone the dog is in', async () => {
  const discord = fakeDiscord();
  const notifier = createDiscordNotifier({ webhookUrl, timeZone: 'UTC', fetch: discord.fetch, sleep: discord.sleep });

  await notifier.alert(event({ type: 'forbidden-zone', zone: 'sofa', startedAt: '2026-12-25T12:05:31.000Z' }));
  await notifier.alert(
    event({ type: 'forbidden-zone', zone: 'kitchen', startedAt: '2026-12-25T12:10:00.000Z', endedAt: '2026-12-25T12:10:42.000Z' }),
  );

  assert.deepEqual(
    discord.requests.map((request) => request.body.content),
    ['Dog in the forbidden zone "sofa" since 12:05:31', 'Dog in the forbidden zone "kitchen" at 12:10:00 (lasted 42 s)'],
  );
});

test('system events say PetCam has a problem, then that it is back and for how long it was down, with no link', async () => {
  const discord = fakeDiscord();
  const notifier = createDiscordNotifier({
    webhookUrl,
    playbackUrl: 'http://petcam-laptop:9996',
    timeZone: 'UTC',
    fetch: discord.fetch,
    sleep: discord.sleep,
  });
  const outage = event({ type: 'system', startedAt: '2026-12-25T12:10:00.000Z' });

  await notifier.alert(outage);
  await notifier.alert({ ...outage, endedAt: '2026-12-25T12:11:30.000Z' });

  assert.deepEqual(
    discord.requests.map((request) => request.body.content),
    [
      'PetCam problem since 12:10:00: camera or detector not responding',
      'PetCam is back at 12:11:30 (was down 1 min 30 s)',
    ],
  );
});

test('a dog event that has already ended says when it happened and how long it lasted', async () => {
  const discord = fakeDiscord();
  const notifier = createDiscordNotifier({ webhookUrl, timeZone: 'UTC', fetch: discord.fetch, sleep: discord.sleep });

  await notifier.alert(event({ endedAt: '2026-12-25T12:00:25.000Z' }));

  assert.equal(discord.requests[0].body.content, 'Barking at 12:00:00 (lasted 25 s)');
});

test('an error answer from Discord makes the alert fail, so the API logs it', async () => {
  const discord = fakeDiscord(500);
  const notifier = createDiscordNotifier({ webhookUrl, timeZone: 'UTC', fetch: discord.fetch, sleep: discord.sleep });

  await assert.rejects(notifier.alert(event()), /discord.*500/i);
  assert.equal(discord.requests.length, 1);
});

test('when Discord says to retry after a short wait, the alert waits and is sent once more', async () => {
  const discord = fakeDiscord({ status: 429, retryAfter: 1.5 }, 204);
  const notifier = createDiscordNotifier({ webhookUrl, timeZone: 'UTC', fetch: discord.fetch, sleep: discord.sleep });

  await notifier.alert(event());

  assert.deepEqual(discord.waits, [1500]);
  assert.equal(discord.requests.length, 2);
});

test('when Discord asks for a wait longer than 5 s, the alert fails at once without waiting', async () => {
  const discord = fakeDiscord({ status: 429, retryAfter: 30 });
  const notifier = createDiscordNotifier({ webhookUrl, timeZone: 'UTC', fetch: discord.fetch, sleep: discord.sleep });

  await assert.rejects(notifier.alert(event()), /discord.*429/i);
  assert.deepEqual(discord.waits, []);
  assert.equal(discord.requests.length, 1);
});

test('a message that would pass Discord\'s 2000-character limit drops the link instead of cutting it', async () => {
  const discord = fakeDiscord();
  const notifier = createDiscordNotifier({
    webhookUrl,
    playbackUrl: `http://petcam-laptop:9996/${'x'.repeat(2000)}`,
    timeZone: 'UTC',
    fetch: discord.fetch,
    sleep: discord.sleep,
  });

  await notifier.alert(event());

  assert.equal(discord.requests[0].body.content, 'Barking since 12:00:00');
});

test('a session start and stop each send a short message, the stop with how long PetCam watched', async () => {
  const discord = fakeDiscord();
  const notifier = createDiscordNotifier({ webhookUrl, timeZone: 'UTC', fetch: discord.fetch, sleep: discord.sleep });

  await notifier.sessionStarted({ startedAt: '2026-12-25T08:00:00.000Z', endedAt: null });
  await notifier.sessionStopped({ startedAt: '2026-12-25T08:00:00.000Z', endedAt: '2026-12-25T16:05:00.000Z' });

  assert.deepEqual(
    discord.requests.map((request) => request.body.content),
    ['PetCam is watching (started 08:00:00)', 'PetCam stopped at 16:05:00 (watched 8 h 5 min)'],
  );
});

test('a system problem says what went wrong: the detector or the camera stream', async () => {
  const discord = fakeDiscord();
  const notifier = createDiscordNotifier({ webhookUrl, timeZone: 'UTC', fetch: discord.fetch, sleep: discord.sleep });

  await notifier.alert(event({ type: 'system', reason: 'detector-down', startedAt: '2026-12-25T12:10:00.000Z' }));
  await notifier.alert(event({ type: 'system', reason: 'stream-lost', startedAt: '2026-12-25T12:20:00.000Z' }));

  assert.deepEqual(
    discord.requests.map((request) => request.body.content),
    [
      'PetCam problem since 12:10:00: detector not responding',
      'PetCam problem since 12:20:00: camera stream lost',
    ],
  );
});
