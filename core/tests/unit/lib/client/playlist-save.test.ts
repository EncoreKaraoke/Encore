import { expect, test } from 'bun:test';
import type { PlaylistItem, PlaylistSummary } from '$lib/contract';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
	PENDING_ITEM,
	SAVED_CHANGED,
	itemFor,
	itemsPath,
	keepOrder,
	refusalOf,
	removeUndo,
	savedChanged,
	ticked,
	undoRefusalOf,
	withWaiting
} from '$lib/client/playlists/save';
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
	// The sheet and the Save page show the Removed from toast only when there is an Undo to give it (SaveState).
	const sheet = readFileSync(
		join(import.meta.dir, '../../../../src/lib/client/playlists/save-state.svelte.ts'),
		'utf8'
	);
	expect(sheet).toMatch(/else if \(back\)\s*toast\.undo\(\s*t\.playlist\.toast\.removedFrom/);
});

test('#5297, #5299: a refused tick or Undo says why: too many tries, too late for an Undo, else Couldn’t save', () => {
	expect(refusalOf('rate_limited')).toEqual({ text: t.errors.rate_limited });
	expect(refusalOf('internal')).toEqual({ text: t.state.couldntSave });
	// A tick has no token to run out; an Undo's is too late, a plain line as G-13's.
	expect(refusalOf('undo_expired')).toEqual({ text: t.state.couldntSave });
	expect(undoRefusalOf('undo_expired')).toEqual({ text: t.toast.tooLate(t.toast.why.ranOut), info: true });
	expect(undoRefusalOf('rate_limited')).toEqual({ text: t.errors.rate_limited });
	// The failed Undo's toast is said by the lists' own state (SaveState), for the sheet and the Save page.
	const sheet = readFileSync(
		join(import.meta.dir, '../../../../src/lib/client/playlists/save-state.svelte.ts'),
		'utf8'
	);
	expect(sheet).toMatch(/if \(answer !== 'duplicate'\) \{\s*const say = undoRefusalOf\(answer\)/);
	// An untick of a row still holding the placeholder reads the lists, never sends `remove 'pending'`.
	expect(sheet).toMatch(/if \(was === PENDING_ITEM\) return void \(this\.online && this\.load\(\)\);/);
});

test('#4964 (DL-BLD-191): ticks still waiting on this phone show over the server’s lists', () => {
	const lists = [pl('road', 0), pl('shower', 1, 'i-v'), pl('gym', 2, 'i-g')];
	const queued: Record<string, unknown[]> = {
		[itemsPath('road')]: [{ op: 'add', songId: 'valerie' }],
		[itemsPath('shower')]: [{ op: 'remove', itemId: 'i-v' }],
		// Another song's add, and a remove of an item this list doesn't hold for the song, change nothing.
		[itemsPath('gym')]: [
			{ op: 'add', songId: 'africa' },
			{ op: 'remove', itemId: 'i-other' }
		]
	};
	const out = withWaiting(lists, 'valerie', (p) => queued[p] ?? []);
	expect(out.map((p) => [p.id, p.containsItemId ?? null, p.count])).toEqual([
		['road', PENDING_ITEM, 1],
		['shower', null, 0],
		['gym', 'i-g', 2]
	]);
});

test('#4964 (DL-BLD-191): a read while the sheet is open keeps the rows where they were; a new list goes first', () => {
	const before = [pl('a', 0), pl('b', 0), pl('c', 0)];
	// The server now puts b first (most recently changed), and has a new list n.
	const after = [pl('n', 0), pl('b', 1), pl('a', 0), pl('c', 0)];
	expect(keepOrder(before, after).map((p) => p.id)).toEqual(['n', 'a', 'b', 'c']);
	expect(keepOrder(null, after)).toBe(after);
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
	expect([t.song.saveTo, t.room.addScreen.done, t.playlist.list.emptyTitle]).toEqual([
		'Save to playlist',
		'Done',
		'No playlists yet'
	]);
	expect(s.emptyBody('Valerie')).toBe('Make one and Valerie goes straight in.');
	expect(t.playlist.toast.savedTo('Road trip')).toBe('Saved to Road trip');
	expect(t.playlist.toast.removedFrom('Shower songs')).toBe('Removed from Shower songs');
	expect([t.song.saveTo, t.state.saved, t.song.savedAria]).toEqual([
		'Save to playlist',
		'Saved',
		'Saved to a playlist. Change'
	]);
});
