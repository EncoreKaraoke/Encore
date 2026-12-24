import { expect, test } from 'bun:test';
import { areaGroups, parentOf } from '$lib/client/room/areas';

// C-04 §3.1, C-01 §4: the hub's area groups and a Room settings page's one-level-up rule.

test('C-04 §3.1: Back goes one level up: a crate to Crates, a person to People, every other page to the hub', () => {
	expect(parentOf('/room/crates/abc')).toBe('/room/crates');
	expect(parentOf('/room/people/abc')).toBe('/room/people');
	expect(parentOf('/room/turns')).toBe('/room');
	expect(parentOf('/room/tv/lyrics')).toBe('/room');
	expect(parentOf('/room/host')).toBe('/room');
});

test('C-01 §4: the hub lists The party and The TV; each row names the lock that gates its page', () => {
	const groups = areaGroups();
	expect(groups.map((g) => g.id)).toEqual(['party', 'tv']);
	const control = Object.fromEntries(groups.flatMap((g) => g.areas.map((a) => [a.href, a.control])));
	expect(control).toMatchObject({
		'/room/turns': 'settings',
		'/room/phases': 'phases',
		'/room/people': 'people',
		'/room/crates': 'crates',
		'/room/screens': 'screens',
		'/room/sound': 'settings'
	});
});
