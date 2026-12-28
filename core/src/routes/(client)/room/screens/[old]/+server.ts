// ENC-NGSET-090 (AT-SET-35): a screen's page and Add a screen's page went inline into Screens' rows (ENC-NGSET-005),
// so an old `/room/screens/{id}` or `/room/screens/add` lands on Screens, its query kept (a fixture's `?at=`). The
// target is this app's own path, never one taken from the request.
import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url }) => redirect(308, `/room/screens${url.search}`);
