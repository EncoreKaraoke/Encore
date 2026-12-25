// #6103: GET /api/lists?provider=&kind=&region=&tag=&limit= -> ApiOk<ListRef[]>: the outside lists of every provider
// an admin turned on. Joined; under search's online cap, since a miss in the cache asks the provider.
// See docs/SERVER.md#outside-lists.
import type { RequestHandler } from '@sveltejs/kit';
import { asCaller, fail, ok, takeSearch } from '$lib/server/songs/http';
import { isListKind } from '$lib/contract/lists';
import { listsOf } from '$lib/server/lists/service';

const LIMIT_MAX = 50;

export const GET: RequestHandler = (event) =>
	asCaller(event, async (app, caller) => {
		const p = event.url.searchParams;
		const kind = p.get('kind');
		const limitRaw = p.get('limit');
		const limit = limitRaw === null ? 20 : Number(limitRaw);
		const region = p.get('region') ?? undefined;
		const tag = p.get('tag')?.trim() || undefined;
		const provider = p.get('provider') ?? undefined;
		if (
			(kind !== null && !isListKind(kind)) ||
			!Number.isInteger(limit) ||
			limit < 1 ||
			limit > LIMIT_MAX ||
			(region !== undefined && !/^[A-Za-z]{2}$/.test(region)) ||
			(tag !== undefined && tag.length > 40) ||
			(provider !== undefined && !/^[a-z][a-z0-9-]{1,23}$/.test(provider))
		)
			return fail(400, 'bad_request');
		if (!takeSearch(app, caller.singerId, 'online')) return fail(429, 'rate_limited', { 'Retry-After': '1' });
		return ok(
			await listsOf(app).browse({
				...(kind ? { kind } : {}),
				...(region ? { region: region.toUpperCase() } : {}),
				...(tag ? { tag } : {}),
				...(provider ? { provider } : {}),
				limit
			})
		);
	});
