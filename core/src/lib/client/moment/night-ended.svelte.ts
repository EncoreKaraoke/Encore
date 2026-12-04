// S-07 §1 (AR-17, AR-30): `room.ended` takes the phone to /ended from wherever it is, replacing that entry, so Back
// never reopens the party. A page opened after the end (See your night) stays where it is, unless it is a room page:
// a first snapshot that already carries the end moves that, as its guard would have a moment later.
import { page } from '$app/state';
import { party } from '$lib/party/store.svelte';
import { isRoomRoute } from '$lib/room-routes';
import { finishMoment } from '$lib/client/shell/history.svelte';

/** Join and Removed are their own moments (a removal that came first wins, S-07 §11). */
const STAYS = /^\/(ended|removed|join)(\/|$)/;

export function useNightEnded(): void {
	// Null until the room is known: the first snapshot is not "the moment it ends".
	let was: boolean | null = null;
	$effect(() => {
		if (!party.room) return;
		const ended = !!party.room.ended;
		const before = was;
		was = ended;
		const path = page.url.pathname;
		if (ended && !before && !STAYS.test(path) && (before === false || isRoomRoute(path))) void finishMoment('/ended');
	});
}
