import { buildApp } from './app.ts';
import type { AlertRule, Rules } from './alert-policy.ts';

const port = Number(process.env.PORT ?? 3000);

// Placeholder values until the rules come from a config file (see docs/design.md).
const alertRule: AlertRule = { mode: 'alert', thresholdSeconds: 20, minGapSeconds: 600 };
const rules: Rules = {
  barking: alertRule,
  'forbidden-zone': { ...alertRule, thresholdSeconds: 5 },
  crash: { ...alertRule, thresholdSeconds: 0, minGapSeconds: 60 },
};

const app = buildApp(
  {
    rules,
    // Placeholder notifier: the Discord notifier comes later.
    notifier: {
      async alert(event) {
        app.log.warn({ event }, 'ALERT');
      },
    },
    now: () => new Date(),
    databasePath: process.env.PETCAM_DB ?? 'petcam.db',
  },
  { logger: true },
);

// Localhost only: nothing outside this PC needs the API yet.
await app.listen({ host: '127.0.0.1', port });
