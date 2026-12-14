// S-01 §6: a tap on a soft-disabled control while offline toasts "Reconnecting… try again in a moment". `reason.ts`
// is loaded on the tap, as C8's Button does, so a control that only might toast keeps the toaster out of its imports
// (and out of the SSR unit tests that render it). EncToaster fetches it as the page mounts, so a first visit that goes
// offline before the service worker holds it still has it for the tap.
export const tapOfflineSoon = (): void => void import('./reason').then((r) => r.tapOffline());
