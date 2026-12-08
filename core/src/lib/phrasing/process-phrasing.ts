// The ONE place the "process" is described to a guest. Both SongRow and ProcessingCard call this, so there is no
// second vocabulary to drift into. The figures come from the caller; this owns only the words, in the guest's
// terms — what a guest waits for is a karaoke track, not "separating vocals".
import type { MediaStatus } from '$lib/contract';
// Relative, not `$lib`: core's server imports `waitPhrase`, and `bun run server.ts` has no `$lib` alias in the image.
import { minutesLeft } from '../on-deck';

/** The guest-facing stage line — the sentence under the title while a song processes. `pct` is appended when present;
 * a caller that shows it separately can omit it. */
export function processStageLabel(status: MediaStatus, opts: { pct?: number } = {}): string {
	// One word for it everywhere on the phone (#1503): the Ready chip, this pill and search's Ready heading.
	if (status === 'ready') return 'Ready';
	if (status === 'failed') return "Couldn't make karaoke";
	// A cancel is not a failure and gets no line: the song went back to un-processed and the row shows the
	// Sing button again, so saying anything here would narrate the guest's own removal back at them.
	if (status === 'canceled') return '';
	const pct = typeof opts.pct === 'number' ? ` ${opts.pct}%` : '';
	return `Making karaoke…${pct}`;
}

/** The readout when the song is well past its estimate: one honest sentence instead of a time, and no figure. */
export const OVERDUE_LABEL = 'Taking longer than usual';

/** The wait alone, in these words: "~2 min", "under a minute", `OVERDUE_LABEL`, or null with no estimate. Core sends
 *  it on `media:status` (`wait`), so the TV lobby prints the phone's words without shipping this table. */
export function waitPhrase(etaSec?: number | null): string | null {
	return etaSec == null ? null : etaSec < 0 ? OVERDUE_LABEL : minutesLeft(etaSec);
}
