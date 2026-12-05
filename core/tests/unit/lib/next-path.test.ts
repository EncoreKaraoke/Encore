import { expect, it } from 'bun:test';
import { safeNextPath } from '$lib/next-path';

it('safeNextPath passes an in-app path through, query and fragment included', () => {
	expect(safeNextPath('/settings')).toBe('/settings');
	expect(safeNextPath('/settings?tab=advanced#room')).toBe('/settings?tab=advanced#room');
});

it('safeNextPath falls back when nothing was requested', () => {
	expect(safeNextPath(null)).toBe('/');
	expect(safeNextPath(undefined)).toBe('/');
	expect(safeNextPath('')).toBe('/');
});

// The reason this function exists: a join link is the one URL handed to strangers at a party, so a
// redirect target that can leave the origin would let someone else's page inherit its trust.
it('safeNextPath refuses targets that escape the origin', () => {
	expect(safeNextPath('//evil.example')).toBe('/');
	expect(safeNextPath('/\\evil.example')).toBe('/');
	expect(safeNextPath('https://evil.example')).toBe('/');
	expect(safeNextPath('http://evil.example')).toBe('/');
	// The WHATWG URL parser strips ASCII tab/LF/CR before parsing, so a percent-encoded
	// control char survives a prefix denylist and re-forms `//evil.example`. These are the
	// exact bypasses that were reported; each must collapse to the fallback.
	expect(safeNextPath('/\t/evil.example')).toBe('/');
	expect(safeNextPath('/\n/evil.example')).toBe('/');
	expect(safeNextPath('/\r/evil.example')).toBe('/');
	// mixed-case scheme must not slip past a lowercase-only scheme check
	expect(safeNextPath('HtTpS://evil.example')).toBe('/');
	expect(safeNextPath('javascript:alert(1)')).toBe('/');
	expect(safeNextPath('settings')).toBe('/');
});

it('safeNextPath honours an explicit fallback', () => {
	expect(safeNextPath('https://evil.example', '/join')).toBe('/join');
});

// A path that stays on the origin can still read as a host once dot segments resolve or a router decodes it.
it('safeNextPath falls back when the kept path starts with // or /\\, raw or decoded, or does not decode', () => {
	for (const bad of [
		'/.//evil.example',
		'/x/..//evil.example',
		'/./\\evil.example',
		'/%2F%2Fevil.example',
		'/%2F/evil.example',
		'/%5C%5Cevil.example',
		'/%5Cevil.example',
		'/%E0'
	])
		expect(safeNextPath(bad), bad).toBe('/');
	expect(safeNextPath('/.//evil.example', '/settings')).toBe('/settings');
});

it('safeNextPath still keeps an ordinary path with an escape in it', () => {
	expect(safeNextPath('/song/caf%C3%A9')).toBe('/song/caf%C3%A9');
	expect(safeNextPath('/settings/you?next=%2Fsettings')).toBe('/settings/you?next=%2Fsettings');
});
