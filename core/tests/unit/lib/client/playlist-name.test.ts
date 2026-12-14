import { expect, test } from 'bun:test';
import { NAME_MAX, nameOf } from '$lib/client/playlists/name';
import { t } from '$lib/copy';

// ENC-PL-114 (G-14 §6, §8): the name as the server checks it, and the copy.

test('G-14 §6: trimmed; empty or only spaces is no name; 1 to 24 UTF-16 code units', () => {
	expect(nameOf('  Warm-ups  ')).toBe('Warm-ups');
	expect(nameOf('')).toBeNull();
	expect(nameOf('   ')).toBeNull();
	expect(nameOf('W'.repeat(NAME_MAX))).toBe('W'.repeat(24));
	expect(nameOf('W'.repeat(25))).toBeNull();
	// An emoji is two code units, the same count `maxlength` and the server use (D-08).
	expect(nameOf('🎤'.repeat(12))).toBe('🎤'.repeat(12));
	expect(nameOf('🎤'.repeat(13))).toBeNull();
});

test('G-14 §8: the copy', () => {
	const n = t.playlist.name;
	expect([t.playlist.list.new, n.titleRename, n.create, n.saveName]).toEqual([
		'New playlist',
		'Rename playlist',
		'Create playlist',
		'Save name'
	]);
	expect(n.ideaChips).toEqual(['Go-tos', 'Warm-ups', 'With Priya', 'Big nights']);
	expect(t.playlist.toast.made('Warm-ups')).toBe('Made Warm-ups');
	expect(t.playlist.toast.renamed('Road trip 2')).toBe('Renamed to Road trip 2');
});
