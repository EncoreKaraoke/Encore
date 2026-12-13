// A-14: this browser's reach check, and the QR's join link.
import { expect, test } from 'bun:test';
import { browserReaches, joinLink } from '$lib/admin/network';

test('A-14 §6: any answer, opaque included, is reachable; a network error or the timeout is not', async () => {
	const seen: RequestInit[] = [];
	const answers = (async (_url: string, init: RequestInit) => {
		seen.push(init);
		return new Response(null);
	}) as unknown as typeof fetch;
	expect(await browserReaches('https://encore.example.local', answers)).toBe(true);
	expect(seen[0]?.mode).toBe('no-cors');

	const refuses = (async () => {
		throw new TypeError('Failed to fetch');
	}) as unknown as typeof fetch;
	expect(await browserReaches('http://192.168.1.20:3000', refuses)).toBe(false);

	const hangs = ((_url: string, init: RequestInit) =>
		new Promise((_, reject) =>
			init.signal?.addEventListener('abort', () => reject(new Error('aborted')))
		)) as unknown as typeof fetch;
	expect(await browserReaches('http://10.0.0.9:3000', hangs, 10)).toBe(false);
});

test('#5197: with no join address the browser check fails without a request; it asks HEAD /api/ping', async () => {
	const urls: string[] = [];
	const answers = (async (url: string, init: RequestInit) => {
		urls.push(`${init.method} ${url}`);
		return new Response(null);
	}) as unknown as typeof fetch;
	// On main '' fetched the relative `/`, the admin's own page, so A-14 said Ready with no address.
	expect(await browserReaches('', answers)).toBe(false);
	expect(urls).toEqual([]);
	expect(await browserReaches('http://192.168.1.20:3000', answers)).toBe(true);
	expect(urls).toEqual(['HEAD http://192.168.1.20:3000/api/ping']);
});

test("the QR carries the TV's join link", () => {
	expect(joinLink('https://encore.example.local', 'PINE42')).toBe('https://encore.example.local/join/PINE42');
});
