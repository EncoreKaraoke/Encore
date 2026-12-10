// T-13 Up next board (screens/tv/T-13): what the board shows, from the snapshot. Pure, so unit-tested.
import type { TvSnapshot } from '$lib/contract';
import type { PersonView } from '$lib/party/types';
import { t } from '$lib/copy/en-tv-screens';
import { personIn } from '../person';
import { playheadRuns } from '$lib/playhead';

export interface BoardNow {
	singer: PersonView;
	partner?: PersonView;
	title: string;
	artist: string;
}

/** The copy chip: the screen's name, or "Board" for a screen nobody named (D-47); the Up next card beside it says
 *  what the board is, so the chip doesn't say it again. */
export const boardChip = (tv: TvSnapshot): string => tv.screen.name || t.tv.t13.board;

/** The now card, or null for the mic-free card: nobody on stage, or a stage whose singer or song isn't sent. */
export function boardNow(tv: TvSnapshot): BoardNow | null {
	const now = tv.now;
	const singer = personIn(tv, now?.singer.singerId);
	const song = now?.song;
	if (!now || !singer || !song) return null;
	const partner = personIn(tv, now.partner?.singerId) ?? undefined;
	return { singer, ...(partner && { partner }), title: song.title, artist: song.artist };
}

/** What the progress fill is made from: the turn on stage and its playhead segment, or null with nobody on stage.
 *  A line, people or song change leaves it the same string, so the fill is made again only for a pause, resume,
 *  seek or new turn (the #2688 review). Playing, the playhead is the server time its song started: the TV's position
 *  reports re-anchor `positionSec`/`positionAt` with no broadcast, so the next broadcast for anything else carries a
 *  new pair for the same place, and within `FILL_SAME_MS` of `was` it keeps that key (#4375). */
export function fillKeyOf(tv: Pick<TvSnapshot, 'now'>, was: string | null = null): string | null {
	const n = tv.now;
	if (!n) return null;
	const head = `${n.turnId}|${n.state}|${n.durationSec}`;
	const at = Date.parse(n.positionAt);
	if (!playheadRuns(n.state) || !Number.isFinite(at)) return `${head}|${n.positionSec}|${n.positionAt}`;
	const origin = at - n.positionSec * 1000;
	const cut = was?.lastIndexOf('|') ?? -1;
	const same = was?.slice(0, cut) === head && Math.abs(Number(was.slice(cut + 1)) - origin) <= FILL_SAME_MS;
	return same ? was : `${head}|${origin}`;
}
/** #4375: as the copy clock's own jump (`createFollowClock`), a playhead under this far from the fill's is in step. */
export const FILL_SAME_MS = 100;

/** How far into the song, 0..1, and how many ms are left to play, at `sec` (the copy clock, #2863): the progress
 *  fill runs from one to the end. */
export function progressAt(sec: number, durationSec: number): { from: number; leftMs: number } {
	if (!(durationSec > 0)) return { from: 0, leftMs: 0 };
	const at = Math.min(durationSec, Math.max(0, sec));
	return { from: at / durationSec, leftMs: (durationSec - at) * 1000 };
}
