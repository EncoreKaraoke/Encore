// T-13 Up next board (screens/tv/T-13): what the board shows, from the snapshot. Pure, so unit-tested.
import type { TvSnapshot } from '$lib/contract';
import type { PersonView } from '$lib/party/types';
import { t } from '$lib/copy/en-tv';
import { personOf } from './attract';

export interface BoardNow {
	singer: PersonView;
	partner?: PersonView;
	title: string;
	artist: string;
}

/** The copy chip: "{screen name} - Up next board", or "Up next board" for a screen nobody named (D-47). */
export const boardChip = (tv: TvSnapshot): string =>
	tv.screen.name ? t.tv.copy.board(tv.screen.name) : t.tv.t13.board;

/** The now card, or null for the mic-free card: nobody on stage, or a stage whose singer or song isn't sent. */
export function boardNow(tv: TvSnapshot): BoardNow | null {
	const now = tv.now;
	const singer = personOf(tv, now?.singer.singerId);
	const song = now?.song;
	if (!now || !singer || !song) return null;
	const partner = personOf(tv, now.partner?.singerId) ?? undefined;
	return { singer, ...(partner && { partner }), title: song.title, artist: song.artist };
}

/** What the progress fill is made from: the turn on stage and its playhead segment, or null with nobody on stage.
 *  A line, people or song change leaves it the same string, so the fill is made again only for a pause, resume,
 *  seek or new turn (the #2688 review). */
export function fillKeyOf(tv: Pick<TvSnapshot, 'now'>): string | null {
	const n = tv.now;
	return n ? `${n.turnId}|${n.state}|${n.positionSec}|${n.positionAt}|${n.durationSec}` : null;
}

/** How far into the song, 0..1, and how many ms are left to play: the progress fill runs from one to the end. */
export function progressOf(
	now: Pick<NonNullable<TvSnapshot['now']>, 'state' | 'positionSec' | 'positionAt' | 'durationSec'>,
	nowMs: number
): { from: number; leftMs: number } {
	const dur = now.durationSec;
	if (!(dur > 0)) return { from: 0, leftMs: 0 };
	const since = now.state === 'playing' ? Math.max(0, (nowMs - Date.parse(now.positionAt)) / 1000) : 0;
	const at = Math.min(dur, Math.max(0, now.positionSec + since));
	return { from: at / dur, leftMs: (dur - at) * 1000 };
}
