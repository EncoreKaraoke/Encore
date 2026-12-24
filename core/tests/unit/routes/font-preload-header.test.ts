// A phone page's HTML names the phone faces in its `Link` header, so a cold load fetches them before the stylesheets.
import { test, expect } from 'bun:test';
import { handle } from '$routes/../hooks.server';
import { FONT_PRELOAD_HEADER } from '$lib/design/fonts';

async function linkOf(id: string, type: string, kit?: string): Promise<string | null> {
	const url = new URL('/x', 'http://127.0.0.1');
	const event = { request: new Request(url), url, route: { id }, locals: {}, cookies: { get: () => undefined } };
	const page = new Response('<!doctype html>', { headers: { 'content-type': type, ...(kit ? { link: kit } : {}) } });
	const res = await handle({ event, resolve: async () => page } as never);
	return res.headers.get('link');
}

test('the (client) and (moment) pages carry the font preload header', async () => {
	expect(await linkOf('/(client)/room', 'text/html')).toBe(FONT_PRELOAD_HEADER);
	expect(await linkOf('/(moment)/turn', 'text/html')).toBe(FONT_PRELOAD_HEADER);
});

test("the faces come ahead of Kit's own preloads, which a cold load fetches in header order", async () => {
	const kit = '<./_app/immutable/assets/a.css>; rel="preload"; as="style"; nopush';
	expect(await linkOf('/(client)/room', 'text/html', kit)).toBe(`${FONT_PRELOAD_HEADER}, ${kit}`);
});

test("Kit's script preloads leave the header, which the page's <head> names again, so it stays under 16 KB", async () => {
	const css = '<./_app/immutable/assets/a.css>; rel="preload"; as="style"; nopush';
	const js = (n: number) => `<./_app/immutable/chunks/c${n}.js>; rel="modulepreload"; nopush`;
	const kit = [js(0), css, ...Array.from({ length: 300 }, (_, i) => js(i + 1))].join(', ');
	expect(await linkOf('/(client)/room', 'text/html', kit)).toBe(`${FONT_PRELOAD_HEADER}, ${css}`);
	expect(await linkOf('/tv', 'text/html', kit)).toBe(css);
	expect(await linkOf('/tv', 'text/html', js(1))).toBeNull();
});

test('the TV, admin, API and non-HTML responses do not', async () => {
	expect(await linkOf('/tv', 'text/html')).toBeNull();
	expect(await linkOf('/admin', 'text/html')).toBeNull();
	expect(await linkOf('/(client)/room', 'application/json')).toBeNull();
});
