import { expect, test } from 'bun:test';
import { LyricsSaves, lyricsEdit, type LyricsEdit } from '$lib/admin/lyrics';
import { MAX_LYRICS_OFFSET_MS } from '$lib/contract';
import { t } from '$lib/copy/en-admin';
import { SEP } from '$lib/copy/sep';

/*
 * A SAVE THAT WAS REFUSED MUST BE DISTINGUISHABLE FROM ONE THAT LANDED. A-12's song page re-reads itself after a
 * landed write and releases its own pending flag after anything else, so `LyricsSaves` resolves a boolean and sends
 * the refusal's sentence to `onRefusal`. D-46's `PUT /api/admin/library/{mediaId}/lyrics` refuses with a
 * `detail.reason`, which this turns into the song page's sentences. It touches only `fetch`, so these are the real
 * code paths.
 */

/** A stub as a `fetch`. Through `unknown` deliberately: `typeof fetch` carries static members (`preconnect`) that a
 *  plain function does not, and `LyricsSaves` calls none of them. */
const asFetch = (impl: (url: string, init?: RequestInit) => Promise<Response>): typeof fetch =>
	impl as unknown as typeof fetch;

const jsonRes = (body: unknown, status: number) =>
	Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

/** Swap `fetch` for the run, collect whatever reached `onRefusal`, and always put the real one back. */
async function withFetch<T>(
	impl: (url: string, init?: RequestInit) => Promise<Response>,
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

const EDIT: LyricsEdit = { rev: 0, source: 'lrclib' };
const save = (impl: () => Promise<Response>, edit: LyricsEdit = EDIT) =>
	withFetch(impl, (s) => s.save('m1', edit)).then(({ out, said }) => ({ ok: out, said }));

test('a 200 resolves true, says nothing, and opens the undo window', async () => {
	// The body the endpoint really returns on success, so the shape this reads is the shape it gets.
	const { out, said } = await withFetch(
		() => jsonRes({ ok: true, data: { undo: 'u', lineCount: 3, rev: 1 } }, 200),
		async (s) => ({ ok: await s.save('m1', EDIT), undoable: s.canUndo('m1'), other: s.canUndo('m2') })
	);
	expect(out).toEqual({ ok: true, undoable: true, other: false });
	// A landed write is reported by the page re-reading itself, NOT by a refusal.
	expect(said).toEqual([]);
});

test('Save sends the edit in one PUT, its offset clamped to what the server keeps', async () => {
	const sent: { url: string; method?: string; body: unknown }[] = [];
	const lines = [{ index: 2, text: 'fixed' }];
	await withFetch(
		(url, init) => {
			sent.push({ url, method: init?.method, body: JSON.parse(String(init?.body)) });
			return jsonRes({ ok: true, data: { undo: 'u' } }, 200);
		},
		(s) => s.save('a b', { rev: 4, offsetMs: 99_999, lines })
	);
	expect(sent).toEqual([
		{
			url: '/api/admin/library/a%20b/lyrics',
			method: 'PUT',
			body: { rev: 4, offsetMs: MAX_LYRICS_OFFSET_MS, lines }
		}
	]);
});

test("a 409 resolves false and says the reason's sentence", async () => {
	const message = t.admin.songFix.stale;
	const { ok, said } = await save(() =>
		jsonRes({ ok: false, code: 'stale', retryable: false, detail: { reason: 'stale', message: 'x' } }, 409)
	);
	expect(ok).toBe(false);
	expect(said).toEqual([message]);
});

test('#4864: a refusal hands on its D-46 reason, so a stale save can offer Reload; a dropped one has none', async () => {
	const real = globalThis.fetch;
	const heard: [string, string | undefined][] = [];
	const saves = new LyricsSaves((m, reason) => heard.push([m, reason]));
	try {
		globalThis.fetch = asFetch(() =>
			jsonRes({ ok: false, code: 'stale', retryable: false, detail: { reason: 'stale' } }, 409)
		);
		expect(await saves.save('m1', EDIT)).toBe(false);
		globalThis.fetch = asFetch(() => Promise.reject(new TypeError('Failed to fetch')));
		expect(await saves.save('m1', EDIT)).toBe(false);
	} finally {
		globalThis.fetch = real;
	}
	expect(heard).toEqual([
		[t.admin.songFix.stale, 'stale'],
		[`Couldn't save${SEP}Try again — check your connection`, undefined]
	]);
});

test('a refusal with no parseable body still resolves false, under the generic sentence', async () => {
	// An HTML error page or an empty body must not leave the caller reading `undefined` as acceptance.
	const { ok, said } = await save(() => Promise.resolve(new Response('<html>nope</html>', { status: 502 })));
	expect(ok).toBe(false);
	expect(said).toEqual([`Couldn't save${SEP}Try again`]);
});

test('a dropped request resolves false, under the connection sentence', async () => {
	const { ok, said } = await save(() => Promise.reject(new TypeError('Failed to fetch')));
	expect(ok).toBe(false);
	expect(said).toEqual([`Couldn't save${SEP}Try again — check your connection`]);
});

test('with no listener a refusal is still FALSE — the boolean is not the message', async () => {
	const real = globalThis.fetch;
	globalThis.fetch = asFetch(() => jsonRes({ error: 'that lyrics option is no longer available' }, 409));
	try {
		expect(await new LyricsSaves().save('m1', { rev: 0, source: 'captions' })).toBe(false);
	} finally {
		globalThis.fetch = real;
	}
});

test('a save that finds the admin session gone (ADM-SH-13) resolves false and calls onExpired, not onRefusal', async () => {
	const real = globalThis.fetch;
	try {
		// A bare 401 page (no API answer) is decided by its status, as `request` decides it (#4011 review).
		const bare401 = () => Promise.resolve(new Response('<html>', { status: 401 }));
		for (const impl of [
			() => jsonRes({ ok: false, code: 'not_joined', retryable: false }, 401),
			() => jsonRes({ ok: false, code: 'admin_only', retryable: false }, 403),
			bare401
		]) {
			globalThis.fetch = asFetch(impl);
			const said: string[] = [];
			let expired = 0;
			const saves = new LyricsSaves(
				(m) => said.push(m),
				() => (expired += 1)
			);
			expect(await saves.save('m1', EDIT)).toBe(false);
			expect({ said, expired }).toEqual({ said: [], expired: 1 });
		}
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

/** A landed save, then Undo answered `undo`; what Undo sent and resolved, and what reached `onRefusal`. */
async function undoAfterSave(undo: () => Promise<Response>) {
	const sent: { url: string; method?: string; accept: string | null; body: unknown }[] = [];
	const { out, said } = await withFetch(
		(url, init) => {
			const accept = new Headers(init?.headers).get('accept');
			sent.push({ url, method: init?.method, accept, body: JSON.parse(String(init?.body)) });
			return sent.length === 1 ? jsonRes({ ok: true, data: { undo: 'tok' } }, 200) : undo();
		},
		async (s) => (await s.save('m 1', EDIT)) && s.undo('m 1')
	);
	return { ok: out, said, sent };
}

test('#4011: Save and Undo read through the typed client: JSON asked for, the token sent back', async () => {
	const { ok, said, sent } = await undoAfterSave(() => jsonRes({ ok: true, data: {} }, 200));
	expect({ ok, said }).toEqual({ ok: true, said: [] });
	expect(sent).toEqual([
		{ url: '/api/admin/library/m%201/lyrics', method: 'PUT', accept: 'application/json', body: EDIT },
		{ url: '/api/admin/library/m%201/lyrics/undo', method: 'POST', accept: 'application/json', body: { undo: 'tok' } }
	]);
});

test("#4011: Undo's refusals keep their sentences", async () => {
	const fail = (code: string, status: number, detail?: object) => () =>
		jsonRes({ ok: false, code, retryable: false, ...(detail ? { detail } : {}) }, status);
	expect((await undoAfterSave(fail('undo_expired', 410))).said).toEqual(['The time to undo has passed']);
	expect((await undoAfterSave(fail('stale', 409, { reason: 'stale' }))).said).toEqual([t.admin.songFix.stale]);
	expect((await undoAfterSave(fail('internal', 500))).said).toEqual(['Could not change the lyrics']);
	const html = await undoAfterSave(() => Promise.resolve(new Response('<html>', { status: 502 })));
	expect({ ok: html.ok, said: html.said }).toEqual({ ok: false, said: ['Could not change the lyrics'] });
	const dropped = await undoAfterSave(() => Promise.reject(new TypeError('Failed to fetch')));
	expect({ ok: dropped.ok, said: dropped.said }).toEqual({
		ok: false,
		said: ['Could not change the lyrics — check your connection']
	});
});

// lyricsEdit: what Save sends is only what the draft changed.
const SAVED = {
	source: 'lrclib' as const,
	offsetMs: 0,
	rev: 3,
	lines: [
		{ index: 0, text: 'one', startMs: 0, endMs: 1 },
		{ index: 1, text: 'two', startMs: 1, endMs: 2 }
	]
};
const draft = (d: Partial<{ source: 'lrclib' | 'captions' | 'asr' | null; offsetMs: number; lines: string[] }>) => ({
	source: SAVED.source,
	offsetMs: 0,
	lines: ['one', 'two'],
	...d
});

test('#3544: a song with no lines sends a paste as lines added in order; an empty paste is no edit', () => {
	const none = { ...SAVED, source: null, lines: [] };
	expect(lyricsEdit(none, draft({ source: null, lines: ['a', 'b'] }))).toEqual({
		rev: 3,
		lines: [
			{ index: 0, text: 'a' },
			{ index: 1, text: 'b' }
		]
	});
	expect(lyricsEdit(none, draft({ source: null, lines: [] }))).toBeNull();
	// Lines past the saved ones are still never sent for a song that has lyrics.
	expect(lyricsEdit(SAVED, draft({ lines: ['one', 'two', 'three'] }))).toBeNull();
});

test('an untouched draft is no edit: Save stays off', () => {
	expect(lyricsEdit(SAVED, draft({}))).toBeNull();
	// No source on a song with no lyrics is not a pick.
	expect(lyricsEdit({ ...SAVED, source: null }, draft({ source: null }))).toBeNull();
});

test('each change goes alone, at the saved rev', () => {
	expect(lyricsEdit(SAVED, draft({ source: 'asr' }))).toEqual({ rev: 3, source: 'asr' });
	expect(lyricsEdit(SAVED, draft({ offsetMs: -300 }))).toEqual({ rev: 3, offsetMs: -300 });
	expect(lyricsEdit(SAVED, draft({ lines: ['one', 'deux'] }))).toEqual({
		rev: 3,
		lines: [{ index: 1, text: 'deux' }]
	});
});

test("a line edit names the saved line's own index, and typing it back undoes the change", () => {
	const gappy = { ...SAVED, lines: [{ index: 5, text: 'five', startMs: 0, endMs: 1 }] };
	expect(lyricsEdit(gappy, draft({ lines: ['FIVE'] }))?.lines).toEqual([{ index: 5, text: 'FIVE' }]);
	expect(lyricsEdit(gappy, draft({ lines: ['five'] }))).toBeNull();
});

test('a new source goes with the nudge but never with lines: the server refuses the two together', () => {
	expect(lyricsEdit(SAVED, draft({ source: 'captions', offsetMs: 100, lines: ['uno', 'two'] }))).toEqual({
		rev: 3,
		source: 'captions',
		offsetMs: 100
	});
});

test('lines and the nudge go in one edit', () => {
	expect(lyricsEdit(SAVED, draft({ offsetMs: 100, lines: ['uno', 'two'] }))).toEqual({
		rev: 3,
		offsetMs: 100,
		lines: [{ index: 0, text: 'uno' }]
	});
});
