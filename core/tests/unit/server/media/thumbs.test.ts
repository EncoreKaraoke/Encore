import { join } from 'node:path';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
// Thumb cache-key logic + extension/content-type mapping + safety, and the cache's cap.
import { test, expect, setSystemTime } from 'bun:test';
import {
	thumbKey,
	thumbPath,
	contentTypeFor,
	isAllowedThumbUrl,
	serveThumb,
	thumbCacheCapBytes,
	planThumbEviction,
	sweepThumbCache,
	lastThumbSweep,
	thumbFileOf,
	MAX_THUMB_BYTES
} from '$lib/server/media/thumbs';
import { derivedDir } from '$lib/server/media/paths';

test('thumbKey is stable + filesystem-safe (no slashes) for a URL', () => {
	const k = thumbKey('https://i.ytimg.com/vi/abc123/hqdefault.jpg');
	expect(k).toMatch(/^[0-9a-f]+\.jpg$/);
	expect(k).not.toContain('/');
});

test('thumbKey preserves recognized extensions', () => {
	expect(thumbKey('http://x/a.png')).toMatch(/\.png$/);
	expect(thumbKey('http://x/a.webp?q=1')).toMatch(/\.webp$/);
	expect(thumbKey('http://x/no-ext')).toMatch(/\.jpg$/); // default
});

test('same url -> same key; different url -> different key', () => {
	expect(thumbKey('http://x/a.jpg')).toBe(thumbKey('http://x/a.jpg'));
	expect(thumbKey('http://x/a.jpg')).not.toBe(thumbKey('http://x/b.jpg'));
});

test('thumbPath lands under the DERIVED thumb cache (regenerable, first to evict)', () => {
	expect(thumbPath('http://x/a.jpg')).toContain(join('derived', 'thumbs'));
});

test('contentTypeFor maps extensions', () => {
	expect(contentTypeFor('h.jpg')).toBe('image/jpeg');
	expect(contentTypeFor('h.png')).toBe('image/png');
	expect(contentTypeFor('h.webp')).toBe('image/webp');
	expect(contentTypeFor('h.unknown')).toBe('image/jpeg');
});

// ── SSRF guard (Finding #1): only proxy allowlisted YouTube thumbnail hosts ──────
test('allows known YouTube thumbnail hosts over https', () => {
	expect(isAllowedThumbUrl('https://i.ytimg.com/vi/abc/hqdefault.jpg')).toBe(true);
	expect(isAllowedThumbUrl('https://yt3.ggpht.com/x')).toBe(true);
	expect(isAllowedThumbUrl('https://img.youtube.com/vi/abc/0.jpg')).toBe(true);
});

test('a YouTube Music album cover is on an allowed host already, and a look-alike is not (#1465)', () => {
	expect(isAllowedThumbUrl('https://yt3.googleusercontent.com/D8R_2FgBlNb6T4aDT=w120-h120-l90-rj')).toBe(true);
	expect(isAllowedThumbUrl('https://lh3.googleusercontent.com/x=w120-h120')).toBe(false);
	expect(isAllowedThumbUrl('https://yt3.googleusercontent.com.evil.example/x')).toBe(false);
	expect(isAllowedThumbUrl('http://yt3.googleusercontent.com/x')).toBe(false);
});

test('Spotify album art is allowed on its one exact host, and a look-alike is not (#1470)', () => {
	expect(isAllowedThumbUrl('https://i.scdn.co/image/ab67616d0000b2737359994525d219f64872d3b1')).toBe(true);
	expect(isAllowedThumbUrl('https://i.scdn.co.evil.example/image/x')).toBe(false);
	expect(isAllowedThumbUrl('https://x.i.scdn.co/image/x')).toBe(false);
	expect(isAllowedThumbUrl('https://image-cdn-fa.spotifycdn.com/image/x')).toBe(false);
	expect(isAllowedThumbUrl('http://i.scdn.co/image/x')).toBe(false);
});

test('BLOCKS SSRF vectors: metadata IP, internal hosts, non-allowlisted domains', () => {
	expect(isAllowedThumbUrl('http://169.254.169.254/latest/meta-data/')).toBe(false); // cloud metadata
	expect(isAllowedThumbUrl('http://localhost:3000/health')).toBe(false);
	expect(isAllowedThumbUrl('https://localhost/x')).toBe(false);
	expect(isAllowedThumbUrl('https://evil.example.com/x.jpg')).toBe(false);
	expect(isAllowedThumbUrl('http://10.0.0.5/internal')).toBe(false);
});

test('BLOCKS http even on an allowlisted host (no plaintext SSRF)', () => {
	expect(isAllowedThumbUrl('http://i.ytimg.com/vi/abc/hqdefault.jpg')).toBe(false);
});

test('an allowlisted host passes on the default port, written or not, and any other port is refused (#1500)', () => {
	expect(isAllowedThumbUrl('https://i.ytimg.com/vi/abc/hqdefault.jpg')).toBe(true);
	expect(isAllowedThumbUrl('https://i.ytimg.com:443/vi/abc/hqdefault.jpg')).toBe(true);
	for (const port of [80, 8443, 22, 6379, 1])
		expect(isAllowedThumbUrl(`https://i.ytimg.com:${port}/vi/abc/hqdefault.jpg`)).toBe(false);
});

test('BLOCKS junk + non-http schemes', () => {
	expect(isAllowedThumbUrl('file:///etc/passwd')).toBe(false);
	expect(isAllowedThumbUrl('not a url')).toBe(false);
	expect(isAllowedThumbUrl('')).toBe(false);
});

test('serveThumb returns 400 for a forbidden host WITHOUT fetching', async () => {
	const res = await serveThumb('http://169.254.169.254/latest/meta-data/');
	expect(res.status).toBe(400);
});

test('a cover it cannot serve keeps its status, as a blank never-cached pixel the row draws its mark through (#1465)', async () => {
	const res = await serveThumb('https://evil.example.com/x.jpg');
	expect(res.status).toBe(400);
	expect(res.headers.get('content-type')).toBe('image/gif');
	expect(res.headers.get('cache-control')).toBe('no-store');
	const bytes = new Uint8Array(await res.arrayBuffer());
	expect(String.fromCharCode(...bytes.slice(0, 6))).toBe('GIF89a');
});

test('thumbKey is collision-resistant sha256 hex (32 hex chars + ext)', () => {
	expect(thumbKey('https://i.ytimg.com/vi/abc/hqdefault.jpg')).toMatch(/^[0-9a-f]{32}\.jpg$/);
});

// THE CAP (#1469): images of songs nobody picked fill the cache, so it is always bounded, oldest served first.
test('the cap is 200 MB by default, ENCORE_THUMB_CACHE_MB when set by hand, and the default for junk', () => {
	expect(thumbCacheCapBytes({})).toBe(200e6);
	expect(thumbCacheCapBytes({ ENCORE_THUMB_CACHE_MB: '50' })).toBe(50e6);
	expect(thumbCacheCapBytes({ ENCORE_THUMB_CACHE_MB: '0.5' })).toBe(500_000);
	for (const junk of ['0', '-3', 'lots', ' ']) expect(thumbCacheCapBytes({ ENCORE_THUMB_CACHE_MB: junk })).toBe(200e6);
});

test('planThumbEviction drops the least recently served until the rest fit', () => {
	const files = [
		{ name: 'new.jpg', bytes: 40, usedAt: 300 },
		{ name: 'old.jpg', bytes: 40, usedAt: 100 },
		{ name: 'mid.jpg', bytes: 40, usedAt: 200 }
	];
	expect(planThumbEviction(files, 120)).toEqual([]);
	expect(planThumbEviction(files, 100)).toEqual(['old.jpg']);
	expect(planThumbEviction(files, 40)).toEqual(['old.jpg', 'mid.jpg']);
});

const key = (c: string, ext = 'jpg') => `${c.repeat(32)}.${ext}`;
function plant(dir: string, name: string, at: number, bytes = 1_000) {
	writeFileSync(join(dir, name), Buffer.alloc(bytes, 1));
	utimesSync(join(dir, name), new Date(at), new Date(at));
}

test('sweepThumbCache, past a cap set by hand, deletes the oldest cache files and nothing else', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'encore-thumbs-'));
	try {
		for (const [i, c] of ['a', 'b', 'c', 'd'].entries()) plant(dir, key(c), 1_000 * (i + 1));
		plant(dir, 'notes.txt', 1, 5_000);
		const cap = thumbCacheCapBytes({ ENCORE_THUMB_CACHE_MB: '0.0025' }); // 2,500 bytes: two files fit
		expect(await sweepThumbCache(cap, dir)).toEqual([key('a'), key('b')]);
		expect(readdirSync(dir).sort()).toEqual([key('c'), key('d'), 'notes.txt']);
		expect(await sweepThumbCache(cap, dir)).toEqual([]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('a missing cache folder sweeps nothing', async () => {
	expect(await sweepThumbCache(1, join(tmpdir(), 'encore-no-such-thumbs'))).toEqual([]);
});

test('thumbFileOf resolves only a cache key under the folder and refuses traversal', () => {
	expect(thumbFileOf(`derived/thumbs/${key('a')}`)).toBe(join(derivedDir(), 'thumbs', key('a')));
	for (const ref of [
		'derived/thumbs/../x',
		`derived/thumbs/../${key('a')}`,
		`derived/thumbs/${key('a')}/../../x`,
		`derived/thumbs/${key('A')}`,
		'/etc/passwd',
		`audio/${key('a')}`
	])
		expect(thumbFileOf(ref)).toBeNull();
});

// serveThumb against a temp cache folder, with the upstream stubbed.
async function withCache(run: (dir: string) => Promise<void>) {
	const root = mkdtempSync(join(tmpdir(), 'encore-derived-'));
	const env = { d: process.env.ENCORE_DERIVED_DIR, mb: process.env.ENCORE_THUMB_CACHE_MB };
	const realFetch = globalThis.fetch;
	process.env.ENCORE_DERIVED_DIR = root;
	process.env.ENCORE_THUMB_CACHE_MB = '0.0025';
	globalThis.fetch = (async () => new Response(Buffer.alloc(1_000, 2))) as unknown as typeof fetch;
	try {
		mkdirSync(join(root, 'thumbs'));
		await run(join(root, 'thumbs'));
	} finally {
		globalThis.fetch = realFetch;
		for (const [k, v] of [
			['ENCORE_DERIVED_DIR', env.d],
			['ENCORE_THUMB_CACHE_MB', env.mb]
		] as const)
			if (v === undefined) delete process.env[k];
			else process.env[k] = v;
		rmSync(root, { recursive: true, force: true });
	}
}

// A miss inside a minute of any earlier test's miss shares that sweep, so this test starts each run past the window.
let pastLastSweep = 0;
test('two misses in a row run one sweep', async () => {
	setSystemTime(new Date(Date.now() + (pastLastSweep += 61_000)));
	try {
		await withCache(async (dir) => {
			plant(dir, key('a'), 1_000);
			plant(dir, key('b'), 2_000);
			const first = await serveThumb('https://i.ytimg.com/vi/one/hqdefault.jpg');
			expect(first.headers.get('x-cache')).toBe('MISS');
			const sweep = lastThumbSweep();
			expect(await sweep).toEqual([key('a')]);
			plant(dir, key('c'), 3_000);
			const second = await serveThumb('https://i.ytimg.com/vi/two/hqdefault.jpg');
			expect(second.headers.get('x-cache')).toBe('MISS');
			expect(lastThumbSweep()).toBe(sweep);
			expect(readdirSync(dir)).toContain(key('b'));
		});
	} finally {
		setSystemTime();
	}
});

// THE FETCH (#1494): every redirect hop must pass the allowlist, and the body is capped.
const COVER = 'https://i.ytimg.com/vi/cover/hqdefault.jpg';
function stubFetch(answer: (url: string, init?: RequestInit) => Response) {
	const calls: { url: string; init?: RequestInit }[] = [];
	// Like real fetch, it follows a redirect itself unless told `manual`.
	const stub = async (url: string, init?: RequestInit): Promise<Response> => {
		calls.push({ url, init });
		const res = answer(url, init);
		const to = res.headers.get('location');
		if (init?.redirect === 'manual' || !to || calls.length > 20) return res;
		return stub(new URL(to, url).href, init);
	};
	globalThis.fetch = stub as unknown as typeof fetch;
	return calls;
}
const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } });
async function expectBlank(res: Response) {
	expect(res.status).toBe(502);
	expect(res.headers.get('content-type')).toBe('image/gif');
	expect(res.headers.get('cache-control')).toBe('no-store');
}

test('a normal cover is fetched without following redirects, served and cached', async () => {
	await withCache(async () => {
		const calls = stubFetch(() => new Response(Buffer.alloc(3_000, 7), { headers: { 'content-type': 'image/jpeg' } }));
		const res = await serveThumb(COVER);
		expect(res.status).toBe(200);
		expect(res.headers.get('x-cache')).toBe('MISS');
		expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array(3_000).fill(7));
		expect(calls[0]!.init?.redirect).toBe('manual');
		expect(statSync(thumbPath(COVER)).size).toBe(3_000);
	});
});

test('a redirect to a host off the allowlist is refused, never fetched, and nothing is cached', async () => {
	await withCache(async () => {
		for (const to of ['https://evil.example.com/x.jpg', 'http://i.ytimg.com/x.jpg', 'http://169.254.169.254/']) {
			const calls = stubFetch(() => redirect(to));
			await expectBlank(await serveThumb(COVER));
			expect(calls.map((c) => c.url)).toEqual([COVER]);
		}
		expect(await Bun.file(thumbPath(COVER)).exists()).toBe(false);
	});
});

test('a non-default port is refused as the first URL and as a redirect hop, and :443 still passes (#1500)', async () => {
	await withCache(async () => {
		const calls = stubFetch(() => new Response(Buffer.alloc(10, 1)));
		expect((await serveThumb('https://i.ytimg.com:8443/vi/x/hqdefault.jpg')).status).toBe(400);
		expect(calls).toEqual([]);
		const hop = stubFetch(() => redirect('https://i9.ytimg.com:8443/vi/cover/hqdefault.jpg'));
		await expectBlank(await serveThumb(COVER));
		expect(hop.map((c) => c.url)).toEqual([COVER]);
		const to443 = 'https://i9.ytimg.com:443/vi/cover/hqdefault.jpg';
		const ok = stubFetch((url) => (url === COVER ? redirect(to443) : new Response(Buffer.alloc(10, 1))));
		expect((await serveThumb(COVER)).status).toBe(200);
		expect(ok.map((c) => c.url)).toEqual([COVER, 'https://i9.ytimg.com/vi/cover/hqdefault.jpg']);
	});
});

test('a redirect to another allowlisted https host is followed, and an endless chain is cut off', async () => {
	await withCache(async () => {
		const to = 'https://i9.ytimg.com/vi/cover/hqdefault.jpg';
		stubFetch((url) => (url === COVER ? redirect(to) : new Response(Buffer.alloc(10, 1))));
		expect((await serveThumb(COVER)).status).toBe(200);
		const other = 'https://i.ytimg.com/vi/loop/hqdefault.jpg';
		const calls = stubFetch((url) => redirect(url));
		await expectBlank(await serveThumb(other));
		expect(calls.length).toBe(4);
	});
});

test('an oversize body is aborted part-way, whether or not it declares its length', async () => {
	await withCache(async () => {
		stubFetch(() => new Response('x', { headers: { 'content-length': String(MAX_THUMB_BYTES + 1) } }));
		await expectBlank(await serveThumb(COVER));
		let pulled = 0;
		stubFetch(
			() =>
				new Response(
					new ReadableStream({
						pull(c) {
							pulled += 65_536;
							c.enqueue(new Uint8Array(65_536));
						}
					})
				)
		);
		await expectBlank(await serveThumb(COVER));
		expect(pulled).toBeLessThan(MAX_THUMB_BYTES + 4 * 65_536);
		expect(await Bun.file(thumbPath(COVER)).exists()).toBe(false);
	});
});

test('the timeout also stops a body that trickles in after the headers', async () => {
	await withCache(async () => {
		// Like real fetch, the body stream errors when the request's signal fires; until then it never ends.
		let chunks = 0;
		const calls = stubFetch(
			(_url, init) =>
				new Response(
					new ReadableStream({
						start(c) {
							init!.signal!.addEventListener('abort', () => c.error(init!.signal!.reason));
						},
						async pull(c) {
							await Bun.sleep(10);
							chunks++;
							c.enqueue(new Uint8Array(1));
						}
					})
				)
		);
		await expectBlank(await serveThumb(COVER, 100));
		expect(calls[0]!.init!.signal!.aborted).toBe(true);
		expect(chunks).toBeGreaterThan(0);
		expect(await Bun.file(thumbPath(COVER)).exists()).toBe(false);
	});
});

test('a hit refreshes a file last served over a day ago, and leaves a recent one alone', async () => {
	await withCache(async () => {
		const stale = 'https://i.ytimg.com/vi/stale/hqdefault.jpg';
		const fresh = 'https://i.ytimg.com/vi/fresh/hqdefault.jpg';
		const dayAgo = Date.now() - 2 * 86_400_000;
		const hourAgo = Date.now() - 3_600_000;
		for (const [url, at] of [
			[stale, dayAgo],
			[fresh, hourAgo]
		] as const) {
			writeFileSync(thumbPath(url), Buffer.alloc(10, 1));
			utimesSync(thumbPath(url), new Date(at), new Date(at));
		}
		expect((await serveThumb(stale)).headers.get('x-cache')).toBe('HIT');
		expect((await serveThumb(fresh)).headers.get('x-cache')).toBe('HIT');
		expect(statSync(thumbPath(stale)).mtimeMs).toBeGreaterThan(Date.now() - 60_000);
		expect(Math.round(statSync(thumbPath(fresh)).mtimeMs / 1000)).toBe(Math.round(hourAgo / 1000));
	});
});
