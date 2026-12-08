// G-34 Your night: the page load's outcomes (#4006). It reads the recap through the typed client, so a 404 or 401 is
// S-03, a page that isn't an API answer or no network is the page's error line, and nothing it is answered throws.
import { expect, test } from 'bun:test';
import { isHttpError } from '@sveltejs/kit';
import { load } from '../../../src/routes/(client)/you/nights/[id]/+page';

type Answer = Response | 'network';
const recap = { roomId: 'r1', songs: [] };

async function run(id: string, answer: Answer, seen: Request[] = []): Promise<unknown> {
	const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		seen.push(new Request(new URL(String(input), 'http://box'), init));
		if (answer === 'network') throw new TypeError('Failed to fetch');
		return answer;
	}) as unknown as typeof globalThis.fetch;
	const parent = async () => ({ starting: false, held: false });
	return (load as unknown as (e: object) => Promise<unknown>)({ fetch, params: { id }, parent });
}

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

async function status(p: Promise<unknown>): Promise<number | null> {
	try {
		await p;
		return null;
	} catch (e) {
		if (isHttpError(e)) return e.status;
		throw e;
	}
}

test('a past night: the recap, read as JSON from its own path', async () => {
	const seen: Request[] = [];
	const data = await run('n 1', json({ ok: true, data: recap }), seen);
	expect(data).toEqual({ night: { kind: 'past', recap }, held: false });
	expect(new URL(seen[0]!.url).pathname).toBe('/api/me/nights/n%201');
	expect(seen[0]!.headers.get('accept')).toBe('application/json');
});

test('tonight: its own path and kind', async () => {
	const seen: Request[] = [];
	const data = await run('tonight', json({ ok: true, data: recap }), seen);
	expect(data).toEqual({ night: { kind: 'tonight', recap }, held: false });
	expect(new URL(seen[0]!.url).pathname).toBe('/api/me/nights/tonight');
});

test('a 404 or a 401, as an API answer or a bare page, is S-03', async () => {
	expect(await status(run('n1', json({ ok: false, code: 'not_found' }, 404)))).toBe(404);
	expect(await status(run('n1', json({ ok: false, code: 'not_joined' }, 401)))).toBe(404);
	expect(await status(run('n1', new Response('<html>', { status: 404 })))).toBe(404);
	expect(await status(run('n1', new Response('<html>', { status: 401 })))).toBe(404);
});

test("a page that isn't an API answer, a refusal or no network is the page's error line", async () => {
	const none = { night: null, held: false };
	expect(await run('n1', new Response('<html>', { status: 503 }))).toEqual(none);
	// A 2xx that isn't an API answer has no recap in it (#4009 review).
	expect(await run('n1', new Response('<html>', { status: 200 }))).toEqual(none);
	expect(await run('tonight', new Response('<html>', { status: 200 }))).toEqual(none);
	expect(await run('n1', json({ ok: false, code: 'internal' }, 500))).toEqual(none);
	expect(await run('n1', 'network')).toEqual(none);
});

test('held or starting: no read', async () => {
	let read = false;
	const fetch = (async () => {
		read = true;
		return json({ ok: true, data: recap });
	}) as unknown as typeof globalThis.fetch;
	const call = load as unknown as (e: object) => Promise<unknown>;
	const held = await call({ fetch, params: { id: 'n1' }, parent: async () => ({ starting: false, held: true }) });
	expect(held).toEqual({ night: null, held: true });
	await call({ fetch, params: { id: 'n1' }, parent: async () => ({ starting: true, held: false }) });
	expect(read).toBe(false);
});
