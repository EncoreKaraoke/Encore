// G-10 Song sheet: the pure parts (the place line, which primary the footer shows), unit-tested once. The sheet
// reads the party store and hands these their inputs.
import { t } from '$lib/copy';
import type { SongState } from '$lib/contract';
import { etaOf } from '$lib/party/derive';

export interface SheetFacts {
	state: SongState;
	/** This song is one of your turns: `next` when it's your first, with the server's place and eta (D-25). */
	pick: { next: boolean; place?: number; etaMin?: number } | null;
	/** You already have a turn in the line, or you're singing now. */
	busy: boolean;
	lastCall: boolean;
	/** Songs left tonight at last call: the line plus the one on stage (G-05 §7). */
	left: number;
	/** A preview for a song not in the line (AR-12a, R13): you'd be `place`, about `etaMin` min. */
	preview: { place: number; etaMin: number };
}

/** The preview for a song not in the line: last in it, after every song ahead, as the server counts each turn's
 *  `etaMin` (D-25). `line.now` is the song on stage at this moment (app.js `etaMin`). */
export function previewOf(line: Parameters<typeof etaOf>[0]): SheetFacts['preview'] {
	const ahead = line.lineOrder.length;
	return { place: ahead + 1, etaMin: etaOf(line, ahead) };
}

/** The footer's primary (§5): Add, See it in the line for your own pick, disabled for a song that can't be made, and
 *  at last call with a turn already, Add anyway beside Save (R4A-11). */
export type Primary = 'add' | 'seeLine' | 'cant' | 'late';

export function primaryOf(f: SheetFacts): Primary {
	if (f.state === 'cant') return 'cant';
	if (f.pick) return 'seeLine';
	if (f.lastCall && f.busy) return 'late';
	return 'add';
}

/** #6174, DL-BLD-333: "The box is nearly full" under Add, only for a song Add would have the box make (not ready, not a cant). */
export function fullLineShown(
	state: SongState,
	primary: Primary,
	warnings: readonly { key: string }[] | undefined
): boolean {
	return (primary === 'add' || primary === 'late') && state !== 'ready' && !!warnings?.some((w) => w.key === 'storage');
}

/** The place line (§8 `song.when.*`), or null for a song that can't be made. `late` is the bold tail of the
 *  last-call line, drawn apart. */
export function placeLine(f: SheetFacts): { text: string; late?: string } | null {
	const w = t.song.when;
	if (f.state === 'cant') return null;
	if (f.pick)
		return f.pick.next && f.pick.place && f.pick.etaMin != null
			? { text: w.next(f.pick.place, f.pick.etaMin) }
			: { text: w.later };
	if (f.lastCall)
		return f.busy ? { text: w.lastCallLead(f.left), late: w.lastCallLate } : { text: w.lastCallFits(f.left) };
	if (f.busy) return { text: w.laterRound };
	return { text: w.youdBe(f.preview.place, f.preview.etaMin) };
}
