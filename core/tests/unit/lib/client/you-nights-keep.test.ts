// G-33's Keep my nights switch (#4018). Keep off answers the list empty while the kept nights stay, so turning it back
// on reads the list again; turning it off reads nothing; a refusal throws for C13's optimistic toggle to undo.
import { afterEach, expect, test } from 'bun:test';
import { get } from 'svelte/store';
import { forgetNights, loadNights, nightsCount, nightsCountLabel, saveKeep } from '$lib/client/you/nights';
import type { MeNights } from '$lib/contract/nights';

afterEach(() => forgetNights());

const OFF: MeNights = { keep: false, count: 0, nights: [] };
const KEPT = { keep: true, count: 2, nights: [{ id: 'n2' }, { id: 'n1' }] } as unknown as MeNights;

function fake(answers: Record<string, unknown>, seen: string[] = []): typeof fetch {
	return (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = new URL(String(input), 'http://box');
		seen.push(`${init?.method ?? 'GET'} ${url.pathname}`);
		const body = answers[`${init?.method ?? 'GET'} ${url.pathname}`];
		return new Response(JSON.stringify(body), { status: (body as { ok?: boolean })?.ok === false ? 500 : 200 });
	}) as unknown as typeof fetch;
}

test('Keep back on reads the list again, so the kept nights show', async () => {
	const seen: string[] = [];
	const f = fake(
		{ 'PUT /api/me/nights/keep': { ok: true, data: { keep: true } }, 'GET /api/me/nights': { ok: true, data: KEPT } },
		seen
	);
	expect(await saveKeep('theo', true, OFF, f)).toEqual(KEPT);
	expect(seen).toEqual(['PUT /api/me/nights/keep', 'GET /api/me/nights']);
});

test('Keep off reads nothing more; a refusal throws', async () => {
	const seen: string[] = [];
	const f = fake({ 'PUT /api/me/nights/keep': { ok: true, data: { keep: false } } }, seen);
	expect(await saveKeep('theo', false, KEPT, f)).toEqual({ ...KEPT, keep: false });
	expect(seen).toEqual(['PUT /api/me/nights/keep']);
	const refused = fake({ 'PUT /api/me/nights/keep': { ok: false, code: 'internal', retryable: true } });
	await expect(saveKeep('theo', true, OFF, refused)).rejects.toMatchObject({ ok: false, code: 'internal' });
});

test('#4038 review: tap on, then off; off is refused and on lands ok: the refusal carries the server’s Keep on', async () => {
	let landOn = (_: Response) => {};
	const on = (async () => new Promise<Response>((r) => (landOn = r))) as unknown as typeof fetch;
	const first = saveKeep('theo', true, OFF, on);
	await new Promise((r) => setTimeout(r, 0));
	// Keep on's PUT lands while Keep off's is still out: it is superseded, so it returns null.
	const seen: string[] = [];
	let refuseOff = (_: Response) => {};
	const off = (async (input: RequestInfo | URL, init?: RequestInit) => {
		seen.push(`${init?.method ?? 'GET'} ${new URL(String(input), 'http://box').pathname}`);
		return init?.method === 'PUT'
			? new Promise<Response>((r) => (refuseOff = r))
			: new Response(JSON.stringify({ ok: true, data: KEPT }));
	}) as unknown as typeof fetch;
	const second = saveKeep('theo', false, OFF, off);
	await new Promise((r) => setTimeout(r, 0));
	landOn(new Response(JSON.stringify({ ok: true, data: { keep: true } })));
	expect(await first).toBeNull();
	refuseOff(new Response(JSON.stringify({ ok: false, code: 'internal', retryable: true }), { status: 500 }));
	await expect(second).rejects.toMatchObject({ ok: false, code: 'internal', truth: KEPT });
	expect(seen).toEqual(['PUT /api/me/nights/keep', 'GET /api/me/nights']);
	expect(nightsCountLabel(get(nightsCount), 'theo')).toBe('2');
});

test('#4037: Keep off sets G-29’s cached count to 0 for that singer', async () => {
	await loadNights('theo', fake({ 'GET /api/me/nights': { ok: true, data: KEPT } }));
	expect(nightsCountLabel(get(nightsCount), 'theo')).toBe('2');
	await saveKeep('theo', false, KEPT, fake({ 'PUT /api/me/nights/keep': { ok: true, data: { keep: false } } }));
	expect(nightsCountLabel(get(nightsCount), 'theo')).toBe('0');
});

test('#4037: a quick on-then-off drops the list read Keep on started; neither the page nor the count takes it', async () => {
	let land = (_: Response) => {};
	const on = (async (input: RequestInfo | URL, init?: RequestInit) =>
		init?.method === 'PUT'
			? new Response(JSON.stringify({ ok: true, data: { keep: true } }))
			: new Promise<Response>((r) => (land = r))) as unknown as typeof fetch;
	const first = saveKeep('theo', true, OFF, on);
	// Let Keep on's PUT land and its list read start.
	await new Promise((r) => setTimeout(r, 0));
	const off = fake({ 'PUT /api/me/nights/keep': { ok: true, data: { keep: false } } });
	expect(await saveKeep('theo', false, OFF, off)).toEqual(OFF);
	land(new Response(JSON.stringify({ ok: true, data: KEPT })));
	expect(await first).toBeNull();
	expect(nightsCountLabel(get(nightsCount), 'theo')).toBe('0');
});

test('Keep on landed but the list read failed: the switch shows on, with the list it had', async () => {
	const f = fake({
		'PUT /api/me/nights/keep': { ok: true, data: { keep: true } },
		'GET /api/me/nights': { ok: false, code: 'internal', retryable: true }
	});
	expect(await saveKeep('theo', true, OFF, f)).toEqual({ ...OFF, keep: true });
});
