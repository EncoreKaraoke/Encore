// A-22 Tag songs: the tagged ready songs by title, moods before genres before tags, the rest counted.
import { expect, test } from 'bun:test';
import type { Media } from '$lib/contract';
import { taggedSongs } from '$lib/server/admin/tags';

const song = (id: string, title: string, over: Partial<Media> = {}) => ({ id, title, ...over }) as Media;
const tag = (mediaId: string, kind: 'genre' | 'tag' | 'mood', value: string) => ({ mediaId, kind, value });

test('only songs with tags, by their shown title, moods first', () => {
	const ready = [
		song('v', 'valerie (live)', { titleCanonical: 'Valerie', artistCanonical: 'Amy Winehouse' }),
		song('b', 'Mr Brightside', { artist: 'The Killers' }),
		song('x', 'Untagged')
	];
	const rows = [
		tag('v', 'genre', 'soul'),
		tag('v', 'mood', 'upbeat'),
		tag('b', 'tag', 'anthem'),
		tag('b', 'genre', 'rock')
	];
	expect(taggedSongs(ready, rows)).toEqual({
		songs: [
			{ id: 'b', title: 'Mr Brightside', artist: 'The Killers', tags: ['rock', 'anthem'] },
			{ id: 'v', title: 'Valerie', artist: 'Amy Winehouse', tags: ['upbeat', 'soul'] }
		],
		more: 0
	});
});

test('a tag on a song that is not ready shows nothing; past the cap the rest are counted', () => {
	expect(taggedSongs([], [tag('gone', 'genre', 'pop')]).songs).toEqual([]);
	const ready = ['a', 'b', 'c'].map((id) => song(id, id));
	const out = taggedSongs(
		ready,
		ready.map((s) => tag(s.id, 'genre', 'pop')),
		2
	);
	expect([out.songs.map((s) => s.id), out.more]).toEqual([['a', 'b'], 1]);
});
