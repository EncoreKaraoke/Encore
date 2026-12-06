import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { at } from '$test';
import { songRef } from '$lib/phrasing/row-action-names';

test('a row name carries the song, and the artist only when the row shows one', () => {
	expect(songRef('Sweet Caroline', 'Neil Diamond')).toBe('Sweet Caroline by Neil Diamond');
	expect(songRef('Sweet Caroline', '')).toBe('Sweet Caroline');
	expect(songRef('Sweet Caroline', null)).toBe('Sweet Caroline');
});

/** A source file with its comments blanked, so prose describing the wiring cannot satisfy a scan. */
const code = (file: string): string =>
	readFileSync(at(file), 'utf8')
		.replace(/\/\*[\s\S]*?\*\//g, ' ')
		.replace(/<!--[\s\S]*?-->/g, ' ')
		.replace(/\/\/[^\n]*/g, ' ');

test('a song row takes its name from the helper, with the song in it', () => {
	expect(code('src/lib/components/SongRow.svelte')).toContain('songRef(title, byline)');
});
