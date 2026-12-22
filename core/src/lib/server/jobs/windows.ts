// How long the jobs domain looks back or keeps things. Its own module, so other domains read these without reaching
// into the job repositories (#5852).

const DAY_MS = 86_400_000;
/** How long a failed making reads as "can't be made tonight" (D-11, `songFailed`). */
export const FAILED_TONIGHT_MS = 12 * 60 * 60 * 1000;
/** How long a sealed attempt is kept. See docs/SERVER.md#the-attempt-ledger. */
export const ATTEMPT_RETENTION_MS = 180 * DAY_MS;
/** How often the prune runs; the first reaper tick after boot runs it too. */
export const ATTEMPT_PRUNE_EVERY_MS = DAY_MS;
