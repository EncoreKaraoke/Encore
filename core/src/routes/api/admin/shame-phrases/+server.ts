// D-49 (A-26): PUT { phrases } -> ApiOk<{ phrases }>, the cleaned list. Admin only. See $lib/server/banned-http.
import type { RequestHandler } from '@sveltejs/kit';
import { putPhrases } from '$lib/server/banned-http';

export const PUT: RequestHandler = (event) => putPhrases(event);
