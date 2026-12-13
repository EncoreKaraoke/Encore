// S-07 Party's over: what the screen says, from the live room or a cold /ended's `EndedView` (D-39). Pure, so the
// copy and the variants are unit-tested; the numbers are the server's recap, never summed here (D-17, AR-12).
import { t } from '$lib/copy';
import type { EndedView } from '$lib/contract/night';
import type { MyPerformanceTonight, RecapTotals } from '$lib/contract/state';
import type { PartyStore } from '$lib/party/store.svelte';

export interface EndedSource {
	/** Who ended the night, first name; '' when nobody is known (a night closed before D-39). */
	byName: string;
	/** This phone's first name; null when it has no session, only a kept person. */
	meName: string | null;
	/** You ended it: the "Night saved" variant (H-09). */
	byMe: boolean;
	recap: RecapTotals | null;
	tonight: MyPerformanceTonight[];
	kept: boolean;
	/** End now's Undo is open until then (ms); null once the night is closed. */
	undoUntil: number | null;
}

export interface EndedFacts {
	sang: string;
	night: string;
	loud: { title: string; people: number } | null;
}

export interface EndedCopy {
	saved: boolean;
	sign: string;
	lead: string;
	/** The facts card; null in Night saved and when nobody sang (flows/12). */
	facts: EndedFacts | null;
}

/** Your songs tonight, oldest first and once each, joined with " and ", and the most people who cheered one. */
function sangLine(tonight: MyPerformanceTonight[]): string {
	if (!tonight.length) return t.state.ended.cheeredOn;
	const titles = [...new Set([...tonight].reverse().map((p) => p.song.title))];
	const best = Math.max(...tonight.map((p) => p.cheers));
	return t.state.ended.youSang(titles.join(' and '), best || undefined);
}

export function endedCopy(s: EndedSource): EndedCopy {
	const name = s.byName || t.state.someone;
	const sang = !!s.recap && s.recap.songs > 0;
	const night = s.recap ? t.host.endNight.nightLine(s.recap) : '';
	if (s.byMe)
		return {
			saved: true,
			sign: t.state.ended.saved,
			// H-09 §3: the night's line, or "You ended the night" when nobody sang (DL-BLD-320); never your own name in the third person (#5089).
			lead: s.recap && !sang ? t.state.ended.savedNoSongs : t.state.ended.savedLine(night),
			facts: null
		};
	return {
		saved: false,
		sign: t.state.ended.title,
		// A phone known only by its kept person (no session) has no name here: it is thanked for coming.
		lead: sang && s.meName ? t.state.ended.by(name, s.meName) : t.state.ended.byNoSongs(name),
		facts:
			sang && s.recap
				? {
						sang: sangLine(s.tonight),
						night,
						loud: s.recap.loud ? { title: s.recap.loud.song.title, people: s.recap.loud.cheers } : null
					}
				: null
	};
}

/** The live room's night, while End the night's window is open; null otherwise. */
export function liveSource(p: Pick<PartyStore, 'room' | 'me' | 'people' | 'recap'>): EndedSource | null {
	const ended = p.room?.ended;
	if (!ended || !p.me) return null;
	const by = ended.by;
	const me = p.me;
	return {
		byName: p.people.get(by.singerId)?.firstName ?? '',
		meName: p.people.get(me.singerId)?.firstName ?? me.name,
		byMe: by.singerId === me.singerId || (!!by.personId && by.personId === me.personId),
		recap: p.recap,
		tonight: me.tonight ?? [],
		kept: me.kept,
		undoUntil: Date.parse(ended.undoUntil)
	};
}

/** What `GET /api/room/ended`'s answer means once the live end at `liveAt` went away (#4984). The night it closed has
 * the same instant; an Undo leaves no live end, so the answer is none or an earlier night from the last 12 h. Any other
 * failure says nothing either way, so the page asks again. */
export function settledAs(
	res: { ok: true; data: Pick<EndedView, 'at'> } | { ok: false; code: string },
	liveAt: string | null
): 'closed' | 'undone' | 'retry' {
	if (res.ok) return liveAt !== null && Date.parse(res.data.at) === Date.parse(liveAt) ? 'closed' : 'undone';
	return res.code === 'not_found' ? 'undone' : 'retry';
}

/** A cold load's view (`GET /api/room/ended`), with your name from the page's load. */
export const viewSource = (v: EndedView, meName: string | null): EndedSource => ({
	byName: v.byFirstName,
	meName,
	byMe: v.byMe,
	recap: v.recap,
	tonight: v.tonight,
	kept: v.kept,
	undoUntil: v.undoUntil === null ? null : Date.parse(v.undoUntil)
});
