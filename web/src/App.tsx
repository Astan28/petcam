import { useEffect, useState } from 'react';
import { api } from './api.ts';
import { EventsScreen } from './EventList.tsx';
import { LiveView } from './LiveView.tsx';
import { StatusLine } from './StatusLine.tsx';
import { TodayScreen } from './TodayScreen.tsx';
import { texts } from './texts.ts';
import { usePolling } from './usePolling.ts';

type Tab = 'live' | 'events' | 'today';
const tabs: Tab[] = ['live', 'events', 'today'];

const tabFromHash = (): Tab => {
  const value = window.location.hash.slice(1);
  return (tabs as string[]).includes(value) ? (value as Tab) : 'live';
};

export function App() {
  const [tab, setTab] = useState<Tab>(tabFromHash);
  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const config = usePolling(api.config, 60_000);
  const status = usePolling(api.status);
  const events = usePolling(api.events);
  const session = usePolling(api.session);
  const unreachable = status.failed && events.failed;

  return (
    <div className="mx-auto flex min-h-screen max-w-2xl flex-col gap-4 p-4 pb-24">
      <header className="space-y-1">
        <h1 className="text-xl font-semibold">{texts.appName}</h1>
        <StatusLine status={status.data} />
        {unreachable && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{texts.apiDown}</p>}
      </header>

      <main className="flex-1">
        {tab === 'live' && <LiveView liveUrl={config.data?.liveUrl ?? null} />}
        {tab === 'events' && <EventsScreen events={events.data ?? []} />}
        {tab === 'today' && <TodayScreen session={session.data} events={events.data ?? []} />}
      </main>

      <nav className="fixed inset-x-0 bottom-0 border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-2xl">
          {tabs.map((value) => (
            <a
              key={value}
              href={`#${value}`}
              className={`flex-1 py-4 text-center text-sm font-medium ${
                tab === value ? 'text-slate-900' : 'text-slate-400'
              }`}
            >
              {texts.tabs[value]}
            </a>
          ))}
        </div>
      </nav>
    </div>
  );
}
