import '../party/svelte-module';
import { expect, test } from 'bun:test';
import type { ApiResult } from '$lib/party/api';
import type { Song } from '$lib/contract';

// ENC-DISC-106 (G-06 §7, D-36): the search runner's two parts, aborting older queries, and the offline cache.

const { SearchRun, cleanQ, groupsOf, holding, noMatch, topRow, Q_MAX } =
	await import('$lib/client/search/query.svelte');

const song = (id: string) => ({
	id,
	title: id,
	artist: 'A',
	durationSec: 200,
	state: 'ready',
	duet: false,
	hasGuide: true
});

/** Every answer already given has landed in the runner's state. */
const flush = () => new Promise((r) => setTimeout(r, 0));

/** A scripted `get`: each call waits until the test answers its path. */
function server() {
	const calls: { path: string; answer: (r: ApiResult<unknown>) => void; signal: AbortSignal }[] = [];
	const get = <T>(path: string, signal: AbortSignal) =>
		new Promise<ApiResult<T>>((resolve) => calls.push({ path, signal, answer: resolve as never }));
	const answer = (part: string, r: ApiResult<unknown>) => calls.find((c) => c.path.includes(part))!.answer(r);
	return { calls, get, answer };
}

test('G-06 §11: the query is trimmed and capped at 100 characters before it is matched or written', () => {
	expect(cleanQ('  valer  ')).toBe('valer');
	expect(cleanQ('x'.repeat(150))).toHaveLength(Q_MAX);
});

test('D-36: the library part never waits for the online one; online runs only from 3 characters', async () => {
	const s = server();
	let online = true;
	const run = new SearchRun({ get: s.get, isOnline: () => online });
	void run.set('va');
	expect(s.calls.map((c) => c.path)).toEqual(['/api/songs/search?q=va&part=library']);
	expect(run.online.status).toBe('idle');
	const done = run.set('valer');
	expect(s.calls.slice(1).map((c) => c.path)).toEqual([
		'/api/songs/search?q=valer&part=library',
		'/api/songs/search?q=valer&part=online'
	]);
	// The older query is aborted.
	expect(s.calls[0]!.signal.aborted).toBe(true);
	s.calls[1]!.answer({ ok: true, data: { part: 'library', q: 'valer', ready: [song('v1')], cant: [], total: 1 } });
	await flush();
	expect(run.library.status).toBe('ok');
	expect(run.online.status).toBe('loading');
	s.calls[2]!.answer({ ok: false, code: 'offline_worker', retryable: true });
	await done;
	expect(run.online).toEqual({ status: 'error', code: 'offline_worker' });
	// A late answer to the aborted query changes nothing.
	s.calls[0]!.answer({ ok: true, data: { part: 'library', q: 'va', ready: [], cant: [], total: 0 } });
	await flush();
	expect(run.library.status === 'ok' && run.library.data.q).toBe('valer');
	online = false;
});

test('G-06 §7 offline: the last answer for the same query, else the offline line; no online request', async () => {
	const s = server();
	let online = true;
	const run = new SearchRun({ get: s.get, isOnline: () => online });
	const first = run.set('valer');
	s.answer('part=library', {
		ok: true,
		data: { part: 'library', q: 'valer', ready: [song('v1')], cant: [], total: 1 }
	});
	s.answer('part=online', { ok: true, data: { part: 'online', q: 'valer', online: [], clipped: false } });
	await first;
	online = false;
	const n = s.calls.length;
	await run.set('valer');
	expect(run.library.status).toBe('ok');
	expect(run.online.status).toBe('offline');
	await run.set('queen');
	expect(run.library.status).toBe('offline');
	expect(s.calls).toHaveLength(n);
});

test('G-06-AT-10: the connection drops under a query: the online part waits, the library rows stay', async () => {
	const s = server();
	const run = new SearchRun({ get: s.get, isOnline: () => true });
	void run.set('valer');
	s.answer('part=library', {
		ok: true,
		data: { part: 'library', q: 'valer', ready: [song('v1')], cant: [], total: 1 }
	});
	await flush();
	run.wentOffline();
	expect(run.library.status === 'ok' && run.library.data.ready.map((x) => x.id)).toEqual(['v1']);
	expect(run.online.status).toBe('offline');
	// The online answer that was on its way is aborted and changes nothing.
	expect(s.calls.find((c) => c.path.includes('part=online'))!.signal.aborted).toBe(true);
	// A library part still loading gives way to the offline line, with nothing kept for it.
	void run.set('queen');
	run.wentOffline();
	expect(run.library.status).toBe('offline');
});

test('#4912 (G-06 §7): a part that never answers ends as an internal error after the timeout, not a skeleton for good', async () => {
	const s = server();
	const run = new SearchRun({ get: s.get, isOnline: () => true, timeoutMs: 20 });
	const done = run.set('valer');
	s.answer('part=library', {
		ok: true,
		data: { part: 'library', q: 'valer', ready: [song('v1')], cant: [], total: 1 }
	});
	// The online part hangs: it stays "Looking…" only until the timeout, then says it can't search online.
	await done;
	expect(run.library.status).toBe('ok');
	expect(run.online).toEqual({ status: 'error', code: 'internal' });
	// The #4948 review: the hung request is aborted too, so it gives its connection back; the answered one isn't.
	expect(s.calls.find((c) => c.path.includes('part=online'))!.signal.aborted).toBe(true);
	expect(s.calls.find((c) => c.path.includes('part=library'))!.signal.aborted).toBe(false);
	// A hung library part shows the error line (and its Try again) the same way.
	await run.set('queen');
	expect(run.library).toEqual({ status: 'error', code: 'internal' });
});

test('#4997 (G-06 §7): a rate-limited part keeps the last results it had; with none, it is the error', async () => {
	const s = server();
	const run = new SearchRun({ get: s.get, isOnline: () => true });
	const limited = { ok: false, code: 'rate_limited', retryable: true } as const;
	const first = run.set('dan');
	s.answer('q=dan&part=library', {
		ok: true,
		data: { part: 'library', q: 'dan', ready: [song('d1')], cant: [], total: 1 }
	});
	s.answer('q=dan&part=online', { ok: true, data: { part: 'online', q: 'dan', online: [], clipped: false } });
	await first;
	const next = run.set('danc');
	s.answer('q=danc&part=library', limited);
	s.answer('q=danc&part=online', limited);
	await next;
	expect(run.library.status === 'ok' && run.library.data.q).toBe('dan');
	expect(run.online.status).toBe('ok');
	// Nothing to keep: a fresh runner's first query says it.
	const fresh = new SearchRun({ get: s.get, isOnline: () => true });
	const lone = fresh.set('zz');
	s.calls.at(-1)!.answer(limited);
	await lone;
	expect(fresh.library).toEqual({ status: 'error', code: 'rate_limited' });
	run.stop();
	fresh.stop();
});

test('#5318: a part limited while typing keeps its last answer even when the key before went unanswered, and the query asks again', async () => {
	const s = server();
	const run = new SearchRun({ get: s.get, isOnline: () => true, rateRetryMs: 20 });
	const limited = { ok: false, code: 'rate_limited', retryable: true } as const;
	const lib = (q: string) =>
		({ ok: true, data: { part: 'library', q, ready: [song(q)], cant: [], total: 1 } }) as const;
	const onl = (q: string) =>
		({ ok: true, data: { part: 'online', q, online: [song(`o-${q}`)], clipped: false } }) as const;
	const at = (q: string, part: string) => s.calls.filter((c) => c.path.includes(`q=${q}&part=${part}`)).at(-1)!;
	const first = run.set('bohe');
	at('bohe', 'library').answer(lib('bohe'));
	at('bohe', 'online').answer(onl('bohe'));
	await first;
	// The next key's parts are aborted before they answer: both are still loading when "bohemi" is typed.
	void run.set('bohem');
	const last = run.set('bohemi');
	at('bohemi', 'library').answer(limited);
	at('bohemi', 'online').answer(limited);
	await last;
	expect(run.library.status === 'ok' && run.library.data.q).toBe('bohe');
	expect(run.online.status === 'ok' && run.online.data.q).toBe('bohe');
	// Nobody types again: once the limit allows, the same query asks again and its own answer shows.
	await Bun.sleep(40);
	at('bohemi', 'library').answer(lib('bohemi'));
	at('bohemi', 'online').answer(onl('bohemi'));
	await flush();
	expect(run.library.status === 'ok' && run.library.data.q).toBe('bohemi');
	expect(run.online.status === 'ok' && run.online.data.q).toBe('bohemi');
	// A newer key ends the wait: a limited query that was replaced never asks again.
	const asked = s.calls.length;
	const gone = run.set('queen');
	at('queen', 'library').answer(limited);
	at('queen', 'online').answer(limited);
	await gone;
	void run.set('');
	await Bun.sleep(40);
	expect(s.calls.slice(asked).filter((c) => c.path.includes('q=queen'))).toHaveLength(2);
	run.stop();
});

test('#5336 review: the retry asks again only the part that was limited; the other keeps its answer', async () => {
	const s = server();
	const run = new SearchRun({ get: s.get, isOnline: () => true, rateRetryMs: 20 });
	const limited = { ok: false, code: 'rate_limited', retryable: true } as const;
	const first = run.set('bohe');
	s.answer('q=bohe&part=library', limited);
	s.answer('q=bohe&part=online', { ok: true, data: { part: 'online', q: 'bohe', online: [], clipped: false } });
	await first;
	const asked = s.calls.length;
	await Bun.sleep(40);
	expect(s.calls.slice(asked).map((c) => c.path)).toEqual(['/api/songs/search?q=bohe&part=library']);
	expect(run.online.status === 'ok' && run.online.data.q).toBe('bohe');
	run.stop();
});

test('#5332: offline with fewer than 3 characters has no online group, as online', async () => {
	const s = server();
	let online = false;
	const run = new SearchRun({ get: s.get, isOnline: () => online });
	await run.set('va');
	expect(run.online.status).toBe('idle');
	await run.set('val');
	expect(run.online.status).toBe('offline');
	online = true;
	void run.set('va');
	run.wentOffline();
	expect(run.online.status).toBe('idle');
});

test('#2498: only a query that stayed, or one acted on, is sent with log=1, once; typing sends none', async () => {
	const s = server();
	const run = new SearchRun({ get: s.get, isOnline: () => true, logAfterMs: 20 });
	const logs = () => s.calls.filter((c) => c.path.endsWith('&log=1')).map((c) => c.path);
	const found = (q: string) => ({ ok: true, data: { part: 'library', q, ready: [song('v1')], cant: [], total: 1 } });
	void run.set('va');
	s.answer('q=va&part=library', found('va') as never);
	await flush();
	// The next key comes before the query stays: nothing is logged for "va".
	void run.set('valer');
	const libOf = (q: string) => s.calls.filter((c) => c.path.includes(`q=${q}&part=library`)).at(-1)!;
	libOf('valer').answer(found('valer') as never);
	await Bun.sleep(40);
	expect(logs()).toEqual(['/api/songs/search?q=valer&part=library&log=1']);
	// Acting on it again (Add) sends nothing more for the same query.
	run.keep();
	expect(logs()).toHaveLength(1);
	// A query that found nothing is never kept.
	void run.set('zzpop');
	libOf('zzpop').answer({ ok: true, data: { part: 'library', q: 'zzpop', ready: [], cant: [], total: 0 } });
	await flush();
	run.keep();
	await Bun.sleep(40);
	expect(logs()).toHaveLength(1);
});

test('G-06 §11: a newer query on its way keeps the last answered rows drawn; the first query and an error do not', () => {
	const ok = (q: string) =>
		({
			q,
			library: { status: 'ok', data: { part: 'library', q, ready: [song(q)], cant: [], total: 1 } },
			online: { status: 'idle' }
		}) as never;
	const loading = (q: string) => ({
		q,
		library: { status: 'loading' as const },
		online: { status: 'loading' as const }
	});
	const idle = { q: '', library: { status: 'idle' as const }, online: { status: 'idle' as const } };
	expect(holding(ok('da'), loading('dan'))).toEqual(ok('da'));
	expect(holding(idle, loading('d'))).toEqual(loading('d'));
	expect(holding(ok('da'), ok('dan'))).toEqual(ok('dan'));
	const failed = { q: 'dan', library: { status: 'error' as const, code: 'internal' as const }, online: idle.online };
	expect(holding(ok('da'), failed)).toEqual(failed);
});

test('G-06 §5: no match is every group empty with nothing still on its way; an empty query asks for the chips', async () => {
	const s = server();
	const run = new SearchRun({ get: s.get, isOnline: () => true });
	const p = run.set('zzpop');
	s.answer('part=library', { ok: true, data: { part: 'library', q: 'zzpop', ready: [], cant: [], total: 0 } });
	await flush();
	expect(noMatch(run)).toBe(false);
	s.answer('part=online', { ok: true, data: { part: 'online', q: 'zzpop', online: [], clipped: false } });
	await p;
	expect(noMatch(run)).toBe(true);
	void run.set('');
	expect(s.calls.at(-1)!.path).toBe('/api/songs/search?q=');
	expect(run.library.status).toBe('idle');
});

test('#5319, #5332: no match also when online search failed, and when the only row is the hidden banned one', () => {
	const lib = (ready: string[]) => ({ status: 'ok', data: { ready: ready.map(song), cant: [], total: ready.length } });
	const failed = { status: 'error', code: 'offline_worker' } as const;
	expect(noMatch({ library: lib([]), online: failed } as never)).toBe(true);
	expect(noMatch({ library: lib(['a']), online: failed } as never)).toBe(false);
	expect(noMatch({ library: lib([]), online: { status: 'offline' } } as never)).toBe(false);
	expect(noMatch({ library: lib(['b']), online: { status: 'idle' } } as never, undefined, (x) => x.id !== 'b')).toBe(
		true
	);
});

test("G-06 §12: the top row is the first drawn, ready then online then can't, and unknown while it may still change", () => {
	const lib = (ready: string[], cant: string[]) =>
		({ status: 'ok', data: { ready: ready.map(song), cant: cant.map(song), total: 0 } }) as never;
	const onl = (ids: string[]) => ({ status: 'ok', data: { online: ids.map(song) } }) as never;
	const loading = { status: 'loading' } as never;
	expect(topRow({ library: loading, online: loading })).toBeUndefined();
	expect(topRow({ library: lib(['a'], ['c']), online: loading })?.id).toBe('a');
	expect(topRow({ library: lib([], ['c']), online: loading })).toBeUndefined();
	expect(topRow({ library: lib([], ['c']), online: onl(['o']) })?.id).toBe('o');
	expect(topRow({ library: lib([], ['c']), online: { status: 'idle' } })?.id).toBe('c');
	expect(topRow({ library: lib([], []), online: onl([]) })).toBeNull();
	// A library song still being made is drawn under Not ready yet, after the ready ones.
	const prepFirst = { status: 'ok', data: { ready: [{ ...song('p'), state: 'prep' }, song('a')], cant: [], total: 2 } };
	expect(topRow({ library: prepFirst as never, online: loading })?.id).toBe('a');
	// By the states Search draws by: "p" has finished making and "a" is being made again, so "p" is on top.
	const now = (s: { id: string; state: Song['state'] }) => (s.id === 'p' ? 'ready' : s.id === 'a' ? 'prep' : s.state);
	expect(topRow({ library: prepFirst as never, online: loading }, now)?.id).toBe('p');
});

test('G-06: a library song still being made leaves Ready tonight for Not ready yet, by its state now', () => {
	const parts = (online: Song[]) =>
		({
			library: {
				status: 'ok',
				data: { ready: [song('a'), { ...song('p'), state: 'prep' }, song('b')], cant: [], total: 3 }
			},
			online: { status: 'ok', data: { online } }
		}) as never;
	const by = groupsOf(parts([]));
	expect(by.ready.map((s) => s.id)).toEqual(['a', 'b']);
	expect(by.prep.map((s) => s.id)).toEqual(['p']);
	expect(by.found).toBe(2);
	// The store's live state wins: "p" finished making, "b" is being made again.
	const now = groupsOf(parts([]), (s) => (s.id === 'p' ? 'ready' : s.id === 'b' ? 'prep' : s.state));
	expect(now.ready.map((s) => s.id)).toEqual(['a', 'p']);
	expect(now.prep.map((s) => s.id)).toEqual(['b']);
	// The hidden banned row leaves its group and the count.
	expect(groupsOf(parts([]), undefined, (x) => x.id !== 'a')).toMatchObject({ found: 1 });
});

test("#5321: an online hit that is already a ready or failed library song goes in Ready tonight or Can't make", () => {
	const g = groupsOf({
		library: { status: 'ok', data: { ready: [song('a')], cant: [], total: 1 } },
		online: {
			status: 'ok',
			data: { online: [song('r'), { ...song('x'), state: 'cant' }, { ...song('o'), state: 'prep' }] }
		}
	} as never);
	expect(g.ready.map((s) => s.id)).toEqual(['a', 'r']);
	expect(g.cant.map((s) => s.id)).toEqual(['x']);
	expect(g.online.map((s) => s.id)).toEqual(['o']);
	expect(g.found).toBe(2);
});

test('#5336 review: an online hit already in the library rows shown (a limited part kept from an earlier query) draws once', () => {
	const g = groupsOf({
		library: { status: 'ok', data: { ready: [song('a')], cant: [{ ...song('x'), state: 'cant' }], total: 2 } },
		online: { status: 'ok', data: { online: [song('a'), { ...song('x'), state: 'cant' }, song('r')] } }
	} as never);
	expect(g.ready.map((s) => s.id)).toEqual(['a', 'r']);
	expect(g.cant.map((s) => s.id)).toEqual(['x']);
	expect(g.found).toBe(2);
});

/** `valer` answered: no library rows, and online `ids` with `next`. */
async function paged(ids: string[], next?: string) {
	const s = server();
	const run = new SearchRun({ get: s.get, isOnline: () => true });
	const first = run.set('valer');
	s.answer('part=library', { ok: true, data: { part: 'library', q: 'valer', ready: [], cant: [], total: 0 } });
	s.answer('part=online', {
		ok: true,
		data: { part: 'online', q: 'valer', online: ids.map(song), clipped: true, ...(next ? { next } : {}) }
	});
	await first;
	return { s, run };
}
const onlineIds = (run: InstanceType<typeof SearchRun>) =>
	run.online.status === 'ok' ? run.online.data.online.map((x) => x.id) : [];

test('AT-BE-02 (ENC-NGBE-002): Load more asks for the next page, shows it loading, and adds its rows without repeats', async () => {
	const { s, run } = await paged(['o1', 'o2'], 'c1');
	expect(run.more).toEqual({ status: 'idle', paged: false });
	const more = run.loadMore();
	expect(s.calls.at(-1)!.path).toBe('/api/songs/search?q=valer&part=online&cursor=c1');
	expect(run.more.status).toBe('loading');
	// A second tap while it loads asks nothing more.
	void run.loadMore();
	expect(s.calls).toHaveLength(3);
	s.calls.at(-1)!.answer({
		ok: true,
		data: { part: 'online', q: 'valer', online: [song('o2'), song('o3')], clipped: true, next: 'c2' }
	});
	await more;
	expect(onlineIds(run)).toEqual(['o1', 'o2', 'o3']);
	expect(run.more).toEqual({ status: 'idle', paged: true });
	// The last page has no `next`: Load more goes, and "That's all" takes its place.
	const last = run.loadMore();
	s.calls.at(-1)!.answer({ ok: true, data: { part: 'online', q: 'valer', online: [song('o4')], clipped: false } });
	await last;
	expect(onlineIds(run)).toEqual(['o1', 'o2', 'o3', 'o4']);
	expect(run.online.status === 'ok' && run.online.data.next).toBeUndefined();
	expect(run.more.paged).toBe(true);
	// With no next page, Load more asks nothing.
	await run.loadMore();
	expect(s.calls).toHaveLength(4);
});

test('ENC-NGBE-002: a failed page keeps the rows and puts Load more back; a newer query drops a page on its way', async () => {
	const { s, run } = await paged(['o1'], 'c1');
	const failed = run.loadMore();
	s.calls.at(-1)!.answer({ ok: false, code: 'internal', retryable: true });
	await failed;
	expect(onlineIds(run)).toEqual(['o1']);
	expect(run.more).toEqual({ status: 'idle', paged: false });
	expect(run.online.status === 'ok' && run.online.data.next).toBe('c1');
	// Asked again, then a newer query: the page is aborted, and its late answer adds nothing.
	void run.loadMore();
	const page = s.calls.at(-1)!;
	void run.set('waterloo');
	expect(page.signal.aborted).toBe(true);
	expect(run.more).toEqual({ status: 'idle', paged: false });
	page.answer({ ok: true, data: { part: 'online', q: 'valer', online: [song('o2')], clipped: false } });
	await flush();
	expect(onlineIds(run)).toEqual([]);
});

test('ENC-NGBE-002 review: a library-only rate-limit retry drops a page on its way and puts Load more back', async () => {
	const s = server();
	const run = new SearchRun({ get: s.get, isOnline: () => true, rateRetryMs: 20 });
	const first = run.set('valer');
	s.answer('part=library', { ok: false, code: 'rate_limited', retryable: true });
	s.answer('part=online', {
		ok: true,
		data: { part: 'online', q: 'valer', online: [song('o1')], clipped: true, next: 'c1' }
	});
	await first;
	void run.loadMore();
	const page = s.calls.at(-1)!;
	expect(run.more.status).toBe('loading');
	await Bun.sleep(40);
	expect(s.calls.at(-1)!.path).toBe('/api/songs/search?q=valer&part=library');
	expect(page.signal.aborted).toBe(true);
	expect(run.more).toEqual({ status: 'idle', paged: false });
	expect(onlineIds(run)).toEqual(['o1']);
	run.stop();
});
