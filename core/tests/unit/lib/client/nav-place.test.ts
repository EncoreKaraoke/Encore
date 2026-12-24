import { expect, test } from 'bun:test';
import { currentPlace, placeOf } from '$lib/client/nav/place';

// ENC-NOW-119 (G-19 §4, 01 §2.1), ENC-NGSH-001: which tab is lit, from the base page.

test('AT-SH-01: the base path table, Room · Search · You', () => {
	const cases: [string, ReturnType<typeof placeOf>][] = [
		['/', 'room'],
		['/browse/rock', 'room'],
		['/crates', 'room'],
		['/crates/c1', 'room'],
		['/song/valerie', 'room'],
		['/surprise', 'room'],
		['/duet/t1', 'room'],
		// Room's host pages light Room.
		['/room', 'room'],
		['/room/turns', 'room'],
		['/room/people/p1', 'room'],
		['/search', 'search'],
		['/you', 'you'],
		// Playlists lives under You.
		['/playlists', 'you'],
		['/playlists/pl-road', 'you'],
		// Profile and its pages keep the tab that pushed them.
		['/profile', null],
		['/you/help', null],
		['/you/nights/n1', null],
		// So do a song's pushed Save and Sing it with someone (ENC-NGSR-004); its Report is still the cold sheet's.
		['/song/m1/save', null],
		['/song/m1/duet', null],
		['/song/m1/report', 'room'],
		// The drawer opened cold sits over Room.
		['/line', 'room'],
		['/now', 'room'],
		// So does a cold G-15: its base page is Room (#4964, DL-BLD-192).
		['/save/m1', 'room']
	];
	for (const [path, place] of cases) expect([path, placeOf(path)]).toEqual([path, place]);
	// Not fooled by a prefix: `/younger`, `/searching` and `/profiles` would be Room's.
	expect(placeOf('/younger')).toBe('room');
	expect(placeOf('/searching')).toBe('room');
	expect(placeOf('/profiles')).toBe('room');
});

test('AT-SH-02: Profile keeps the tab lit under it; opened cold it is You’s', () => {
	const at = (pathname: string) => ({ pathname, routeId: null, overlay: false });
	expect(currentPlace(at('/profile'), 'search')).toBe('search');
	expect(currentPlace(at('/profile'), 'room')).toBe('room');
	// A Profile page pushed from Profile keeps it too.
	expect(currentPlace(at('/you/name'), 'room')).toBe('room');
	expect(currentPlace(at('/profile'))).toBe('you');
	expect(currentPlace(at('/song/m1/save'), 'search')).toBe('search');
	// A tab is its own, whatever was lit before.
	expect(currentPlace(at('/search'), 'room')).toBe('search');
});

test('G-19 §4: under a sheet or the drawer the mounted route names the place, never the overlay URL', () => {
	// The drawer at /line over Playlists: the URL is /line, the route is still /playlists.
	expect(currentPlace({ pathname: '/line', routeId: '/(client)/playlists', overlay: true })).toBe('you');
	// A song sheet over a Room host page.
	expect(currentPlace({ pathname: '/song/valerie', routeId: '/(client)/room/[part]', overlay: true })).toBe('room');
	// A song sheet over Search keeps Search lit.
	expect(currentPlace({ pathname: '/song/valerie', routeId: '/(client)/search', overlay: true })).toBe('search');
	// No overlay: the URL itself.
	expect(currentPlace({ pathname: '/you', routeId: '/(client)/you', overlay: false })).toBe('you');
	expect(currentPlace({ pathname: '/search', routeId: '/(client)/search', overlay: false })).toBe('search');
});
