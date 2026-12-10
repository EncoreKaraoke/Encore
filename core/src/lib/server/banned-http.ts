// D-49's admin endpoints (A-26), over the app's `BanList`. See docs/SERVER.md#banned-songs.
import { json, type RequestEvent } from '@sveltejs/kit';
import type { ApiOk } from '$lib/contract';
import { getApp } from './app';
import { requireAdmin } from './host-gate';
import { apiFail } from './http/api';
import { readJsonBody } from './http/json-body';
import { bansOf, type BanWrite } from './banned';

const STATUS = { bad_request: 400, duplicate: 409, forbidden: 403, not_found: 404 } as const;

const okRev = <T>(data: T, rev: number) => json({ ok: true, rev, data } satisfies ApiOk<T>);

/** A write's answer, or a 500 when `global_settings` could not be written (03 D-49 Errors). */
function answer<T, R>(write: () => BanWrite<T>, wrap: (value: T) => R): Response {
	let result: BanWrite<T>;
	try {
		result = write();
	} catch (err) {
		console.error(`[core] banned songs: the settings write failed (${(err as Error).name})`);
		return apiFail(500, 'internal', true);
	}
	if (!result.ok) return apiFail(STATUS[result.code], result.code, false, undefined, result.detail);
	return okRev(wrap(result.value), bansOf(getApp()).rev);
}

/** Behind the hooks' prefix rule, each handler checks the admin too (D-03). */
const asAdmin =
	(fn: (event: RequestEvent) => Response | Promise<Response>) =>
	(event: RequestEvent): Response | Promise<Response> =>
		requireAdmin(event.cookies) ?? fn(event);

export const listBans = asAdmin(() => {
	const bans = bansOf(getApp());
	return okRev(bans.admin(), bans.rev);
});

/** `{ mediaId }` (a library song) or `{ title, artist }` (an online hit). */
export const addBan = asAdmin(async ({ request }) => {
	const app = getApp();
	const body = await readJsonBody(request);
	if (!body) return apiFail(400, 'bad_request');
	let title = body.title;
	let artist = body.artist;
	if (typeof body.mediaId === 'string') {
		const m = app.mediaById.get(body.mediaId);
		// A song in its delete Undo window is no library song (#5036).
		if (!m || app.pendingDeletes.has(m.id)) return apiFail(404, 'not_found');
		[title, artist] = [m.title, m.artist ?? ''];
	}
	if (typeof title !== 'string' || typeof artist !== 'string') return apiFail(400, 'bad_request');
	const [t, a] = [title, artist];
	return answer(
		() => bansOf(app).add(t, a, app.now()),
		(song) => ({ song })
	);
});

export const removeBan = asAdmin(({ params }) =>
	answer(
		() => bansOf(getApp()).remove(params.key ?? ''),
		(song) => ({ song })
	)
);

/** `{ allowed: boolean }`: let the built-in song through, or ban it again (#3583). */
export const putBuiltin = asAdmin(async ({ request }) => {
	const body = await readJsonBody(request);
	if (!body) return apiFail(400, 'bad_request');
	return answer(
		() => bansOf(getApp()).setBuiltinAllowed(body.allowed),
		(allowed) => ({ allowed })
	);
});

export const putPhrases = asAdmin(async ({ request }) => {
	const body = await readJsonBody(request);
	if (!body) return apiFail(400, 'bad_request');
	return answer(
		() => bansOf(getApp()).setPhrases(body.phrases),
		(phrases) => ({ phrases })
	);
});

export const resetPhrases = asAdmin(() =>
	answer(
		() => ({ ok: true, value: bansOf(getApp()).resetPhrases() }),
		(phrases) => ({ phrases })
	)
);
