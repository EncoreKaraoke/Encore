// ENC-NGSET-003: Room settings' room group (AT-SET-08, AT-SET-09, AT-SET-11) and the code row's join link.
import { describe, expect, test } from 'bun:test';
import type { RoomView } from '$lib/contract';
import { boxRowsOf, joinLinkOf, roomRowsOf } from '$lib/client/room/room-settings';

const room = (screens: unknown[] = [{ id: 'tv', name: 'Living room TV', status: 'ok', sync: 'ok', main: true }]) =>
	({ settings: { tvBehind: 'viz' }, screens }) as unknown as RoomView;
const host = { host: true, here: 14, away: 0, crates: 6, locks: 2 };

describe('roomRowsOf', () => {
	// The mock's "Night sky" is a look ENC-NGSET-004 adds; until then the row reads today's Behind the lyrics value.
	test('AT-SET-08: the host sees six rows in order, with the mock values', () => {
		const rows = roomRowsOf(room(), host);
		expect(rows.map((r) => [r.label, r.value])).toEqual([
			['TV and sound', 'Visualizer'],
			['Screens', 'Living room TV'],
			['Crates', '6'],
			['Everyone', '14 here'],
			['Who can do what', '2 locked'],
			['Turns', 'Fair rounds']
		]);
		expect(rows.some((r) => r.fix)).toBe(false);
	});

	test('AT-SET-11: a guest has no Who can do what', () => {
		expect(roomRowsOf(room(), { ...host, host: false }).map((r) => r.id)).toEqual([
			'tv',
			'screens',
			'crates',
			'people',
			'turns'
		]);
	});

	test('AT-SET-09: no screen and no crate read None yet and Pick some, each with a fix dot', () => {
		const rows = roomRowsOf(room([]), { ...host, crates: 0 });
		const by = (id: string) => rows.find((r) => r.id === id)!;
		expect(by('screens')).toMatchObject({ value: 'None yet', fix: true });
		expect(by('crates')).toMatchObject({ value: 'Pick some', fix: true });
	});

	test('a removed screen does not count; two screens read as a count; crates loading show nothing', () => {
		const gone = [{ id: 'tv', name: 'Den', status: 'removed', sync: 'ok', main: true }];
		expect(roomRowsOf(room(gone), host).find((r) => r.id === 'screens')).toMatchObject({ fix: true });
		const two = [
			{ id: 'tv', name: 'Den', status: 'ok', sync: 'ok', main: true },
			{ id: 's2', name: null, status: 'ok', sync: 'ok', main: false }
		];
		expect(roomRowsOf(room(two), host).find((r) => r.id === 'screens')!.value).toBe('2');
		const crates = roomRowsOf(room(), { ...host, crates: null }).find((r) => r.id === 'crates')!;
		expect(crates.value).toBeUndefined();
		expect(crates.fix).toBeUndefined();
		// #2728: its end waits unseen, so the count landing beside an open page moves nothing.
		expect(crates.pending).toBe(true);
		expect(roomRowsOf(room(), { ...host, crates: 2 }).find((r) => r.id === 'crates')!.pending).toBeUndefined();
	});

	test('nothing locked shows no value on Who can do what; away people are counted', () => {
		const rows = roomRowsOf(room(), { ...host, locks: 0, away: 2 });
		expect(rows.find((r) => r.id === 'who')!.value).toBeUndefined();
		expect(rows.find((r) => r.id === 'people')!.value).toBe('14 here, 2 away');
	});
});

test('AT-SET-25: only the Server admin has the This box row, which opens /room/box', () => {
	expect(boxRowsOf(true)).toEqual([{ id: 'box', label: 'This box', href: '/room/box', control: null }]);
	expect(boxRowsOf(false)).toEqual([]);
});

test('joinLinkOf is the TV QR’s /join/{code} on this box', () => {
	expect(joinLinkOf('http://192.168.1.5:3000', 'KTV-4821')).toBe('http://192.168.1.5:3000/join/KTV-4821');
});
