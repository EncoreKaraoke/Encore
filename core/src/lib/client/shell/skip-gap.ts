// #5676 Skip a break (G-24 §6, H-05 §6): Skip intro, solo or outro, from the Singing sheet, You're up's lead-in or the
// drawer's Instrumental strip. The toast lands on the ack. An intro or solo skip's Undo is the inverse seek back, while
// the next line hasn't started; an outro skip of someone else's song carries Skip's own Undo token (D-38).
import { t } from '$lib/copy';
import type { ErrorCode } from '$lib/contract/errors';
import { party } from '$lib/party/store.svelte';
import { playheadSec } from '$lib/playhead';
import { skipOpOf, type GapView } from '$lib/client/turn/breaks';
import { ops } from './session';

/** `refused`: the caller's own answer to a refusal (a rule toast); a late tap (`stale`) shows nothing (§11). */
export function skipGap(v: GapView, refused?: (code: ErrorCode) => string | null | undefined): void {
	const n = party.now;
	if (!n) return;
	const { turnId } = n;
	const was = Math.floor(playheadSec(n, party.serverNow()));
	const own = n.singer.singerId === party.me?.singerId;
	ops()?.run(skipOpOf(turnId, v), {
		// Your own outro opens the after-song, which says the rest (G-24 §6).
		message: own && v.part === 'outro' ? '' : t.toast.skippedGap(v.part),
		refusalCopy: (code) => (code === 'stale' ? null : refused?.(code)),
		...(v.part !== 'outro' && {
			// Its Undo is a seek back in the same gap, under the Skip lock like the skip (`undo`).
			inverse: { op: 'play.seek', turnId, toSec: was, fromGap: v.gap.next, undo: true },
			inverseWhile: () =>
				!!party.now && party.now.turnId === turnId && playheadSec(party.now, party.serverNow()) < v.gap.to
		})
	});
}
