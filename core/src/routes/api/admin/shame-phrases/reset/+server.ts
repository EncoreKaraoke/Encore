// D-49 (A-26): POST -> ApiOk<{ phrases }>, the 8 defaults. Admin only. See $lib/server/banned-http.
import type { RequestHandler } from '@sveltejs/kit';
import { resetPhrases } from '$lib/server/banned-http';

export const POST: RequestHandler = (event) => resetPhrases(event);
