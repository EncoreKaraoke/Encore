import { expect, test } from 'bun:test';
import { currentPlace, placeOf } from '$lib/client/nav/place';

// ENC-NOW-119 (G-19 §4, 01 §2.1): which place is lit, from the base page.

test('G-19-AT-05: the base path table', () => {
	const cases: [string, ReturnType<typeof placeOf>][] = [
		['/', 'discover'],
		['/search', 'discover'],
		['/browse/rock', 'discover'],
		['/crates', 'discover'],
		['/crates/c1', 'discover'],
		['/song/valerie', 'discover'],
		['/surprise', 'discover'],
		['/duet/t1', 'discover'],
		['/playlists', 'playlists'],
		['/playlists/pl-road', 'playlists'],
		['/you', 'you'],
		['/you/help', 'you'],
		['/room', 'you'],
		['/room/turns', 'you'],
		// The drawer opened cold sits over Discover.
		['/line', 'discover'],
		['/now', 'discover'],
		// So does a cold G-15: its base page is Discover (#4964, DL-BLD-192).
		['/save/m1', 'discover']
	];
	for (const [path, place] of cases) expect([path, placeOf(path)]).toEqual([path, place]);
	// Not fooled by a prefix: `/younger` and `/roomy` would be Discover's.
	expect(placeOf('/younger')).toBe('discover');
});

test('G-19 §4: under a sheet or the drawer the mounted route names the place, never the overlay URL', () => {
	// The drawer at /line over Playlists: the URL is /line, the route is still /playlists.
	expect(currentPlace({ pathname: '/line', routeId: '/(client)/playlists', overlay: true })).toBe('playlists');
	// A song sheet over You's sub-page.
	expect(currentPlace({ pathname: '/song/valerie', routeId: '/(client)/room/[part]', overlay: true })).toBe('you');
	// No overlay: the URL itself.
	expect(currentPlace({ pathname: '/you', routeId: '/(client)/you', overlay: false })).toBe('you');
	// Cold load of an overlay URL that has its own route: its path.
	expect(currentPlace({ pathname: '/search', routeId: '/(client)/search', overlay: false })).toBe('discover');
});
