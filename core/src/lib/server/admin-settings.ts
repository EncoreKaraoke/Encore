// D-03: `PUT /api/admin/{network,rules,profile}`, today's `PUT /api/settings` split in place by field group.
// Admin only. A field outside the route's group is a 400, so one route can never write another's settings.
// See docs/SERVER.md#settings-scopes.
import { json, type Cookies } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { adminError, requireAdmin } from '$lib/server/host-gate';
import { requireJsonType } from '$lib/server/http/json-body';
import { maxPhonesFromEnv } from '$lib/server/singers/join';
import type { GlobalSettings } from '$lib/contract';
import { GLOBAL_SETTINGS_GROUPS, type GlobalSettingsGroup } from '$lib/settings-groups';

export async function putGlobalGroup(
	group: GlobalSettingsGroup,
	{ request, cookies }: { request: Request; cookies: Pick<Cookies, 'get'> }
): Promise<Response> {
	const refused = requireAdmin(cookies);
	if (refused) return refused;
	requireJsonType(request);
	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return adminError(400, 'invalid json');
	}
	if (typeof body !== 'object' || body === null || Array.isArray(body)) return adminError(400, 'send an object');
	const allowed: readonly string[] = GLOBAL_SETTINGS_GROUPS[group];
	const stray = Object.keys(body).filter((field) => !allowed.includes(field));
	if (stray.length) return adminError(400, `not a ${group} setting: ${stray.join(', ')}`);
	// R7: the box's own setting wins, so the admin's row is read-only while it is set.
	if ('maxPhones' in body && maxPhonesFromEnv() !== null)
		return adminError(403, "The box's settings set the party size.", { env: 'ENCORE_MAX_PHONES' });

	const app = getApp();
	// setGlobal re-normalizes over current values, so a partial body is a valid patch and an invalid engine/model
	// pairing falls back rather than persisting.
	app.settings.setGlobal(body as Partial<GlobalSettings>);
	const settings = app.settings.getEffective(app.activeRoomId);
	app.publish({ type: 'settings:changed', settings });
	return json(settings);
}
