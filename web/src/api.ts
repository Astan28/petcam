export type EventType = 'barking' | 'forbidden-zone' | 'crash' | 'system';

export interface PetEvent {
  id: string;
  type: EventType;
  startedAt: string;
  endedAt: string | null;
  confidence: number;
  alerted: boolean;
  reason: string | null;
  /** Only for forbidden-zone events: which zone the dog is in. */
  zone: string | null;
  footageUrl: string | null;
}

export interface Status {
  detector: 'waiting' | 'ok' | 'down';
  stream: 'unknown' | 'ok' | 'lost';
  lastHeartbeatAt: string | null;
}

export interface Session {
  startedAt: string;
  endedAt: string | null;
}

export interface Config {
  liveUrl: string | null;
  footage: boolean;
  /** Where phones open PetCam, when Tailscale is set up. */
  remoteUrl: string | null;
}

async function get<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path} answered ${response.status}`);
  return (await response.json()) as T;
}

export const api = {
  events: () => get<PetEvent[]>('/events'),
  status: () => get<Status>('/status'),
  session: () => get<Session>('/session'),
  config: () => get<Config>('/config'),
};
