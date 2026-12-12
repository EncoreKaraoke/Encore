// #5515: "you ended it" for the after-song (G-24 §7.4), shared by wherever the Singing sheet is: on `/turn`, or over
// the tabs as the Now bar's overlay. Marked on End song's send, as the `playback` delta may come before the ack. Page
// memory only, as the memo is: a reload loses it.
let ended: string | null = null;

/** End song was sent for this turn: its after-song says "ended early". */
export const markEndedMine = (id: string): void => void (ended = id);
/** Its End was refused: unless a newer one was sent since. */
export const unmarkEndedMine = (id: string): void => void (ended === id && (ended = null));
export const endedMine = (): string | null => ended;
