// ENC-API-135 (D-35, G-29): "Your nights" is GET /api/me/nights' own `count`, cached per singer in
// $lib/client/you/nights.ts. Until the answer is in, and after a not_joined / internal, G-29 shows "–", never a 0.
import { afterEach, expect, test } from 'bun:test';
import { get } from 'svelte/store';
import {
	NIGHT_ROUTE,
	cameFromYou,
	forgetNights,
	lastNights,
	loadNights,
	nightsCount,
	nightsCountLabel,
	nightsDeleted,
	NIGHTS_COUNT_UNKNOWN
} from '$lib/client/you/nights';
import { phoneZone } from '$lib/phone-zone';

afterEach(() => forgetNights());

const answer = (body: unknown, status = 200) =>
	(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const MAYA = { ok: true, data: { keep: true, count: 3, nights: [{}, {}, {}] } };

test('the count is the response’s own count, cached for that singer only', async () => {
	expect(nightsCountLabel(get(nightsCount), 'maya')).toBe(NIGHTS_COUNT_UNKNOWN);
	const data = await loadNights('maya', answer(MAYA));
	expect(data?.count).toBe(3);
	expect(nightsCountLabel(get(nightsCount), 'maya')).toBe('3');
	expect(nightsCountLabel(get(nightsCount), 'theo')).toBe('–');
	forgetNights();
	expect(nightsCountLabel(get(nightsCount), 'maya')).toBe('–');
});

test('a refusal or a dead network leaves "–" with no error state, and never a 0', async () => {
	for (const f of [
		answer({ ok: false, code: 'not_joined', retryable: false }, 401),
		answer({ ok: false, code: 'internal', retryable: true }, 500),
		(async () => {
			throw new TypeError('offline');
		}) as unknown as typeof fetch
	]) {
		expect(await loadNights('maya', f)).toBeNull();
		expect(nightsCountLabel(get(nightsCount), 'maya')).toBe('–');
	}
	// No singer, no request.
	expect(await loadNights(undefined, answer(MAYA))).toBeNull();
});

test("#4016: the read sends the phone's zone, so the dates are in it", async () => {
	const seen: Request[] = [];
	const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
		seen.push(new Request(new URL(String(input), 'http://box'), init));
		return new Response(JSON.stringify(MAYA));
	}) as unknown as typeof fetch;
	await loadNights('maya', f);
	const url = new URL(seen[0]!.url);
	expect(url.pathname).toBe('/api/me/nights');
	expect(url.searchParams.get('tz')).toBe(phoneZone());
	expect(seen[0]!.headers.get('accept')).toBe('application/json');
});

test('#4017: Delete my history leaves a 0 for that singer, and a failed read keeps the cached count', async () => {
	await loadNights('maya', answer(MAYA));
	nightsDeleted('theo');
	expect(nightsCountLabel(get(nightsCount), 'maya')).toBe('3');
	nightsDeleted('maya');
	expect(nightsCountLabel(get(nightsCount), 'maya')).toBe('0');
	expect(await loadNights('maya', answer({ ok: false, code: 'internal', retryable: true }, 500))).toBeNull();
	expect(nightsCountLabel(get(nightsCount), 'maya')).toBe('0');
});

test('#4975 (G-33 §5): the last list is kept for that singer, so a failed read (offline) can still show it', async () => {
	expect(lastNights('maya')).toBeNull();
	await loadNights('maya', answer(MAYA));
	expect(await loadNights('maya', answer({ ok: false, code: 'internal', retryable: true }, 500))).toBeNull();
	expect(lastNights('maya')).toEqual(MAYA.data as never);
	expect(lastNights('theo')).toBeNull();
	expect(lastNights(undefined)).toBeNull();
	nightsDeleted('maya');
	expect(lastNights('maya')).toEqual({ keep: true, count: 0, nights: [] });
	forgetNights();
	expect(lastNights('maya')).toBeNull();
});

test("#4974 (G-33 AT-03): Back's from-You is set on arrival from /you and kept across a round trip to a night", () => {
	const from = (pathname: string, id: string | null = null) => ({ url: { pathname }, route: { id } });
	expect(cameFromYou(false, { type: 'link', from: from('/you', '/(client)/you') })).toBe(true);
	// Back from a night keeps it, either way it was.
	expect(cameFromYou(true, { type: 'popstate', from: from('/you/nights/n1', NIGHT_ROUTE) })).toBe(true);
	expect(cameFromYou(false, { type: 'popstate', from: from('/you/nights/n1', NIGHT_ROUTE) })).toBe(false);
	// From anywhere else, or a cold load, it is not.
	expect(cameFromYou(true, { type: 'link', from: from('/search', '/(client)/search') })).toBe(false);
	expect(cameFromYou(true, { type: 'enter', from: null })).toBe(false);
});

test('an answer that lands after a later load for someone else is not kept', async () => {
	let land = (_: Response) => {};
	const late = loadNights('maya', (() => new Promise<Response>((r) => (land = r))) as unknown as typeof fetch);
	await loadNights('theo', answer({ ok: true, data: { keep: true, count: 0, nights: [] } }));
	land(new Response(JSON.stringify(MAYA)));
	await late;
	expect(get(nightsCount)).toEqual({ singer: 'theo', count: 0 });
	expect(nightsCountLabel(get(nightsCount), 'theo')).toBe('0');
});
