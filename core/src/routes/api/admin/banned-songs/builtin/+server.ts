// D-49 (A-26, #3583): PUT /api/admin/banned-songs/builtin { allowed } -> ApiOk<{ allowed }>. On, Sweet Caroline is
// searched and queued like any other song; off (the default), banned again. Admin only. See $lib/server/banned-http.
import type { RequestHandler } from '@sveltejs/kit';
import { putBuiltin } from '$lib/server/banned-http';

export const PUT: RequestHandler = (event) => putBuiltin(event);
