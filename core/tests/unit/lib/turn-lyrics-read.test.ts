// G-24 §3.3: reading the turn's lyrics through the typed client (#4006). Any failure is "No lyrics" (no lines), and
// the read never throws.
import { expect, test } from 'bun:test';
import { turnLyrics } from '$lib/client/turn/singing';
import type { LyricDoc } from '$lib/contract/state';

const doc = {
	lines: [{ text: 'one', startMs: 0, endMs: 1_000, words: [], part: null }]
} as unknown as LyricDoc;

function fake(answer: Response | 'network', seen: Request[] = []): typeof fetch {
	return (async (input: RequestInfo | URL, init?: RequestInit) => {
		seen.push(new Request(new URL(String(input), 'http://box'), init));
		if (answer === 'network') throw new TypeError('Failed to fetch');
		return answer;
	}) as unknown as typeof fetch;
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

test("the turn's lines, read as JSON with the effect's signal", async () => {
	const seen: Request[] = [];
	const ctl = new AbortController();
	expect(await turnLyrics('/api/tv/turns/t%201/lyrics?v=7', ctl.signal, fake(json(doc), seen))).toEqual(doc.lines);
	// `now.lyricsUrl` as sent, its version kept (#6258).
	const at = new URL(seen[0]!.url);
	expect(at.pathname + at.search).toBe('/api/tv/turns/t%201/lyrics?v=7');
	expect(seen[0]!.headers.get('accept')).toBe('application/json');
	ctl.abort();
	expect(seen[0]!.signal.aborted).toBe(true);
});

test('a refusal, a page that is not an API answer, a doc with no lines or no network: no lines', async () => {
	const signal = new AbortController().signal;
	expect(await turnLyrics('t1', signal, fake(json({ ok: false, code: 'not_found' }, 404)))).toEqual([]);
	expect(await turnLyrics('t1', signal, fake(json({ ok: false, code: 'forbidden' }, 403)))).toEqual([]);
	expect(await turnLyrics('t1', signal, fake(new Response('<html>', { status: 502 })))).toEqual([]);
	expect(await turnLyrics('t1', signal, fake(json({})))).toEqual([]);
	expect(await turnLyrics('t1', signal, fake('network'))).toEqual([]);
});
