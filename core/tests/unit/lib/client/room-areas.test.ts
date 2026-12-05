import { expect, test } from 'bun:test';
import { areaGroups, areaOf, parentOf } from '$lib/client/room/areas';

// ENC-WIDE-005 (C-04 §3.1, C-01 §4): the Room settings shell's area list and its one-level-up rules.

test('C-04 §3.1: Back goes one level up: a crate to Crates, a person to People, every other page to the hub', () => {
	expect(parentOf('/room/crates/abc')).toBe('/room/crates');
	expect(parentOf('/room/people/abc')).toBe('/room/people');
	expect(parentOf('/room/turns')).toBe('/room');
	expect(parentOf('/room/tv/lyrics')).toBe('/room');
	expect(parentOf('/room/host')).toBe('/room');
});

test('C-04 §3.1: a child page lights its parent’s area; an unknown page lights Ready for tonight', () => {
	expect(areaOf('/room/turns')).toBe('/room/turns');
	expect(areaOf('/room/crates/abc')).toBe('/room/crates');
	expect(areaOf('/room/people/abc')).toBe('/room/people');
	expect(areaOf('/room')).toBe('/room');
	expect(areaOf('/room/nope')).toBe('/room');
});

test('C-23 §3: Host controls lights the Host row', () => {
	expect(areaOf('/room/host')).toBe('/room/host');
});

test('C-01 §4: only the split view’s list starts with Tonight; each row names the lock that gates its page', () => {
	expect(areaGroups(false).map((g) => g.id)).toEqual(['party', 'tv']);
	const nav = areaGroups(true);
	expect(nav.map((g) => g.id)).toEqual(['tonight', 'party', 'tv']);
	expect(nav[0]!.areas.map((a) => a.href)).toEqual(['/room']);
	const control = Object.fromEntries(nav.flatMap((g) => g.areas.map((a) => [a.href, a.control])));
	expect(control).toMatchObject({
		'/room': null,
		'/room/turns': 'settings',
		'/room/phases': 'phases',
		'/room/people': 'people',
		'/room/crates': 'crates',
		'/room/screens': 'screens',
		'/room/sound': 'settings'
	});
});
