// D-49 GET /api/songs/shame-phrases -> ApiOk<{ phrases }>: the headline pool for a custom ban's popup. Joined. The
// phone picks the line itself (G-06 §12).
import type { RequestHandler } from '@sveltejs/kit';
import { asCaller, ok } from '$lib/server/songs/http';
import { bansOf } from '$lib/server/banned';

export const GET: RequestHandler = (event) => asCaller(event, (app) => ok({ phrases: bansOf(app).phrases() }));
