import { expect, test } from 'bun:test';
import { LyricsSaves } from '$lib/admin/lyrics';

/*
 * A SAVE THAT WAS REFUSED MUST BE DISTINGUISHABLE FROM ONE THAT LANDED. A-12's song page re-reads itself after a
 * landed write and releases its own pending flag after anything else, so `LyricsSaves` resolves a boolean and sends
 * the refusal's sentence to `onRefusal`. D-46's `PUT /api/admin/library/{mediaId}/lyrics` refuses with a
 * `detail.reason`, which this turns into the song page's sentences. It touches only `fetch`, so these are the real
 * code paths.
 */

/** A zero-argument stub as a `fetch`. Through `unknown` deliberately: `typeof fetch` carries static members
 *  (`preconnect`) that a plain function does not, and `LyricsSaves` calls none of them. */
const asFetch = (impl: () => Promise<Response>): typeof fetch => impl as unknown as typeof fetch;

const jsonRes = (body: unknown, status: number) =>
	Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

/** Swap `fetch` for the run, collect whatever reached `onRefusal`, and always put the real one back. */
async function withFetch<T>(
	impl: () => Promise<Response>,
	run: (saves: LyricsSaves) => Promise<T>
): Promise<{ out: T; said: string[] }> {
	const real = globalThis.fetch;
	globalThis.fetch = asFetch(impl);
	const said: string[] = [];
	try {
		return { out: await run(new LyricsSaves((m) => said.push(m))), said };
	} finally {
		globalThis.fetch = real;
	}
}

const pick = (impl: () => Promise<Response>, choice: { source?: string; text?: string } = { source: 'lrclib' }) =>
	withFetch(impl, (s) => s.reselect('m1', choice)).then(({ out, said }) => ({ ok: out, said }));

test('a 200 resolves true, says nothing, and opens the undo window', async () => {
	// The body the endpoint really returns on success, so the shape this reads is the shape it gets.
	const { out, said } = await withFetch(
		() => jsonRes({ ok: true, data: { undo: 'u', lineCount: 3, rev: 1 } }, 200),
		async (s) => ({
			ok: await s.reselect('m1', { source: 'lrclib' }),
			undoable: s.canUndo('m1'),
			other: s.canUndo('m2')
		})
	);
	expect(out).toEqual({ ok: true, undoable: true, other: false });
	// A landed write is reported by the page re-reading itself, NOT by a refusal.
	expect(said).toEqual([]);
});

test("a 409 resolves false and says the reason's sentence", async () => {
	const message = 'that song is not processed yet — there is nothing to re-time';
	const { ok, said } = await pick(() =>
		jsonRes({ ok: false, code: 'stale', retryable: false, detail: { reason: 'not-processed', message } }, 409)
	);
	expect(ok).toBe(false);
	expect(said).toEqual([message]);
});

test('a refusal with no parseable body still resolves false, under the generic sentence', async () => {
	// An HTML error page or an empty body must not leave the caller reading `undefined` as acceptance.
	const { ok, said } = await pick(() => Promise.resolve(new Response('<html>nope</html>', { status: 502 })));
	expect(ok).toBe(false);
	expect(said).toEqual(['Could not re-time the lyrics']);
});

test('a dropped request resolves false, under the connection sentence', async () => {
	const { ok, said } = await pick(() => Promise.reject(new TypeError('Failed to fetch')), { text: 'some words' });
	expect(ok).toBe(false);
	expect(said).toEqual(['Could not re-time the lyrics — check your connection']);
});

test('with no listener a refusal is still FALSE — the boolean is not the message', async () => {
	const real = globalThis.fetch;
	globalThis.fetch = asFetch(() => jsonRes({ error: 'that lyrics option is no longer available' }, 409));
	try {
		expect(await new LyricsSaves().reselect('m1', { source: 'captions' })).toBe(false);
	} finally {
		globalThis.fetch = real;
	}
});

test('Undo with no save kept says the window has passed, and sends nothing', async () => {
	let calls = 0;
	const { out, said } = await withFetch(
		() => {
			calls += 1;
			return jsonRes({}, 200);
		},
		(s) => s.undo('m1')
	);
	expect(out).toBe(false);
	expect(calls).toBe(0);
	expect(said).toEqual(['The time to undo has passed']);
});

test('a nudge keeps no undo, and resolves the nudge as stored', async () => {
	const { out } = await withFetch(
		() => jsonRes({ ok: true, data: { undo: 'u' } }, 200),
		async (s) => ({ stored: await s.nudge('m1', 250), undoable: s.canUndo('m1') })
	);
	expect(out).toEqual({ stored: 250, undoable: false });
});
