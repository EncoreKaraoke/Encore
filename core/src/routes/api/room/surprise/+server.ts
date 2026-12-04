// D-36 GET /api/room/surprise?not=&seed= -> ApiOk<{ song }> (G-11 Surprise me): one ready song, uniformly at random,
// that is not on stage, in the line or sung tonight, and not `not`. Joined; 404 when fewer than 3 qualify. `seed` makes
// the pick repeatable for the parity suite, and only with ENCORE_FIXTURES=1 from loopback (as D-32).
import type { RequestHandler } from '@sveltejs/kit';
import { asCaller, fail, ok } from '$lib/server/songs/http';
import { surprise } from '$lib/server/songs/catalog';
import { fixturesOn, isLoopbackAddress, isLoopbackHost } from '$lib/server/dev/fixture-route';

/** A small seeded generator (mulberry32): the same seed, the same picks. */
function seeded(seed: number): () => number {
	let s = seed >>> 0;
	return () => {
		s = (s + 0x6d2b79f5) >>> 0;
		let t = s;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export const GET: RequestHandler = (event) =>
	asCaller(event, (app, caller) => {
		const seedRaw = event.url.searchParams.get('seed');
		let random = Math.random;
		if (seedRaw !== null) {
			const local = isLoopbackAddress(event.getClientAddress()) && isLoopbackHost(event.url.hostname);
			if (!fixturesOn() || !local || !/^\d{1,10}$/.test(seedRaw)) return fail(400, 'bad_request');
			random = seeded(Number(seedRaw));
		}
		const song = surprise(app, caller, event.url.searchParams.get('not'), random);
		return song ? ok({ song }) : fail(404, 'not_found');
	});
