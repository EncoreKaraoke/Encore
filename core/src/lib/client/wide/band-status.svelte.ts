// ENC-NGW-003 (r6 spot-now): Now in place says your status under the byline in the band's own words. The band works
// it out from pill() (WideBand), so the wording is tested once; Now in place, its sibling over the centre, reads it.
import { party } from '$lib/party/store.svelte';
import { resolveTurnScreen } from '$lib/client/turn/turnState';

export const bandStatus = $state({ line: '' });

/** ENC-NGW-004: your /turn screen as the band reads it (no after-song memo), so the band and the Line read one. */
export const myTurnScreen = () =>
	resolveTurnScreen({
		me: party.me?.singerId,
		now: party.now,
		turns: party.turns,
		lineOrder: party.lineOrder,
		people: party.people,
		nextUp: party.nextUp,
		myTurns: party.myTurns,
		afterSong: false
	});
