// ENC-NGSET-011: This phone's switches moved to Profile, so an old link or bookmark lands there, its query kept (a
// fixture's `?at=`). The target is this app's own path, never one taken from the request.
import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url }) => redirect(308, `/profile${url.search}`);
