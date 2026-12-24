import { expect, test } from 'bun:test';
import { deviceWords } from '$lib/components/enc/device-words';
import { en } from '$lib/copy/en';

// AT-W-29 (wide.md §5): the canvas's words for the device in your hand.

test('AT-W-29: this phone, your phone and Phone settings read as this device', () => {
	expect(deviceWords(en.you.phone.title)).toBe('This device');
	expect(deviceWords(en.you.home.groupPhone)).toBe('This device');
	expect(deviceWords(en.you.account.stateKept)).toBe('Kept on this device');
	expect(deviceWords(en.you.account.keep)).toBe('Keep me on this device');
	expect(deviceWords(en.confirm.logout.title)).toBe('Log out on this device?');
	expect(deviceWords(en.you.account.signOut)).toBe('Sign out other devices');
	expect(deviceWords(en.you.password.doneSet('Jo'))).toBe('Password set. Log in as Jo on any device.');
});

test('AT-W-29: the room’s phones keep their word, and a string with no phone is unchanged', () => {
	expect(deviceWords('Feature on every phone')).toBe('Feature on every phone');
	expect(deviceWords('Phones joining')).toBe('Phones joining');
	expect(deviceWords(en.you.account.title)).toBe(en.you.account.title);
});

test('AT-W-29: the account copy the canvas shows says no "phone" once swapped', () => {
	const strings = [
		...Object.values(en.you.account).flatMap((v) => (typeof v === 'string' ? [v] : Object.values(v))),
		en.you.home.logout,
		en.toast.you.loggedOut,
		en.line.offlineMine,
		en.state.removed.body
	];
	for (const s of strings) expect(deviceWords(String(s)), s).not.toMatch(/phone/i);
});
