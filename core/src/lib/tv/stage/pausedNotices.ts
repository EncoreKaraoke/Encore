// T-04 while paused (the ruling on #2111): T-06's Paused band wins, so a room notice live then waits, and on resume
// shows for its whole window from the resume. Pure; `LyricStage` keeps the lists.
import type { TvNoticeView } from '$lib/party/types';

const live = (n: TvNoticeView, now: number) => Date.parse(n.expiresAt) > now;

/** Paused: add to `held` every notice the top band would show now (a copy from an earlier resume included), once.
 *  Newest first, as the server sends them: the new arrivals go in front. */
export function holdWhilePaused(
	held: readonly TvNoticeView[],
	showing: readonly TvNoticeView[],
	now: number
): TvNoticeView[] {
	const ids = new Set(held.map((n) => n.id));
	const add = showing.filter((n) => {
		if (ids.has(n.id) || !live(n, now)) return false;
		ids.add(n.id);
		return true;
	});
	return add.length ? [...add, ...held] : [...held];
}

/** Resumed at `now`: each held notice again, its own window (`at` → `expiresAt`) counted from the resume. The copy's
 *  `at` moves to the resume too, so a later pause and resume give it the same window again, not a longer one. */
export function retime(held: readonly TvNoticeView[], now: number): TvNoticeView[] {
	return held.map((n) => ({
		...n,
		at: new Date(now).toISOString(),
		expiresAt: new Date(now + Math.max(0, Date.parse(n.expiresAt) - Date.parse(n.at))).toISOString()
	}));
}

/** What the top band shows: the re-timed copies in place of the server's own copies of them (after a short pause the
 *  server's may still be live, with less of its window left), newest first by `at` (TVS-17), so a notice that came
 *  after the resume goes ahead of them; the copies, all `at` the resume, keep the held order (a stable sort). */
export function topNotices(resumed: readonly TvNoticeView[], notices: readonly TvNoticeView[]): TvNoticeView[] {
	if (!resumed.length) return [...notices];
	const ids = new Set(resumed.map((n) => n.id));
	return [...resumed, ...notices.filter((n) => !ids.has(n.id))].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
