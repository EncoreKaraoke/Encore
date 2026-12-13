// D-46 GET /api/admin/accounts?cursor= -> ApiOk<AccountPage> (A-17): every kept person, last seen newest first, 50 a
// page; `total` counts them all, `next` is the opaque cursor of the page after. Admin only. See
// docs/SERVER.md#saved-accounts.
import type { RequestHandler } from '@sveltejs/kit';
import type { AccountPage } from '$lib/contract/admin-http';
import { getApp } from '$lib/server/app';
import { apiError, requireAdmin } from '$lib/server/host-gate';
import { apiOk } from '$lib/server/http/api';
import { accountRows } from '$lib/server/people/admin';

const PAGE = 50;
const cursorOf = (i: number) => Buffer.from(`a${i}`).toString('base64url');
function readCursor(c: string | null): number | null {
	if (c === null) return 0;
	const m = /^a(\d+)$/.exec(Buffer.from(c, 'base64url').toString());
	return m ? Number(m[1]) : null;
}

export const GET: RequestHandler = async ({ cookies, url, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	const from = readCursor(url.searchParams.get('cursor'));
	if (from === null) return apiError(400, 'bad_request');
	const rows = accountRows(getApp());
	const page: AccountPage = { items: rows.slice(from, from + PAGE), total: rows.length };
	return apiOk({ ...page, ...(from + PAGE < rows.length ? { next: cursorOf(from + PAGE) } : {}) });
};
