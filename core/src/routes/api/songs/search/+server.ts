// D-36 GET /api/songs/search?q=&part=library|online&limit= -> ApiOk<SearchResult>. Joined. An empty `q` answers the
// door's chips; `part=library` never touches the network and `part=online` never scans the library (R15). See
// docs/SERVER.md#song-search.
import type { RequestHandler } from '@sveltejs/kit';
import { asCaller, fail, ok, takeSearch } from '$lib/server/songs/http';
import { LIMIT_MAX, ONLINE_MIN, Q_MAX, searchLibrary, searchOnlineSongs, suggestions } from '$lib/server/songs/catalog';

export const GET: RequestHandler = (event) =>
	asCaller(event, async (app, caller) => {
		const params = event.url.searchParams;
		const q = (params.get('q') ?? '').trim();
		const part = params.get('part') ?? 'library';
		const limitRaw = params.get('limit');
		const limit = limitRaw === null ? LIMIT_MAX : Number(limitRaw);
		if (q.length > Q_MAX || (part !== 'library' && part !== 'online')) return fail(400, 'bad_request');
		if (!Number.isInteger(limit) || limit < 1 || limit > LIMIT_MAX) return fail(400, 'bad_request');
		if (!q) return ok(suggestions(app, caller));
		if (part === 'online' && q.length < ONLINE_MIN) return fail(400, 'bad_request');
		if (!takeSearch(app, caller.singerId)) return fail(429, 'rate_limited', { 'Retry-After': '1' });
		if (part === 'library') {
			const result = searchLibrary(app, q, limit);
			// A settled query that found something feeds the chips; the library part is the one every query sends. Not
			// for someone who chose "Don't keep my nights".
			const keeps = app.nights.isRecording([caller.owner.singerId, caller.owner.personId]);
			if (result.total > 0 && keeps) app.searchLog.log(app.activeRoomId, caller.owner, q.toLowerCase(), app.now());
			return ok(result);
		}
		const online = await searchOnlineSongs(app, q, limit);
		return online ? ok(online) : fail(503, 'offline_worker');
	});
