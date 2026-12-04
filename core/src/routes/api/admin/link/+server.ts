// D-30 GET /api/admin/link: the current Admin link, for A-20's Show and Copy. Admin only, never cached, and only
// for a key minted at boot: with ENCORE_ADMIN_TOKEN set it says `{ fixed: true }` and never hands the key back.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { requireAdmin } from '$lib/server/host-gate';
import { joinOrigin } from '$lib/server/public-origin';

export const GET: RequestHandler = async ({ cookies, request, url }) => {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	const key = getApp().hostKey.mintedKey();
	const headers = { 'cache-control': 'no-store' };
	if (!key) return json({ ok: true, data: { fixed: true } }, { headers });
	const base = `${joinOrigin(request, url)}/admin#k=`;
	return json({ ok: true, data: { link: `${base}${key}`, masked: `${base}••••••••` } }, { headers });
};
