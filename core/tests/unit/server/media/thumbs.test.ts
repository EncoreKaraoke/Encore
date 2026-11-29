import { join } from 'node:path';
import { mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
// Thumb cache-key logic + extension/content-type mapping + safety, and the cache's cap.
import { test, expect } from 'bun:test';
import {
	thumbKey,
	thumbPath,
	contentTypeFor,
	isAllowedThumbUrl,
	serveThumb,
	thumbCacheCapBytes,
	planThumbEviction,
	sweepThumbCache
} from '$lib/server/media/thumbs';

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

test('BLOCKS junk + non-http schemes', () => {
	expect(isAllowedThumbUrl('file:///etc/passwd')).toBe(false);
	expect(isAllowedThumbUrl('not a url')).toBe(false);
	expect(isAllowedThumbUrl('')).toBe(false);
});

test('serveThumb returns 400 for a forbidden host WITHOUT fetching', async () => {
	const res = await serveThumb('http://169.254.169.254/latest/meta-data/');
	expect(res.status).toBe(400);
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

test('sweepThumbCache, past a cap set by hand, deletes the oldest files on disk and keeps the newest', () => {
	const dir = mkdtempSync(join(tmpdir(), 'encore-thumbs-'));
	try {
		for (const [i, name] of ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'].entries()) {
			writeFileSync(join(dir, name), Buffer.alloc(1_000, 1));
			utimesSync(join(dir, name), new Date(1_000 * (i + 1)), new Date(1_000 * (i + 1)));
		}
		const cap = thumbCacheCapBytes({ ENCORE_THUMB_CACHE_MB: '0.0025' }); // 2,500 bytes: two files fit
		expect(sweepThumbCache(cap, dir)).toEqual(['a.jpg', 'b.jpg']);
		expect(readdirSync(dir).sort()).toEqual(['c.jpg', 'd.jpg']);
		expect(sweepThumbCache(cap, dir)).toEqual([]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('a missing cache folder sweeps nothing', () => {
	expect(sweepThumbCache(1, join(tmpdir(), 'encore-no-such-thumbs'))).toEqual([]);
});
