// POST /api/host/people/reset-code — { personId } -> a one-time code, valid 15 minutes, that lets a person with a
// saved account set a new password. Host only. The code is in this response alone, never stored or logged in plain.
// See docs/SERVER.md#saved-accounts.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { can } from '$lib/server/capabilities';
import { isHost } from '$lib/server/host-gate';
import { readJsonBody, requiredString } from '$lib/server/http/json-body';
import { issueResetCode } from '$lib/server/people/accounts';

export const POST: RequestHandler = async ({ request, cookies }) => {
	if (!can({ host: isHost(cookies) }, 'people:reset'))
		return json({ error: 'only the host can reset a password' }, { status: 403 });
	const app = getApp();
	const personId = requiredString(await readJsonBody(request), 'personId');
	if (!personId) return json({ error: 'personId required' }, { status: 400 });
	if (!app.people.exists(personId)) return json({ error: 'unknown person' }, { status: 404 });
	const issued = issueResetCode(app, personId);
	if (!issued) return json({ error: 'no saved account' }, { status: 409 });
	return json(issued, { headers: { 'cache-control': 'no-store' } });
};
