// ENC-NGSET-004 TV and sound: the three switches over D-44's `tvOnScreen`, and Lines' counts (AT-SET-14).
import { describe, expect, it } from 'bun:test';
import { LINES_SHOWN, lookName, switchPatch, switchesOf } from '$lib/client/room/tv-sound';
import type { TvOnScreenSettings } from '$lib/party/phone-view';

const ON: TvOnScreenSettings = { progress: true, next: 'end', cheers: true, qr: 'between', code: true };

describe('switchesOf', () => {
	it('reads Up next, Join code and Cheers off the room', () => {
		expect(switchesOf(ON)).toEqual({ upNext: true, joinCode: true, cheers: true });
		expect(switchesOf({ ...ON, next: 'off', qr: 'off', code: false, cheers: false })).toEqual({
			upNext: false,
			joinCode: false,
			cheers: false
		});
	});
	it('keeps Join code on while either the QR or the code shows', () => {
		expect(switchesOf({ ...ON, qr: 'off', code: true }).joinCode).toBe(true);
		expect(switchesOf({ ...ON, qr: 'always', code: false }).joinCode).toBe(true);
		expect(switchesOf({ ...ON, next: 'always' }).upNext).toBe(true);
	});
});

describe('switchPatch', () => {
	it('writes D-44 defaults on and Off off, one group patch per switch', () => {
		expect(switchPatch('upNext', true)).toEqual({ next: 'end' });
		expect(switchPatch('upNext', false)).toEqual({ next: 'off' });
		expect(switchPatch('joinCode', true)).toEqual({ qr: 'between', code: true });
		expect(switchPatch('joinCode', false)).toEqual({ qr: 'off', code: false });
		expect(switchPatch('cheers', false)).toEqual({ cheers: false });
	});
	it('round-trips through switchesOf', () => {
		for (const which of ['upNext', 'joinCode', 'cheers'] as const)
			for (const on of [true, false]) expect(switchesOf({ ...ON, ...switchPatch(which, on) })[which]).toBe(on);
	});
});

it('counts Lines as the words on the TV: the sung line and those around it', () => {
	expect(LINES_SHOWN).toEqual({ '0': '1', '1': '2', '2': '3' });
});

it("#6172: names the looks the mock's way, Picture and Colour, and keeps the Visualizer's", () => {
	expect((['beat', 'one', 'viz'] as const).map(lookName)).toEqual(['Picture', 'Colour', 'Visualizer']);
});
