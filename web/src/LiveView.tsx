import { texts } from './texts.ts';

export function LiveView({ liveUrl }: { liveUrl: string | null }) {
  if (!liveUrl) return <p className="rounded-xl bg-white p-4 text-slate-600 shadow-sm">{texts.liveNotConfigured}</p>;
  return (
    <div className="aspect-video w-full overflow-hidden rounded-xl bg-black shadow-sm">
      <iframe src={liveUrl} title={texts.tabs.live} className="h-full w-full" allow="autoplay; fullscreen" />
    </div>
  );
}
