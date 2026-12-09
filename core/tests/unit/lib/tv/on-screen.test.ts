// D-44's `tvOnScreen.qr` and `.code` on the new TV's join mark (#2558).
import { expect, test } from 'bun:test';
import { DEFAULT_ROOM_SETTINGS } from '$lib/contract/core/settings';
import { toRoomSettings } from '$lib/contract/settings';
import { joinShow, ON_SCREEN_DEFAULT } from '$lib/tv/on-screen';

test('the defaults: the QR between songs, the room code alone mid-song', () => {
	expect(ON_SCREEN_DEFAULT).toEqual({ progress: true, next: 'end', cheers: true, qr: 'between', code: true });
	// The TV's literal is the contract's default (#3799).
	expect(ON_SCREEN_DEFAULT).toEqual(toRoomSettings(DEFAULT_ROOM_SETTINGS).tvOnScreen);
	expect(joinShow(ON_SCREEN_DEFAULT, false)).toBe('qr');
	expect(joinShow(ON_SCREEN_DEFAULT, true)).toBe('code');
});

test('always shows the QR mid-song too; off never, with the code in its place only while the code is on', () => {
	const s = (qr: 'between' | 'always' | 'off', code: boolean) => ({ ...ON_SCREEN_DEFAULT, qr, code });
	expect(joinShow(s('always', false), true)).toBe('qr');
	expect(joinShow(s('off', true), false)).toBe('code');
	expect(joinShow(s('off', false), false)).toBe('none');
	expect(joinShow(s('between', false), true)).toBe('none');
});
