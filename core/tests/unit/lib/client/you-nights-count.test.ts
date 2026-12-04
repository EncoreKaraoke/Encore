// ENC-API-135 (D-35, G-29): "Your nights" is GET /api/me/nights' own `count`, cached per singer in
// $lib/client/you/nights.ts. Until the answer is in, and after a not_joined / internal, G-29 shows "–", never a 0.
import { afterEach, expect, test } from 'bun:test';
import { get } from 'svelte/store';
import { forgetNights, loadNights, nightsCount, nightsCountLabel, NIGHTS_COUNT_UNKNOWN } from '$lib/client/you/nights';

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

test('an answer that lands after a later load for someone else is not kept', async () => {
	let land = (_: Response) => {};
	const late = loadNights('maya', (() => new Promise<Response>((r) => (land = r))) as unknown as typeof fetch);
	await loadNights('theo', answer({ ok: true, data: { keep: true, count: 0, nights: [] } }));
	land(new Response(JSON.stringify(MAYA)));
	await late;
	expect(get(nightsCount)).toEqual({ singer: 'theo', count: 0 });
	expect(nightsCountLabel(get(nightsCount), 'theo')).toBe('0');
});
