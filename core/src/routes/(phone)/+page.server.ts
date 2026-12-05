// AR-31: not joined, the old home sends the phone to G-02's `/join` (ENC-JOIN-090 deleted the old join it drew).
// shortcut: shim: legacy-adapter — D-35's night shapes carry no key or guide, so the old Your songs list gets each
// song's from here: the newest finished turn's, the rule main's list used. The G-12..G-17 switch PR deletes that part.
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { getApp } from '$lib/server/app';
import { joinedSingerId } from '$lib/server/host-gate';
import { historyOwner } from '$lib/server/nights/service';
import { YOUR_SONG_PREFS, type YourSongPrefs } from '$lib/your-songs';
import { withJoinNext } from '$lib/join-next';

export const load: PageServerLoad = ({ cookies, request, url, depends }) => {
	// #2947: the settings gate's `?next=` rides on through the join.
	if (!joinedSingerId(cookies)) redirect(303, withJoinNext('/join', url.searchParams.get('next')));
	depends(YOUR_SONG_PREFS);
	const caller = historyOwner(getApp(), cookies, { request, url });
	const yourSongPrefs: YourSongPrefs = {};
	if (!caller) return { yourSongPrefs };
	// Oldest first, so the newest finished turn of each song is the one left standing.
	for (const t of getApp().nights.turnsFor(caller.owner))
		if (t.end === 'finished') yourSongPrefs[t.mediaId] = { keyShift: t.keyShift, guideLevel: t.guideLevel };
	return { yourSongPrefs };
};
