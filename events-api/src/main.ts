import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import { buildApp, type Notifier } from './app.ts';
import { createDiscordNotifier } from './discord-notifier.ts';
import { loadRules } from './rules.ts';

const port = Number(process.env.PORT ?? 3000);
// Her rules (config/rules.json, not in git) over the defaults that come with PetCam.
const rulesPath = process.env.PETCAM_RULES ?? fileURLToPath(new URL('../../config/rules.json', import.meta.url));
const defaultRulesPath = fileURLToPath(new URL('../../config/defaults/rules.json', import.meta.url));
// Stops here with a message naming the problem if the rules file is wrong.
const rules = loadRules(rulesPath, defaultRulesPath);

const webhookUrl = process.env.DISCORD_WEBHOOK_URL;
// Without a webhook, alerts are only written to the log, so the API also runs without Discord.
const notifier: Notifier = webhookUrl
  ? createDiscordNotifier({ webhookUrl, playbackUrl: process.env.PETCAM_PLAYBACK_URL || undefined })
  : {
      async alert(event) {
        app.log.warn({ event }, 'ALERT (no DISCORD_WEBHOOK_URL set, so only logged)');
      },
      async sessionStarted(session) {
        app.log.info({ session }, 'session started');
      },
      async sessionStopped(session) {
        app.log.info({ session }, 'session stopped');
      },
    };

const app = buildApp(
  {
    rules,
    notifier,
    now: () => new Date(),
    databasePath: process.env.PETCAM_DB ?? 'petcam.db',
    playbackUrl: process.env.PETCAM_PLAYBACK_URL || undefined,
    liveUrl: process.env.PETCAM_LIVE_URL || 'http://127.0.0.1:8889/dog',
    remoteUrl: process.env.PETCAM_REMOTE_URL || undefined,
  },
  { logger: true },
);

app.log.info({ rulesPath, discord: Boolean(webhookUrl) }, 'alert rules loaded');

// The built web app (pnpm build in web/) is served from the same address as the API.
const webRoot = fileURLToPath(new URL('../../web/dist', import.meta.url));
if (existsSync(webRoot)) {
  await app.register(fastifyStatic, { root: webRoot });
} else {
  app.log.warn({ webRoot }, 'web app not built, so only the API is served');
}

// Localhost only: nothing outside this PC needs the API yet.
await app.listen({ host: '127.0.0.1', port });

// Close cleanly so the session end is recorded and "PetCam stopped" is sent. On Windows, Ctrl+C is
// SIGINT and closing the console window is SIGHUP (Node then has a few seconds before it is killed).
let closing = false;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(signal, () => {
    if (closing) return;
    closing = true;
    app.log.info({ signal }, 'stopping');
    app.close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  });
}
