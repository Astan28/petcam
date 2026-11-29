// Every word the app shows lives here, so another language can be added in one place.
import type { EventType, Status } from './api.ts';

export const texts = {
  appName: 'PetCam',
  tabs: { live: 'Live', events: 'Events', today: 'Today' },
  eventTypes: {
    barking: 'Barking',
    'forbidden-zone': 'In the forbidden zone',
    crash: 'Crash or sudden noise',
    system: 'PetCam problem',
  } satisfies Record<EventType, string>,
  inZone: (zone: string) => `In the forbidden zone "${zone}"`,
  problems: {
    'detector-down': 'Detector not responding',
    'stream-lost': 'Camera stream lost',
  } as Record<string, string>,
  filterAll: 'All',
  ongoing: 'ongoing',
  alerted: 'alerted',
  confidence: (percent: number) => `${percent}% sure`,
  showFootage: 'Show footage',
  hideFootage: 'Hide footage',
  noFootage: 'No footage for this event',
  noEvents: 'Nothing happened yet.',
  liveNotConfigured: 'The live view address is not set (PETCAM_LIVE_URL).',
  status: {
    detector: {
      waiting: 'Detector starting',
      ok: 'Detector OK',
      down: 'Detector not responding',
    } satisfies Record<Status['detector'], string>,
    stream: {
      unknown: 'Camera unknown',
      ok: 'Camera OK',
      lost: 'Camera lost',
    } satisfies Record<Status['stream'], string>,
    lastHeartbeat: (ago: string) => `last sign of life ${ago} ago`,
  },
  today: {
    watchingSince: (time: string) => `Watching since ${time}`,
    stoppedAt: (time: string) => `Stopped at ${time}`,
    runningFor: (duration: string) => `running for ${duration}`,
    nothingYet: 'No events in this session yet.',
  },
  apiDown: 'Cannot reach PetCam. Is the session running?',
  openOnPhone: 'Open on your phone',
  phone: {
    title: 'Open PetCam on your phone',
    steps: [
      'Install the Tailscale app on the phone and sign in with the same account as this laptop.',
      "Point the phone's camera at the code above and open the link.",
      'In Chrome, tap the menu (⋮), then "Add to Home screen", to open PetCam like an app.',
    ],
    notSetUp: 'Phones cannot reach PetCam yet: set up Tailscale on this laptop first (setup-tailscale.ps1).',
  },
};
