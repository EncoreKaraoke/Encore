// The old thumb cache's key and ref logic, which retention and a song's delete still resolve.
import { join } from 'node:path';
import { test, expect } from 'bun:test';
import { thumbKey, thumbRef, thumbFileOf } from '$lib/server/media/thumbs';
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
