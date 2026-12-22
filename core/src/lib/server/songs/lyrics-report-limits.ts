// What a lyrics problem report (D-29) may hold, as the route checks it. Kept out of the repository (#5852).
import type { LyricsReportKind } from '../../contract';

export const LYRICS_REPORT_KINDS: readonly LyricsReportKind[] = ['timing', 'words', 'wrong-song', 'other'];
export const NOTE_MAX = 140;
/** A reported line is cut to this many characters rather than refused: the guest didn't type it. */
export const LINE_MAX = 200;
