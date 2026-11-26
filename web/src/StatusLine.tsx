import type { Status } from './api.ts';
import { duration } from './format.ts';
import { texts } from './texts.ts';

const tone = { good: 'bg-emerald-500', bad: 'bg-rose-500', neutral: 'bg-slate-400' };

function Dot({ kind }: { kind: keyof typeof tone }) {
  return <span className={`inline-block h-2 w-2 rounded-full ${tone[kind]}`} aria-hidden />;
}

export function StatusLine({ status }: { status: Status | null }) {
  if (!status) return null;
  const detectorKind = status.detector === 'ok' ? 'good' : status.detector === 'down' ? 'bad' : 'neutral';
  const streamKind = status.stream === 'ok' ? 'good' : status.stream === 'lost' ? 'bad' : 'neutral';
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
      <span className="flex items-center gap-1.5">
        <Dot kind={streamKind} /> {texts.status.stream[status.stream]}
      </span>
      <span className="flex items-center gap-1.5">
        <Dot kind={detectorKind} /> {texts.status.detector[status.detector]}
      </span>
      {status.lastHeartbeatAt && (
        <span className="text-slate-400">
          {texts.status.lastHeartbeat(duration(status.lastHeartbeatAt, new Date().toISOString()))}
        </span>
      )}
    </div>
  );
}
