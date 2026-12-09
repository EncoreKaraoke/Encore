// GET /api/search?q=... — ONE search across every source, partitioned by readiness (ready, processing, still to
// make), each song once. `source` survives as an optional narrowing filter. No screen calls it now; the Playwright
// fixtures and specs use it as their song lookup (#3665). D-36's `GET /api/songs/search` is the phone's; both
// materialise online hits through `media/online-search.ts`.
import type { RequestEvent, RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError, isHost, joinedSingerId } from '$lib/server/host-gate';
import { localFixtureCaller } from '$lib/server/loopback';
import { Q_MAX } from '$lib/server/songs/catalog';
import { searchOnline } from '$lib/server/media/online-search';
import { partitionSearch } from '$lib/server/media/readiness';
import type { Media } from '$lib/contract';
import { secretMediaFor } from '$lib/server/realtime/surprise';
import { minutesLeft } from '$lib/on-deck';
import { fail, takeSearch } from '$lib/server/songs/http';

// #3811: it asks every online source and writes their hits to the catalog, so a caller with no session is refused
// before either: a joined singer, an admin, or a fixture build's own machine. The query is capped as D-36's is.
const allowed = (event: RequestEvent) =>
	joinedSingerId(event.cookies) !== undefined || isHost(event.cookies) || localFixtureCaller(event);

export const GET: RequestHandler = async (event) => {
	if (!allowed(event)) return apiError(401, 'not_joined');
	const { url } = event;
	const q = (url.searchParams.get('q') ?? '').trim();
	if (q.length > Q_MAX) return apiError(400, 'bad_request');
	const app = getApp();

	// Empty query returns recent + popular from this session; the readiness groups still come back empty, so the client renders one shape in both states.
	if (!q) {
		// A song waiting out its delete Undo window is not offered here either, nor a surprise (#1463): "just added" names it.
		const secret = secretMediaFor(app.state.entries, undefined, app.surpriseHolds?.live(app.now()));
		const byId = (id: string) => (app.pendingDeletes.has(id) || secret.has(id) ? undefined : app.mediaById.get(id));
		const recent = app.popularity.recent(6).map(byId).filter(Boolean);
		const popular = app.popularity.popular(6).map(byId).filter(Boolean);
		return json({ ready: [], processing: [], results: [], recent, popular });
	}

	// #4534: D-36's bucket, per singer, an admin's shared. A fixture build's own machine is the specs' polls, not a guest.
	const me = joinedSingerId(event.cookies);
	if (!localFixtureCaller(event) && !takeSearch(app, me ?? 'admin'))
		return fail(429, 'rate_limited', { 'Retry-After': '1' });
	const { media: materialized } = await searchOnline(app, q, url.searchParams.get('source'));

	// A song the host just deleted is offered nowhere while its Undo window runs, nor another singer's surprise (#4534).
	const secret = secretMediaFor(app.state.entries, me, app.surpriseHolds?.live(app.now()));
	const offered = (m: Media) => !app.pendingDeletes.has(m.id) && !secret.has(m.id);
	const { ready, processing, unacquired, clipped } = partitionSearch(
		q,
		[...app.mediaById.values()].filter(offered),
		materialized.filter(offered)
	);
	/* `results` keeps its name for the unacquired group: it is what still needs work to become karaoke.
	   `clipped` is REPORTED rather than acted on here: the phone already reveals in pages and can say "there
	   are more" honestly. */
	// Proposal 45: how long each unmade song takes to make, from this box's history. A COPY, never the live catalog object.
	const withMake = (m: Media): Media => {
		const rate = app.workerHub.makeSecPerAudioSec(m.source === 'local' ? 'local' : 'youtube');
		return rate == null || !m.durationSec ? m : { ...m, make: `${minutesLeft(rate * m.durationSec)} to make` };
	};
	return json({ ready, processing, results: unacquired.map(withMake), clipped });
};
