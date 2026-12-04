// D-49 (A-26): DELETE /api/admin/banned-songs/{key} -> ApiOk<{ song }>, the removed row so Undo can POST it again.
// The built-in ban is 403. Admin only. See $lib/server/banned-http.
import type { RequestHandler } from '@sveltejs/kit';
import { removeBan } from '$lib/server/banned-http';

export const DELETE: RequestHandler = (event) => removeBan(event);
