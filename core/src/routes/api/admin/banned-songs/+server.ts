// D-49 (A-26): GET -> ApiOk<BannedSongsAdmin>; POST { mediaId } | { title, artist } -> ApiOk<{ song }>. Admin only.
// See $lib/server/banned-http.
import type { RequestHandler } from '@sveltejs/kit';
import { addBan, listBans } from '$lib/server/banned-http';

export const GET: RequestHandler = (event) => listBans(event);
export const POST: RequestHandler = (event) => addBan(event);
