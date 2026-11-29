import { useEffect, useState } from 'react';
import { texts } from './texts.ts';

/** "Open on your phone": a QR code of the address phones open PetCam at, for the laptop's screen. */
/** `remoteUrl` is undefined while the settings are still loading. */
export function PhoneScreen({ remoteUrl }: { remoteUrl: string | null | undefined }) {
  const [svg, setSvg] = useState<string | null>(null);

  useEffect(() => {
    if (!remoteUrl) return;
    let active = true;
    // Loaded only here, so the app on the phone never downloads it.
    import('qrcode').then(({ toString }) =>
      toString(remoteUrl, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }).then((value) => active && setSvg(value)),
    );
    return () => {
      active = false;
    };
  }, [remoteUrl]);

  if (remoteUrl === undefined) return null;
  if (!remoteUrl) return <p className="rounded-xl bg-white p-4 text-slate-600 shadow-sm">{texts.phone.notSetUp}</p>;

  return (
    <div className="space-y-4 rounded-xl bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold">{texts.phone.title}</h2>
      {svg && (
        <div className="mx-auto w-64 max-w-full" aria-label={remoteUrl} dangerouslySetInnerHTML={{ __html: svg }} />
      )}
      <p className="break-all text-center font-mono text-sm text-slate-600">{remoteUrl}</p>
      <ol className="list-decimal space-y-2 pl-5 text-slate-700">
        {texts.phone.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
    </div>
  );
}
