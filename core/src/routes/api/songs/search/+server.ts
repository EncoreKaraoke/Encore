// D-36 GET /api/songs/search?q=&part=library|online&limit=&log=&cursor= -> ApiOk<SearchResult>. Joined, or an admin for the
// library (A-26, ADM-SH-11). An empty `q` answers the door's chips; `part=library` never touches the network and
// `part=online` never scans the library (R15). See docs/SERVER.md#song-search.
import type { RequestEvent, RequestHandler } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { asCaller, fail, ok, takeSearch } from '$lib/server/songs/http';
import { LIMIT_MAX, ONLINE_MIN, Q_MAX, searchLibrary, searchOnlineSongs, suggestions } from '$lib/server/songs/catalog';
import { decodeCursor } from '$lib/server/media/online-search';

/** A cursor this server wrote is well under this; anything longer is not one. */
const CURSOR_MAX = 16_384;

function query(params: URLSearchParams) {
	const q = (params.get('q') ?? '').trim();
	const raw = params.get('part') ?? 'library';
	const part: 'library' | 'online' = raw === 'online' ? 'online' : 'library';
	const limitRaw = params.get('limit');
	const limit = limitRaw === null ? LIMIT_MAX : Number(limitRaw);
	// NEW-04: `cursor` is online paging only.
	const cursorRaw = params.get('cursor');
	const cursor = cursorRaw !== null && cursorRaw.length <= CURSOR_MAX ? decodeCursor(cursorRaw) : null;
	const bad =
		q.length > Q_MAX ||
		(raw !== 'library' && raw !== 'online') ||
		!Number.isInteger(limit) ||
		limit < 1 ||
		limit > LIMIT_MAX ||
		(cursorRaw !== null && (part !== 'online' || !q || cursor === null));
	return { q, part, limit, cursor: cursor ?? undefined, bad };
}

/** An admin session that isn't a guest in the room (A-26's Add a song): the library only, never logged, under one
 *  shared rate limit. */
function adminLibrary(event: RequestEvent): Response {
	const app = getApp();
	const { q, part, limit, bad } = query(event.url.searchParams);
	if (bad || part !== 'library' || !q) return fail(400, 'bad_request');
	if (!takeSearch(app, 'admin', 'library')) return fail(429, 'rate_limited', { 'Retry-After': '1' });
	return ok(searchLibrary(app, q, limit));
}

export const GET: RequestHandler = async (event) => {
	const res = await asCaller(event, async (app, caller) => {
		const params = event.url.searchParams;
		const { q, part, limit, cursor, bad } = query(params);
		if (bad) return fail(400, 'bad_request');
		if (!q) return ok(suggestions(app, caller));
		if (part === 'online' && q.length < ONLINE_MIN) return fail(400, 'bad_request');
		if (!takeSearch(app, caller.singerId, part)) return fail(429, 'rate_limited', { 'Retry-After': '1' });
		if (part === 'library') {
			const result = searchLibrary(app, q, limit, caller.singerId);
			// `log=1`: the person settled on this query (it stayed, or they acted on a result), so if it found something it
			// feeds the chips. The requests typing sends leave no trace (#2498). Not for "Don't keep my nights".
			const keeps = app.nights.isRecording([caller.owner.singerId, caller.owner.personId]);
			if (params.get('log') === '1' && result.total > 0 && keeps)
				app.searchLog.log(app.activeRoomId, caller.owner, q.toLowerCase(), app.now());
			return ok(result);
		}
		const online = await searchOnlineSongs(app, q, limit, caller.singerId, cursor);
		return online ? ok(online) : fail(503, 'offline_worker');
	});
	// Not joined: an admin still gets the library (asCaller ran nothing for a 401).
	return res.status === 401 && event.locals.caller.isAdmin ? adminLibrary(event) : res;
};
