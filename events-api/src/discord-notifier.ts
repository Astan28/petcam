import type { Notifier, Session } from './app.ts';
import type { StoredEvent } from './event-store.ts';
import { footageUrl } from './footage.ts';

export interface DiscordNotifierOptions {
  webhookUrl: string;
  playbackUrl?: string;
  timeZone?: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export function createDiscordNotifier(options: DiscordNotifierOptions): Notifier {
  const send = options.fetch ?? fetch;
  const wait = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const clock = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZone: options.timeZone,
  });

  const at = (iso: string) => clock.format(new Date(iso));

  function message(event: StoredEvent) {
    if (event.type === 'system') {
      if (event.endedAt) {
        return `PetCam is back at ${at(event.endedAt)} (was down ${duration(event.startedAt, event.endedAt)})`;
      }
      const problem = problems[event.reason ?? ''] ?? 'camera or detector not responding';
      return `PetCam problem since ${at(event.startedAt)}: ${problem}`;
    }
    const label = event.zone ? `${labels[event.type]} "${event.zone}"` : labels[event.type];
    const text =
      event.type === 'crash'
        ? `Crash or sudden noise at ${at(event.startedAt)}`
        : event.endedAt
          ? `${label} at ${at(event.startedAt)} (lasted ${duration(event.startedAt, event.endedAt)})`
          : `${label} since ${at(event.startedAt)}`;
    if (!options.playbackUrl) return text;
    const withLink = `${text} - footage: ${footageUrl(options.playbackUrl, event)}`;
    return withLink.length <= discordContentLimit ? withLink : text;
  }

  async function post(content: string) {
    const request = () =>
      send(options.webhookUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
      });
    let response = await request();
    if (response.status === 429) {
      const { retry_after: retryAfter } = (await response.json()) as { retry_after: number };
      // The alert is sent inside the detector's request, so a long wait would stall the detector.
      if (retryAfter > maxRetryWaitSeconds) throw new Error(`discord: webhook answered 429, retry after ${retryAfter} s`);
      await wait(retryAfter * 1000);
      response = await request();
    }
    if (!response.ok) throw new Error(`discord: webhook answered ${response.status}`);
  }

  return {
    alert: (event: StoredEvent) => post(message(event)),
    sessionStarted: (session: Session) => post(`PetCam is watching (started ${at(session.startedAt)})`),
    sessionStopped: (session: Session) =>
      post(`PetCam stopped at ${at(session.endedAt!)} (watched ${duration(session.startedAt, session.endedAt!)})`),
  };
}

const maxRetryWaitSeconds = 5;
const discordContentLimit = 2000;

const problems: Record<string, string> = {
  'detector-down': 'detector not responding',
  'stream-lost': 'camera stream lost',
};

const labels: Record<string, string> = {
  barking: 'Barking',
  'forbidden-zone': 'Dog in the forbidden zone',
};


function duration(fromIso: string, toIso: string) {
  const total = Math.round((new Date(toIso).getTime() - new Date(fromIso).getTime()) / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (hours > 0) return `${hours} h ${minutes} min`;
  if (minutes > 0) return `${minutes} min ${seconds} s`;
  return `${seconds} s`;
}
