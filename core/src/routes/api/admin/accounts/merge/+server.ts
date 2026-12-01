// POST /api/admin/accounts/merge — { from, into }: one kept person becomes another, in one transaction. Host only.
// See docs/SERVER.md#saved-accounts.
import type { RequestHandler } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { getApp } from '$lib/server/app';
import { can } from '$lib/server/capabilities';
import { isHost } from '$lib/server/host-gate';
import { readJsonBody, requiredString } from '$lib/server/http/json-body';
import { mergeAccounts } from '$lib/server/people/admin';

const REFUSED = {
	same: { status: 400, error: 'pick two different people' },
	unknown: { status: 404, error: 'unknown person' },
	pending: { status: 409, error: 'one of them is being deleted' }
} as const;

export const POST: RequestHandler = async ({ request, cookies }) => {
	if (!can({ host: isHost(cookies) }, 'people:reset'))
		return json({ error: 'only the host can merge accounts' }, { status: 403 });
	const body = await readJsonBody(request);
	const from = requiredString(body, 'from');
	const into = requiredString(body, 'into');
	if (!from || !into) return json({ error: 'from and into required' }, { status: 400 });
	const refused = mergeAccounts(getApp(), from, into);
	if (refused) return json({ error: REFUSED[refused].error }, { status: REFUSED[refused].status });
	return json({ merged: true });
};
