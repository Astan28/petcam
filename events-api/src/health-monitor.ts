export type SystemReason = 'detector-down' | 'stream-lost';

export interface HealthChange {
  change: 'open' | 'close';
  reason: SystemReason;
  at: Date;
}

export interface HealthStatus {
  detector: 'waiting' | 'ok' | 'down';
  stream: 'unknown' | 'ok' | 'lost';
  lastHeartbeatAt: string | null;
}

const detectorSilenceSeconds = 30;
const streamLostSeconds = 60;

const secondsBetween = (from: Date, to: Date) => (to.getTime() - from.getTime()) / 1000;

export function createHealthMonitor(sessionStart: Date) {
  let lastHeartbeat = sessionStart;
  let heardFrom = false;
  let lastStreamOk = true;
  let detectorDown = false;
  let streamLostSince: Date | null = null;
  let streamDown = false;

  return {
    heartbeat(now: Date, streamOk: boolean): HealthChange[] {
      lastHeartbeat = now;
      heardFrom = true;
      lastStreamOk = streamOk;
      const changes: HealthChange[] = [];
      if (!streamOk && !streamLostSince) streamLostSince = now;
      if (streamOk) {
        streamLostSince = null;
        if (streamDown) {
          streamDown = false;
          changes.push({ change: 'close', reason: 'stream-lost', at: now });
        }
      }
      if (detectorDown) {
        detectorDown = false;
        changes.push({ change: 'close', reason: 'detector-down', at: now });
      }
      return changes;
    },
    status(): HealthStatus {
      return {
        detector: detectorDown ? 'down' : heardFrom ? 'ok' : 'waiting',
        stream: detectorDown || !heardFrom ? 'unknown' : lastStreamOk ? 'ok' : 'lost',
        lastHeartbeatAt: heardFrom ? lastHeartbeat.toISOString() : null,
      };
    },
    check(now: Date): HealthChange[] {
      if (!detectorDown && secondsBetween(lastHeartbeat, now) >= detectorSilenceSeconds) {
        detectorDown = true;
        return [{ change: 'open', reason: 'detector-down', at: lastHeartbeat }];
      }
      // While the detector is silent its last stream report is stale: say nothing about the stream.
      if (!detectorDown && !streamDown && streamLostSince && secondsBetween(streamLostSince, now) >= streamLostSeconds) {
        streamDown = true;
        return [{ change: 'open', reason: 'stream-lost', at: streamLostSince }];
      }
      return [];
    },
  };
}
