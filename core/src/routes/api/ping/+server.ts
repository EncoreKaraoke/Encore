// A-14's reach check (#5202): open to anyone who can reach the box, so it answers nothing a stranger could use. No
// body and no headers of its own: /health names the runtime and the room, which a reach check has no need of.
import type { RequestHandler } from './$types';

export const HEAD: RequestHandler = () => new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
