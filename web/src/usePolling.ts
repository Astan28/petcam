import { useEffect, useState } from 'react';

/** Loads data now and again every `everyMs`; keeps the last good value when a request fails. */
export function usePolling<T>(load: () => Promise<T>, everyMs = 10_000) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    const run = () =>
      load().then(
        (value) => active && (setData(value), setFailed(false)),
        () => active && setFailed(true),
      );
    run();
    const timer = setInterval(run, everyMs);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [load, everyMs]);

  return { data, failed };
}
