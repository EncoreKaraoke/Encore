// The TV's `songs` (ENC-TVC-613): the ids the stage, next up and the line name, once each, first mention first.
import { expect, test } from 'bun:test';
import { tvSongIds, tvSongsOf, type Song, type TvSnapshot } from '$lib/contract';

const turn = (songId: string) => ({ songId }) as TvSnapshot['line']['turns'][number];
const parts = (now: string | null, nextUp: string | null, line: string[]) =>
	({
		now: now ? ({ songId: now } as TvSnapshot['now']) : null,
		nextUp: nextUp ? turn(nextUp) : null,
		line: { turns: line.map(turn), more: 0 }
	}) as Pick<TvSnapshot, 'now' | 'nextUp' | 'line'>;

test('tvSongIds: now, then next up, then the line, each once', () => {
	expect(tvSongIds(parts('a', 'b', ['b', 'c', 'a', 'd']))).toEqual(['a', 'b', 'c', 'd']);
	expect(tvSongIds(parts(null, null, []))).toEqual([]);
});

test('tvSongsOf: the named songs from a pool, in that order; the later of two copies wins, a missing one is skipped', () => {
	const song = (id: string, title = id) => ({ id, title }) as Song;
	const pool = [song('c'), song('a'), song('z'), song('c', 'C2')];
	expect(tvSongsOf(parts('a', null, ['c', 'x']), pool).map((s) => [s.id, s.title])).toEqual([
		['a', 'a'],
		['c', 'C2']
	]);
});
