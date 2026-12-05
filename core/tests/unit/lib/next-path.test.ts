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

// The origin check alone passes a path that resolves to start with two slashes, which a link then reads as a host.
it('safeNextPath refuses a path whose resolved or decoded form starts with two slashes', () => {
	expect(safeNextPath('/a/..//evil.example')).toBe('/');
	expect(safeNextPath('/a/b/../..//evil.example/x')).toBe('/');
	expect(safeNextPath('/a/..//b/..//evil.example')).toBe('/');
	expect(safeNextPath('/x/..///evil.example')).toBe('/');
	expect(safeNextPath('/%2F/evil.example')).toBe('/');
	expect(safeNextPath('/%2f%2fevil.example')).toBe('/');
	expect(safeNextPath('/%5C/evil.example')).toBe('/');
	expect(safeNextPath('/a/..//evil.example', '/settings')).toBe('/settings');
	// A lone `%` doesn't decode: refused, not thrown.
	expect(safeNextPath('/100%')).toBe('/');
	// Ordinary dot segments and encoded characters still pass.
	expect(safeNextPath('/settings/you/../room')).toBe('/settings/room');
	expect(safeNextPath('/search?q=a%2Fb')).toBe('/search?q=a%2Fb');
	expect(safeNextPath('/song/caf%C3%A9')).toBe('/song/caf%C3%A9');
});

it('safeNextPath honours an explicit fallback', () => {
	expect(safeNextPath('https://evil.example', '/join')).toBe('/join');
});
