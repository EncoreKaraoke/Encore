// D-03 the admin door. POST { key } -> an `encore_admin` session; GET -> am I signed in; DELETE -> sign out this
// browser. GET and POST are the only `/api/admin/*` calls open without a session. See docs/SERVER.md#the-host-key.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { ADMIN_COOKIE, ADMIN_SESSION_MS } from '$lib/server/host-key';
import { apiError as fail, requireAdmin } from '$lib/server/host-gate';
import { publicOriginIsHttps } from '$lib/server/public-origin';
import { readJsonBody, requiredString } from '$lib/server/http/json-body';

export const GET: RequestHandler = async ({ cookies, locals }) => {
	const app = getApp();
	const via = locals.caller.adminVia;
	if (!via) return json({ ok: true, data: { signedIn: false } });
	const until = app.hostKey.until(cookies.get(ADMIN_COOKIE), app.now());
	return json({
		ok: true,
		data: { signedIn: true, via, ...(via === 'key' && until && { until: new Date(until).toISOString() }) }
	});
};

export const POST: RequestHandler = async ({ request, cookies, url }) => {
	const app = getApp();
	const body = await readJsonBody(request);
	if (!body) return fail(400, 'bad_request');
	const key = requiredString(body, 'key');
	if (!key) return fail(400, 'bad_request');
	// No per-address lockout (D-30 R20): it could not slow guessing without locking out an admin behind a guest's NAT.
	if (!app.hostKey.matches(key)) return fail(401, 'forbidden');
	// Always a fresh token, so a cookie planted from another port on this host is never promoted.
	const now = app.now();
	cookies.set(ADMIN_COOKIE, app.hostKey.open(now), {
		path: '/',
		httpOnly: true,
		// Strict: no other site can make a request that carries it. The sign-in page is same-site, so the swap still lands.
		sameSite: 'strict',
		secure: publicOriginIsHttps(request, url),
		maxAge: ADMIN_SESSION_MS / 1000
	});
	return json({ ok: true, data: { until: new Date(now + ADMIN_SESSION_MS).toISOString(), via: 'key' } });
};

export const DELETE: RequestHandler = async ({ cookies, request, url, locals }) => {
	const refused = requireAdmin({ cookies, locals });
	if (refused) return refused;
	// A login session has no row to revoke for this browser (D-30).
	if (locals.caller.adminVia === 'login') return fail(409, 'stale', { via: 'login' });
	getApp().hostKey.revoke(cookies.get(ADMIN_COOKIE));
	// The set's own `secure` (#3891): a Secure clear from a plain-HTTP origin is dropped.
	cookies.delete(ADMIN_COOKIE, { path: '/', secure: publicOriginIsHttps(request, url) });
	return json({ ok: true, data: { signedIn: false } });
};
