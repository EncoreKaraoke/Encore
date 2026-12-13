// D-36 GET /api/room/surprise?not=&seed= -> ApiOk<{ song }> (G-11 Surprise me): one ready song, uniformly at random,
// that is not on stage, in the line or sung tonight, and not `not`. Joined; `song: null` when fewer than 3 qualify,
// an answer and not a fault, so no browser logs it as a failed request. `seed` makes the pick repeatable for the
// parity suite, and only in a fixture build with ENCORE_FIXTURES=1 from loopback (as D-32). See songs/reads.ts.
import type { RequestHandler } from '@sveltejs/kit';
import { asCaller, fail, ok } from '$lib/server/songs/http';
import { surpriseRead } from '$lib/server/songs/reads';

export const GET: RequestHandler = (event) =>
	asCaller(event, () => {
		const q = event.url.searchParams;
		const r = surpriseRead(event, q.get('not'), q.get('seed'));
		return r.ok ? ok(r.data) : fail(r.status, r.code);
	});
