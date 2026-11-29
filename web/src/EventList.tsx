import { useState } from 'react';
import type { EventType, PetEvent } from './api.ts';
import { clock, duration } from './format.ts';
import { texts } from './texts.ts';

const accent: Record<EventType, string> = {
  barking: 'border-amber-400',
  'forbidden-zone': 'border-violet-400',
  crash: 'border-rose-400',
  system: 'border-slate-400',
};

function EventCard({ event }: { event: PetEvent }) {
  const [open, setOpen] = useState(false);
  const title =
    event.type === 'system' && event.reason
      ? (texts.problems[event.reason] ?? texts.eventTypes.system)
      : event.zone
        ? texts.inZone(event.zone)
        : texts.eventTypes[event.type];
  return (
    <li className={`rounded-xl border-l-4 bg-white p-4 shadow-sm ${accent[event.type]}`}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-medium">{title}</span>
        <span className="shrink-0 text-sm text-slate-500">{clock(event.startedAt)}</span>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 text-sm text-slate-500">
        <span>{event.endedAt ? duration(event.startedAt, event.endedAt) : texts.ongoing}</span>
        {event.type !== 'system' && <span>{texts.confidence(Math.round(event.confidence * 100))}</span>}
        {event.alerted && <span className="font-medium text-rose-600">{texts.alerted}</span>}
      </div>
      {event.footageUrl ? (
        <div className="mt-3">
          <button
            type="button"
            onClick={() => setOpen(!open)}
            className="text-sm font-medium text-sky-700 underline-offset-2 hover:underline"
          >
            {open ? texts.hideFootage : texts.showFootage}
          </button>
          {open && <video src={event.footageUrl} controls autoPlay className="mt-2 w-full rounded-lg bg-black" />}
        </div>
      ) : (
        event.type !== 'system' && <p className="mt-2 text-xs text-slate-400">{texts.noFootage}</p>
      )}
    </li>
  );
}

export function EventList({ events, empty }: { events: PetEvent[]; empty: string }) {
  if (events.length === 0) return <p className="rounded-xl bg-white p-4 text-slate-500 shadow-sm">{empty}</p>;
  return (
    <ul className="space-y-3">
      {events.map((event) => (
        <EventCard key={event.id} event={event} />
      ))}
    </ul>
  );
}

const filters: Array<EventType | 'all'> = ['all', 'barking', 'forbidden-zone', 'crash', 'system'];

export function EventsScreen({ events }: { events: PetEvent[] }) {
  const [filter, setFilter] = useState<EventType | 'all'>('all');
  const shown = filter === 'all' ? events : events.filter((event) => event.type === filter);
  return (
    <div className="space-y-4">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {filters.map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setFilter(value)}
            className={`shrink-0 rounded-full px-3 py-1 text-sm ${
              filter === value ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 shadow-sm'
            }`}
          >
            {value === 'all' ? texts.filterAll : texts.eventTypes[value]}
          </button>
        ))}
      </div>
      <EventList events={shown} empty={texts.noEvents} />
    </div>
  );
}
