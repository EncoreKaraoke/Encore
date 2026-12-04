// shortcut: shim: legacy-adapter — D-35's night shapes carry no key or guide, so the old Your songs list gets each
// song's from here: the newest finished turn's, the rule main's list used. The G-12..G-17 switch PR deletes this file.
import type { PageServerLoad } from './$types';
import { getApp } from '$lib/server/app';
import { historyOwner } from '$lib/server/nights/service';
import { YOUR_SONG_PREFS, type YourSongPrefs } from '$lib/your-songs';

export const load: PageServerLoad = ({ cookies, request, url, depends }) => {
	depends(YOUR_SONG_PREFS);
	const caller = historyOwner(getApp(), cookies, { request, url });
	const yourSongPrefs: YourSongPrefs = {};
	if (!caller) return { yourSongPrefs };
	// Oldest first, so the newest finished turn of each song is the one left standing.
	for (const t of getApp().nights.turnsFor(caller.owner))
		if (t.end === 'finished') yourSongPrefs[t.mediaId] = { keyShift: t.keyShift, guideLevel: t.guideLevel };
	return { yourSongPrefs };
};
