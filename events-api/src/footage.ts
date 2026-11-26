import type { StoredEvent } from './event-store.ts';

const beforeSeconds = 10;
const afterSeconds = 10;
/** An ongoing event's length is unknown, so its link covers a fixed window. */
const ongoingWindowSeconds = 70;

/** Link to an event's footage on MediaMTX's playback server, or null if there is none to show. */
export function footageUrl(playbackUrl: string | undefined, event: StoredEvent): string | null {
  if (!playbackUrl || event.type === 'system') return null;
  const startedAt = new Date(event.startedAt).getTime();
  const from = new Date(startedAt - beforeSeconds * 1000);
  const seconds = event.endedAt
    ? Math.ceil((new Date(event.endedAt).getTime() - startedAt) / 1000) + beforeSeconds + afterSeconds
    : ongoingWindowSeconds;
  const query = new URLSearchParams({ path: 'dog', start: from.toISOString(), duration: String(seconds) });
  return `${playbackUrl.replace(/\/$/, '')}/get?${query}`;
}
