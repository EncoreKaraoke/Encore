// #2881 GET /api/room/history -> ApiOk<RoomHistory>: The room loves' head, for a caller joined to the room on now (the
// shelves' gate; shelves/reads.ts). See docs/SERVER.md#room-history.
import type { RequestHandler } from '@sveltejs/kit';
import { readResponse } from '$lib/server/reads/result';
import { historyRead } from '$lib/server/shelves/reads';

export const GET: RequestHandler = async (event) => readResponse(historyRead(event));
