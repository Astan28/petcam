import type { EventType, PetEvent, Session } from './api.ts';
import { EventList } from './EventList.tsx';
import { clock, duration } from './format.ts';
import { texts } from './texts.ts';

const counted: EventType[] = ['barking', 'forbidden-zone', 'crash', 'system'];

export function TodayScreen({ session, events }: { session: Session | null; events: PetEvent[] }) {
  if (!session) return null;
  const inSession = events.filter((event) => event.startedAt >= session.startedAt);
  const now = new Date().toISOString();
  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-white p-4 shadow-sm">
        <p className="font-medium">{texts.today.watchingSince(clock(session.startedAt))}</p>
        <p className="text-sm text-slate-500">
          {session.endedAt
            ? texts.today.stoppedAt(clock(session.endedAt))
            : texts.today.runningFor(duration(session.startedAt, now))}
        </p>
        <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
          {counted.map((type) => (
            <div key={type} className="rounded-lg bg-slate-50 px-3 py-2">
              <dt className="text-slate-500">{texts.eventTypes[type]}</dt>
              <dd className="text-lg font-semibold">{inSession.filter((event) => event.type === type).length}</dd>
            </div>
          ))}
        </dl>
      </div>
      <EventList events={inSession} empty={texts.today.nothingYet} />
    </div>
  );
}
