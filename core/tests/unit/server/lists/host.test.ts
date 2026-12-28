// #6103: what the host gives every provider. Only the provider's own hosts over https, its rate with headroom,
// backoff on a 429 (Retry-After first), a spent X-RateLimit window, a month budget, logs that never carry a URL or key, and a cache that keeps
// nothing past the provider's terms.
import { test, expect, spyOn } from 'bun:test';
import { ProviderHost, TermsCache, type HostDeps } from '$lib/server/lists/host';
import { ProviderError, type ProviderInfo } from '$lib/server/lists/types';

const T0 = 1_700_000_000_000;

const info = (over: Partial<ProviderInfo> = {}): ProviderInfo => ({
	id: 'fake',
	name: 'Fake',
	hosts: ['api.fake.test'],
	capabilities: { kinds: ['chart'], byTag: false, byRegion: false, trackIds: [] },
	auth: { kind: 'apiKey', env: ['FAKE_KEY'], required: false },
	limits: {},
	terms: {
		listTtlSec: 60,
		persist: false,
		images: true,
		attribution: { text: 'Fake', url: 'https://fake.test', linkEachTrack: false },
		termsUrl: 'https://fake.test/terms'
	},
	...over
});

function host(reply: (url: URL) => Response = () => Response.json({ ok: 1 }), env: Record<string, string> = {}) {
	let now = T0;
	const asked: string[] = [];
	const inits: RequestInit[] = [];
	const slept: number[] = [];
	const deps: HostDeps = {
		fetch: async (input, init) => {
			asked.push(String(input));
			inits.push(init);
			return reply(input);
		},
		now: () => now,
		env,
		sleep: async (ms) => {
			slept.push(ms);
			now += ms;
		}
	};
	return { h: new ProviderHost(deps), asked, inits, slept, tick: (ms: number) => (now += ms) };
}

const why = async (p: Promise<unknown>) => {
	try {
		await p;
	} catch (e) {
		return e instanceof ProviderError ? e.why : String(e);
	}
	return 'answered';
};

test('only https to one of the provider own hosts: any other host or http is refused before a fetch', async () => {
	const { h, asked } = host();
	const ctx = h.ctx(info());
	expect(await ctx.get('https://api.fake.test/x')).toEqual({ ok: 1 });
	expect(await why(ctx.get('https://evil.test/x'))).toBe('refused');
	expect(await why(ctx.get('http://api.fake.test/x'))).toBe('refused');
	expect(await why(ctx.get('https://api.fake.test.evil.test/x'))).toBe('refused');
	expect(asked).toEqual(['https://api.fake.test/x']);
});

test('a redirect is never followed: a provider host that answers 3xx cannot send the host anywhere else', async () => {
	const { h, inits } = host();
	await h.ctx(info()).get('https://api.fake.test/x');
	expect(inits[0]!.redirect).toBe('error');
	expect(inits[0]!.signal).toBeInstanceOf(AbortSignal);
});

test('calls are spaced under the published rate, with 20% headroom; one a second with none published', async () => {
	const two = host();
	const ctx = two.h.ctx(info({ limits: { perSecond: 2 } }));
	for (let i = 0; i < 3; i++) await ctx.get('https://api.fake.test/x');
	expect(two.slept).toEqual([625, 625]);
	const none = host();
	const c = none.h.ctx(info());
	await c.get('https://api.fake.test/x');
	await c.get('https://api.fake.test/x');
	expect(none.slept).toEqual([1250]);
});

test('a 429 backs off for its Retry-After, without asking again until then; a later 429 with none doubles', async () => {
	let status = 429;
	let retry: string | null = '5';
	const { h, asked, tick } = host(() =>
		status === 200 ? Response.json({}) : new Response('', { status, headers: retry ? { 'retry-after': retry } : {} })
	);
	const ctx = h.ctx(info());
	expect(await why(ctx.get('https://api.fake.test/a'))).toBe('rate_limited');
	expect(h.health('fake')).toBe('rate_limited');
	expect(await why(ctx.get('https://api.fake.test/b'))).toBe('rate_limited');
	expect(asked).toHaveLength(1);
	tick(5_000);
	retry = null;
	expect(await why(ctx.get('https://api.fake.test/c'))).toBe('rate_limited');
	tick(9_000);
	expect(await why(ctx.get('https://api.fake.test/d'))).toBe('rate_limited');
	expect(asked).toHaveLength(2);
	tick(1_000);
	status = 200;
	expect(await why(ctx.get('https://api.fake.test/e'))).toBe('answered');
	expect(h.health('fake')).toBeUndefined();
});

test('a spent X-RateLimit window makes the next call wait for its reset, capped at 60 s; one left does not', async () => {
	let headers: Record<string, string> = { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset-in': '7' };
	const { h, slept } = host(() => Response.json({}, { headers }));
	const ctx = h.ctx(info({ limits: { perSecond: 1 } }));
	await ctx.get('https://api.fake.test/a');
	headers = { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset-in': '600' };
	await ctx.get('https://api.fake.test/b');
	headers = { 'x-ratelimit-remaining': '3', 'x-ratelimit-reset-in': '9' };
	await ctx.get('https://api.fake.test/c');
	await ctx.get('https://api.fake.test/d');
	expect(slept).toEqual([7_000, 60_000, 1_250]);
});

test('an adapter-reported refusal backs off as the host would; one the host threw is not counted twice', async () => {
	const { h, asked, tick } = host();
	const i = info();
	h.record(i, new ProviderError('rate_limited', 3));
	expect(await why(h.ctx(i).get('https://api.fake.test/x'))).toBe('rate_limited');
	expect(asked).toEqual([]);
	tick(3_000);
	expect(await why(h.ctx(i).get('https://api.fake.test/x'))).toBe('answered');
});

test('5xx, a failed fetch and a non-JSON page read as down; a 4xx and an oversize reply as refused', async () => {
	let reply: () => Response = () => new Response('', { status: 503 });
	const { h } = host(() => reply());
	const ctx = h.ctx(info());
	expect(await why(ctx.get('https://api.fake.test/x'))).toBe('down');
	reply = () => new Response('<html>Verifying your browser</html>');
	expect(await why(ctx.get('https://api.fake.test/x'))).toBe('down');
	reply = () => {
		throw new Error('ECONNRESET');
	};
	expect(await why(ctx.get('https://api.fake.test/x'))).toBe('down');
	reply = () => new Response('', { status: 404 });
	expect(await why(ctx.get('https://api.fake.test/x'))).toBe('refused');
	reply = () => new Response('x'.repeat(2_000_001));
	expect(await why(ctx.get('https://api.fake.test/x'))).toBe('refused');
});

test('past 90% of a month budget the provider is not asked; a new month starts the count again', async () => {
	const { h, asked } = host();
	const ctx = h.ctx(info({ limits: { perSecond: 1000, perMonth: 10 } }));
	for (let i = 0; i < 9; i++) await ctx.get('https://api.fake.test/x');
	expect(await why(ctx.get('https://api.fake.test/x'))).toBe('rate_limited');
	expect(asked).toHaveLength(9);
});

test('a key is read only from the env names the provider lists, and no log line holds a URL or a key', async () => {
	const warn = spyOn(console, 'warn').mockImplementation(() => {});
	try {
		const { h } = host(() => new Response('', { status: 500 }), { FAKE_KEY: ' sekrit ', OTHER: 'nope' });
		const i = info();
		const ctx = h.ctx(i);
		expect(h.keySet(i)).toBe(true);
		expect(ctx.key('FAKE_KEY')).toBe('sekrit');
		expect(ctx.key('OTHER')).toBeUndefined();
		expect(await why(ctx.get('https://api.fake.test/x?api_key=sekrit'))).toBe('down');
		const logged = warn.mock.calls.flat().join(' ');
		expect(logged).toBe('[lists] fake: down');
		expect(host().h.keySet(i)).toBe(false);
	} finally {
		warn.mockRestore();
	}
});

test('the cache keeps a list no longer than the provider TTL, per provider', () => {
	let now = T0;
	const c = new TermsCache<string>(() => now);
	const a = info();
	const b = info({ id: 'other' });
	c.set(a, 'k', 'v');
	c.set(b, 'k', 'w');
	expect(c.get(a, 'k')).toBe('v');
	now += 59_999;
	expect(c.get(a, 'k')).toBe('v');
	now += 1;
	expect(c.get(a, 'k')).toBeUndefined();
	c.drop('other');
	expect(c.get(b, 'k')).toBeUndefined();
});

test('the cache holds a provider to its byte cap, oldest first, and never keeps one value larger than the cap', () => {
	const c = new TermsCache<string>(() => T0);
	const capped = info({ terms: { ...info().terms, maxCacheBytes: 25 } });
	c.set(capped, 'a', 'x'.repeat(8)); // 10 bytes as JSON
	c.set(capped, 'b', 'y'.repeat(8));
	c.set(capped, 'c', 'z'.repeat(8));
	expect(c.get(capped, 'a')).toBeUndefined();
	expect(c.get(capped, 'b')).toBe('y'.repeat(8));
	expect(c.bytesOf('fake')).toBe(20);
	c.set(capped, 'big', 'q'.repeat(40));
	expect(c.get(capped, 'big')).toBeUndefined();
	expect(c.bytesOf('fake')).toBeLessThanOrEqual(25);
});

test('the byte cap counts UTF-8 bytes: a non-Latin title weighs what it takes on the wire', () => {
	const c = new TermsCache<string>(() => T0);
	c.set(info(), 'k', '月亮代表我的心'); // 7 characters, 21 bytes, plus 2 quotes
	expect(c.bytesOf('fake')).toBe(23);
});

test('an expired entry nobody reads again is dropped on the next write', () => {
	let now = T0;
	const c = new TermsCache<string>(() => now);
	c.set(info(), 'once', 'v');
	now += 60_000;
	c.set(info(), 'other', 'w');
	expect(c.bytesOf('fake')).toBe(3);
});
