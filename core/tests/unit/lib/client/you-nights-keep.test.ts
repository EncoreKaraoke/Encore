// G-33's Keep my nights switch (#4018). Keep off answers the list empty while the kept nights stay, so turning it back
// on reads the list again; turning it off reads nothing; a refusal throws for C13's optimistic toggle to undo.
import { afterEach, expect, test } from 'bun:test';
import { get } from 'svelte/store';
import { forgetNights, keepIntent, loadNights, nightsCount, nightsCountLabel, saveKeep } from '$lib/client/you/nights';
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

/** A server that holds every request until the test answers it, in the order sent. */
function held() {
	const sent: { key: string; body: unknown; answer: (body: unknown, status?: number) => void }[] = [];
	const f = ((input: RequestInfo | URL, init?: RequestInit) =>
		new Promise<Response>((resolve) =>
			sent.push({
				key: `${init?.method ?? 'GET'} ${new URL(String(input), 'http://box').pathname}`,
				body: init?.body ? JSON.parse(String(init.body)) : undefined,
				answer: (body, status = 200) => resolve(new Response(JSON.stringify(body), { status }))
			})
		)) as unknown as typeof fetch;
	return { sent, f };
}
const settle = () => new Promise((r) => setTimeout(r, 0));
const keepOk = (keep: boolean) => ({ ok: true, data: { keep } });
const REFUSED = { ok: false, code: 'internal', retryable: true };

test("the #4038 review: a tap's PUT waits for the one before it, so a refusal can't come first", async () => {
	const s = held();
	const on = saveKeep('theo', true, OFF, s.f);
	const off = saveKeep('theo', false, OFF, s.f);
	await settle();
	expect(s.sent.map((r) => r.key)).toEqual(['PUT /api/me/nights/keep']);
	// Keep on lands ok; only then does Keep off send, and it is refused.
	s.sent[0]!.answer(keepOk(true));
	expect(await on).toBeNull();
	await settle();
	expect(s.sent.map((r) => [r.key, r.body])).toEqual([
		['PUT /api/me/nights/keep', { keep: true }],
		['PUT /api/me/nights/keep', { keep: false }]
	]);
	s.sent[1]!.answer(REFUSED, 500);
	await settle();
	// The burst had a refusal: one read of what the server holds, which the refusal carries for the rollback.
	expect(s.sent[2]!.key).toBe('GET /api/me/nights');
	s.sent[2]!.answer({ ok: true, data: KEPT });
	await expect(off).rejects.toMatchObject({ ok: false, code: 'internal', truth: KEPT });
	expect(s.sent).toHaveLength(3);
	expect(nightsCountLabel(get(nightsCount), 'theo')).toBe('2');
});

test('an earlier tap refused and the last one ok: the page takes the read after the burst', async () => {
	const s = held();
	const on = saveKeep('theo', true, OFF, s.f);
	const off = saveKeep('theo', false, OFF, s.f);
	await settle();
	s.sent[0]!.answer(REFUSED, 500);
	expect(await on).toBeNull();
	await settle();
	s.sent[1]!.answer(keepOk(false));
	await settle();
	expect(s.sent[2]!.key).toBe('GET /api/me/nights');
	s.sent[2]!.answer({ ok: true, data: OFF });
	expect(await off).toEqual(OFF);
});

test('a burst with no refusal reads nothing extra', async () => {
	const s = held();
	const on = saveKeep('theo', true, OFF, s.f);
	const off = saveKeep('theo', false, OFF, s.f);
	await settle();
	s.sent[0]!.answer(keepOk(true));
	expect(await on).toBeNull();
	await settle();
	s.sent[1]!.answer(keepOk(false));
	expect(await off).toEqual(OFF);
	expect(s.sent).toHaveLength(2);
});

test('#4037: Keep off sets G-29’s cached count to 0 for that singer', async () => {
	await loadNights('theo', fake({ 'GET /api/me/nights': { ok: true, data: KEPT } }));
	expect(nightsCountLabel(get(nightsCount), 'theo')).toBe('2');
	await saveKeep('theo', false, KEPT, fake({ 'PUT /api/me/nights/keep': { ok: true, data: { keep: false } } }));
	expect(nightsCountLabel(get(nightsCount), 'theo')).toBe('0');
});

test('#4037: a quick on-then-off drops the list Keep on read; neither the page nor the count keeps it', async () => {
	const s = held();
	const on = saveKeep('theo', true, OFF, s.f);
	await settle();
	s.sent[0]!.answer(keepOk(true));
	await settle();
	// Keep on's list read is out when Keep off is tapped: Keep off waits for it.
	const off = saveKeep('theo', false, OFF, s.f);
	await settle();
	expect(s.sent.map((r) => r.key)).toEqual(['PUT /api/me/nights/keep', 'GET /api/me/nights']);
	s.sent[1]!.answer({ ok: true, data: KEPT });
	expect(await on).toBeNull();
	await settle();
	s.sent[2]!.answer(keepOk(false));
	expect(await off).toEqual(OFF);
	expect(nightsCountLabel(get(nightsCount), 'theo')).toBe('0');
});

test('Keep on landed but the list read failed: the switch shows on, with the list it had', async () => {
	const f = fake({
		'PUT /api/me/nights/keep': { ok: true, data: { keep: true } },
		'GET /api/me/nights': { ok: false, code: 'internal', retryable: true }
	});
	expect(await saveKeep('theo', true, OFF, f)).toEqual({ ...OFF, keep: true });
});

test('#4054: a Keep PUT that never answers gives up, so the next tap sends and the burst re-reads', async () => {
	const sent: string[] = [];
	const f = ((input: RequestInfo | URL, init?: RequestInit) => {
		const key = `${init?.method ?? 'GET'} ${new URL(String(input), 'http://box').pathname}`;
		sent.push(key);
		// The first PUT hangs until its signal gives up; everything after answers at once.
		if (sent.length === 1)
			return new Promise<Response>((_, reject) =>
				init?.signal?.addEventListener('abort', () => reject(new DOMException('timed out', 'TimeoutError')))
			);
		const body = key.startsWith('PUT') ? { ok: true, data: { keep: false } } : { ok: true, data: OFF };
		return Promise.resolve(new Response(JSON.stringify(body)));
	}) as unknown as typeof fetch;
	const on = saveKeep('theo', true, OFF, f, 20);
	const off = saveKeep('theo', false, OFF, f, 20);
	expect(await on).toBeNull();
	expect(await off).toEqual(OFF);
	expect(sent).toEqual(['PUT /api/me/nights/keep', 'PUT /api/me/nights/keep', 'GET /api/me/nights']);
});

test('#4095: a list re-read that never answers gives up too, so the next tap sends', async () => {
	const sent: string[] = [];
	const f = ((input: RequestInfo | URL, init?: RequestInit) => {
		const key = `${init?.method ?? 'GET'} ${new URL(String(input), 'http://box').pathname}`;
		sent.push(key);
		// Keep on's list read hangs until its signal gives up; every PUT answers at once with what it sent.
		if (key.startsWith('GET'))
			return new Promise<Response>((_, reject) =>
				init?.signal?.addEventListener('abort', () => reject(new DOMException('timed out', 'TimeoutError')))
			);
		return Promise.resolve(new Response(JSON.stringify(keepOk(JSON.parse(String(init?.body)).keep))));
	}) as unknown as typeof fetch;
	const on = saveKeep('theo', true, OFF, f, 20);
	await settle();
	// Keep on's read is out when Keep off is tapped; Keep off waits for it.
	expect(sent).toEqual(['PUT /api/me/nights/keep', 'GET /api/me/nights']);
	const off = saveKeep('theo', false, OFF, f, 20);
	expect(await on).toBeNull();
	expect(await off).toEqual(OFF);
	expect(sent).toEqual(['PUT /api/me/nights/keep', 'GET /api/me/nights', 'PUT /api/me/nights/keep']);
});

test('#4095: a 200 whose keep is not a boolean is a refusal: the list is read for the rollback', async () => {
	const f = fake({
		'PUT /api/me/nights/keep': { ok: true, data: { keep: 'yes' } },
		'GET /api/me/nights': { ok: true, data: KEPT }
	});
	await expect(saveKeep('theo', false, KEPT, f)).rejects.toMatchObject({ ok: false, code: 'internal', truth: KEPT });
});

test('#4054: Keep off stops an unrelated list read on its way from storing its count', async () => {
	const s = held();
	const page = loadNights('theo', s.f);
	await settle();
	const off = saveKeep('theo', false, KEPT, fake({ 'PUT /api/me/nights/keep': keepOk(false) }));
	expect(await off).toEqual({ ...KEPT, keep: false });
	s.sent[0]!.answer({ ok: true, data: KEPT });
	await page;
	expect(nightsCountLabel(get(nightsCount), 'theo')).toBe('0');
});

test('#4054: Leave forgets a refusal, so the next singer’s first tap reads nothing extra', async () => {
	const s = held();
	const theo = saveKeep('theo', true, OFF, s.f);
	const maya = saveKeep('maya', false, OFF, s.f);
	await settle();
	s.sent[0]!.answer(REFUSED, 500);
	expect(await theo).toBeNull();
	forgetNights();
	await settle();
	s.sent[1]!.answer(keepOk(false));
	await settle();
	expect(s.sent.map((r) => r.key)).toEqual(['PUT /api/me/nights/keep', 'PUT /api/me/nights/keep']);
	expect(await maya).toEqual(OFF);
});

// #4399: G-33's list follows the switch while a save is on the way, then the server's answer.
test('keepIntent: with nothing in flight the list shows the answer', () => {
	const intent = keepIntent();
	expect(intent.shown(true)).toBe(true);
	expect(intent.shown(false)).toBe(false);
});

test('keepIntent: off, on, off ending out of order shows the last tap until it ends, then the answer', () => {
	const intent = keepIntent();
	const a = intent.start(false);
	const b = intent.start(true);
	const c = intent.start(false);
	intent.end(b);
	expect(intent.shown(true)).toBe(false);
	intent.end(a);
	expect(intent.shown(true)).toBe(false);
	intent.end(c);
	expect(intent.shown(true)).toBe(true);
});

test("keepIntent: an earlier tap's early end leaves the newest tap shown", () => {
	const intent = keepIntent();
	const a = intent.start(true);
	intent.start(false);
	intent.end(a);
	expect(intent.shown(true)).toBe(false);
});

test('keepIntent: a refused last tap shows the answered value', () => {
	const intent = keepIntent();
	const mine = intent.start(true);
	expect(intent.shown(false)).toBe(true);
	// The save throws; the page keeps the server's `keep` and ends the tap in its `finally`.
	intent.end(mine);
	expect(intent.shown(false)).toBe(false);
});
