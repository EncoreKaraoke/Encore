// The cover cache (#5484): its key and ref logic, which retention and a song's delete resolve, and `serveCover`.
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test, expect, spyOn } from 'bun:test';
import { isCoverUrl, MAX_COVER_BYTES, serveCover, thumbKey, thumbRef, thumbFileOf } from '$lib/server/media/thumbs';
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

test('thumbKey is collision-resistant sha256 hex (32 hex chars + ext)', () => {
	expect(thumbKey('https://i.ytimg.com/vi/abc/hqdefault.jpg')).toMatch(/^[0-9a-f]{32}\.jpg$/);
});

const key = (c: string, ext = 'jpg') => `${c.repeat(32)}.${ext}`;

test('thumbRef resolves back to its file under the DERIVED thumb folder', () => {
	const url = 'https://i.ytimg.com/vi/abc/hqdefault.jpg';
	expect(thumbFileOf(thumbRef(url))).toBe(join(derivedDir(), 'thumbs', thumbKey(url)));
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

describe('#5484: serveCover', () => {
	const COVER = 'https://lh3.googleusercontent.com/moon=w120-h120';
	const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
	let dir = '';
	const before = process.env.ENCORE_DERIVED_DIR;
	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), 'encore-covers-'));
		process.env.ENCORE_DERIVED_DIR = dir;
	});
	afterEach(() => {
		if (before === undefined) delete process.env.ENCORE_DERIVED_DIR;
		else process.env.ENCORE_DERIVED_DIR = before;
		rmSync(dir, { recursive: true, force: true });
	});
	const upstream = (...answers: Response[]) => {
		const spy = spyOn(globalThis, 'fetch');
		for (const a of answers) spy.mockResolvedValueOnce(a);
		return spy;
	};
	const jpeg = (body: BodyInit = JPEG, headers: Record<string, string> = {}) =>
		new Response(body, { headers: { 'content-type': 'image/jpeg', ...headers } });

	test('only https covers on the allowlisted hosts, on the default port', () => {
		for (const u of [COVER, 'https://i.ytimg.com/vi/a/mqdefault.jpg', 'https://i.scdn.co/image/ab67'])
			expect(isCoverUrl(u)).toBe(true);
		for (const u of [
			'http://i.ytimg.com/vi/a/mqdefault.jpg',
			'https://i.ytimg.com:8443/vi/a.jpg',
			'https://evil.example/a.jpg',
			'https://i.ytimg.com.evil.example/a.jpg',
			'https://user@i.ytimg.com/a.jpg',
			'https://169.254.169.254/latest/meta-data',
			'not a url'
		])
			expect(isCoverUrl(u)).toBe(false);
	});

	test('a host off the allowlist is refused without a fetch', async () => {
		const spy = upstream();
		expect((await serveCover('https://evil.example/a.jpg')).status).toBe(400);
		expect(spy).not.toHaveBeenCalled();
		spy.mockRestore();
	});

	test('a miss fetches once without following redirects and caches; a hit makes no network call', async () => {
		const spy = upstream(jpeg());
		const miss = await serveCover(COVER);
		expect(miss.status).toBe(200);
		expect(miss.headers.get('x-cache')).toBe('MISS');
		expect(new Uint8Array(await miss.arrayBuffer())).toEqual(JPEG);
		expect(spy).toHaveBeenCalledTimes(1);
		expect(spy.mock.calls[0]![1]).toMatchObject({ redirect: 'manual' });
		expect(readdirSync(join(dir, 'thumbs'))).toEqual([thumbKey(COVER)]);
		const hit = await serveCover(COVER);
		expect(hit.headers.get('x-cache')).toBe('HIT');
		expect(hit.headers.get('content-type')).toBe('image/jpeg');
		expect(new Uint8Array(await hit.arrayBuffer())).toEqual(JPEG);
		expect(spy).toHaveBeenCalledTimes(1);
		spy.mockRestore();
	});

	test('a redirect is followed only onto the allowlist', async () => {
		const to = (location: string) => new Response(null, { status: 302, headers: { location } });
		const spy = upstream(to('https://i.ytimg.com/vi/a/mqdefault.jpg'), jpeg(), to('http://10.0.0.1/a.jpg'));
		expect((await serveCover(COVER)).status).toBe(200);
		expect((await serveCover('https://i.scdn.co/image/x')).status).toBe(502);
		expect(spy).toHaveBeenCalledTimes(3);
		spy.mockRestore();
	});

	test('no image, an upstream error or a body over the cap is a 502 and caches nothing', async () => {
		const big = new Uint8Array(MAX_COVER_BYTES + 1);
		const spy = upstream(
			jpeg('<html>', { 'content-type': 'text/html' }),
			new Response(JPEG, { status: 404, headers: { 'content-type': 'image/jpeg' } }),
			jpeg(big)
		);
		for (let i = 0; i < 3; i++) expect((await serveCover(COVER)).status).toBe(502);
		spy.mockRejectedValueOnce(new DOMException('timed out', 'TimeoutError'));
		expect((await serveCover(COVER)).status).toBe(502);
		expect(readdirSync(dir)).toEqual([]);
		spy.mockRestore();
	});
});
