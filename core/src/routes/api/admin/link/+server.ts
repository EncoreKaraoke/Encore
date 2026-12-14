// D-30 GET /api/admin/link: the current Admin link, for A-20's Show and Copy. Admin only, never cached, and only
// for a key minted at boot: with ENCORE_ADMIN_TOKEN set it says `{ fixed: true }` and never hands the key back.
// The key session's alone (#3812): a login admin gets 403 `need: 'key'`, or the key would turn it into one (D-46).
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { apiError, requireAdmin } from '$lib/server/host-gate';
import { joinOrigin } from '$lib/server/public-origin';

export const GET: RequestHandler = async ({ cookies, request, url, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	if (locals.caller.adminVia !== 'key') return apiError(403, 'forbidden', { need: 'key' });
	const app = getApp();
	const key = app.hostKey.mintedKey();
	const headers = { 'cache-control': 'no-store' };
	if (!key) return json({ ok: true, data: { fixed: true } }, { headers });
	const base = `${joinOrigin(request, url, app.settings)}/admin#k=`;
	return json({ ok: true, data: { link: `${base}${key}`, masked: `${base}ADMIN-KEY-••••` } }, { headers });
};
