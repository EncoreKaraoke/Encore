// G-33's Keep my nights switch (#4018). Keep off answers the list empty while the kept nights stay, so turning it back
// on reads the list again; turning it off reads nothing; a refusal throws for C13's optimistic toggle to undo.
import { afterEach, expect, test } from 'bun:test';
import { forgetNights, saveKeep } from '$lib/client/you/nights';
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

test('Keep on landed but the list read failed: the switch shows on, with the list it had', async () => {
	const f = fake({
		'PUT /api/me/nights/keep': { ok: true, data: { keep: true } },
		'GET /api/me/nights': { ok: false, code: 'internal', retryable: true }
	});
	expect(await saveKeep('theo', true, OFF, f)).toEqual({ ...OFF, keep: true });
});
