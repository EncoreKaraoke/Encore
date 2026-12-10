import { expect, test } from 'bun:test';
import type { PlaylistItem, PlaylistSummary } from '$lib/contract';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SAVED_CHANGED, itemFor, refusalOf, removeUndo, savedChanged, ticked } from '$lib/client/playlists/save';
import { t } from '$lib/copy';

// ENC-PL-115 (G-15 §5, §7, §8): a tick's change as the phone shows it, the song's item in an answer, and the copy.

const pl = (id: string, count: number, containsItemId?: string): PlaylistSummary =>
	({
		id,
		name: id,
		count,
		readyCount: count,
		updatedAt: '',
		preview: [],
		...(containsItemId ? { containsItemId } : {})
	}) as PlaylistSummary;

test('G-15 §7: ticking adds one to the count and holds the item; unticking takes it back; others are untouched', () => {
	const lists = [pl('road', 6), pl('shower', 3, 'i-valerie')];
	const on = ticked(lists, 'road', 'pending');
	expect(on[0]).toMatchObject({ count: 7, containsItemId: 'pending' });
	expect(on[1]).toBe(lists[1]);
	// The server's answer settles the item id without counting twice.
	expect(ticked(on, 'road', 'i-new')[0]).toMatchObject({ count: 7, containsItemId: 'i-new' });
	const off = ticked(lists, 'shower', null);
	expect(off[1]!.count).toBe(2);
	expect('containsItemId' in off[1]!).toBe(false);
	// Unticking a list that never held it changes nothing.
	expect(ticked(lists, 'road', null)[0]!.count).toBe(6);
});

test('G-15 §7: the song’s item in the list the server answered with', () => {
	const items = [
		{ id: 'i1', songId: 'africa' },
		{ id: 'i2', songId: 'valerie' }
	] as PlaylistItem[];
	expect(itemFor(items, 'valerie')).toBe('i2');
	expect(itemFor(items, 'nope')).toBeNull();
});

test('#5288: a remove offers Undo only with the server’s token; one already gone elsewhere offers none', () => {
	expect(removeUndo('tok')).toEqual({ op: 'undo', undo: 'tok' });
	expect(removeUndo(undefined)).toBeNull();
	// The sheet shows the Removed from toast only when there is an Undo to give it.
	const sheet = readFileSync(join(import.meta.dir, '../../../../src/lib/client/playlists/SaveSheet.svelte'), 'utf8');
	expect(sheet).toMatch(/else if \(back\)\s*toast\.undo\(\s*t\.playlist\.toast\.removedFrom/);
});

test('#5297, #5299: a refused tick or Undo says why: too many tries, too late for an Undo, else Couldn’t save', () => {
	expect(refusalOf('rate_limited')).toEqual({ text: t.errors.rate_limited });
	expect(refusalOf('internal')).toEqual({ text: t.state.couldntSave });
	// A tick has no token to run out; an Undo's is too late, a plain line as G-13's.
	expect(refusalOf('undo_expired')).toEqual({ text: t.state.couldntSave });
	expect(refusalOf('undo_expired', true)).toEqual({ text: t.toast.tooLate(t.toast.why.ranOut), info: true });
	// The failed Undo's toast is said in the sheet itself.
	const sheet = readFileSync(join(import.meta.dir, '../../../../src/lib/client/playlists/SaveSheet.svelte'), 'utf8');
	expect(sheet).toMatch(/if \(answer !== 'duplicate'\) \{\s*const say = refusalOf\(answer, true\)/);
	// An untick of a row still holding the placeholder reads the lists, never sends `remove 'pending'`.
	expect(sheet).toMatch(/if \(was === PENDING_ITEM\) return void load\(\);/);
});

test('#5299: a change after G-15 closed tells the song sheet, which reads "Saved" again', () => {
	const heard: string[] = [];
	const on = (e: Event) => heard.push((e as CustomEvent<string>).detail);
	addEventListener(SAVED_CHANGED, on);
	savedChanged('valerie');
	removeEventListener(SAVED_CHANGED, on);
	expect(heard).toEqual(['valerie']);
	const song = readFileSync(join(import.meta.dir, '../../../../src/lib/client/song/SongSheet.svelte'), 'utf8');
	expect(song).toMatch(/addEventListener\(SAVED_CHANGED, again\)/);
});

test('G-15 §8: the copy', () => {
	const s = t.playlist.save;
	expect([s.title, s.done, s.emptyTitle]).toEqual(['Save to playlist', 'Done', 'No playlists yet']);
	expect(s.emptyBody('Valerie')).toBe('Make one and Valerie goes straight in.');
	expect(t.playlist.toast.savedTo('Road trip')).toBe('Saved to Road trip');
	expect(t.playlist.toast.removedFrom('Shower songs')).toBe('Removed from Shower songs');
	expect([t.song.saveTo, t.song.saved, t.song.savedAria]).toEqual([
		'Save to playlist',
		'Saved',
		'Saved to a playlist. Change'
	]);
});
