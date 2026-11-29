import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { at } from '$test';
import { forRoomName } from '$lib/phrasing/for-room';
import {
	keyStepName,
	pickAnotherName,
	removeTurnName,
	reorderName,
	songRef,
	tryAgainName
} from '$lib/phrasing/row-action-names';

test('a row name carries the song, and the artist only when the row shows one', () => {
	expect(songRef('Sweet Caroline', 'Neil Diamond')).toBe('Sweet Caroline by Neil Diamond');
	expect(songRef('Sweet Caroline', '')).toBe('Sweet Caroline');
	expect(songRef('Sweet Caroline', null)).toBe('Sweet Caroline');
});

test('two rows never share a name', () => {
	for (const name of [removeTurnName, reorderName, tryAgainName, pickAnotherName]) {
		expect(name('Sweet Caroline')).not.toBe(name('Bohemian Rhapsody'));
	}
	expect(keyStepName(-1, 'Sweet Caroline')).toBe('Lower Sweet Caroline by one semitone');
	expect(keyStepName(1, 'Sweet Caroline')).toBe('Raise Sweet Caroline by one semitone');
});

test('the everyone’s toggle says what a tap does next, its visible words first', () => {
	expect(forRoomName('Mr. Brightside', false)).toBe("Make it everyone's: Mr. Brightside");
	expect(forRoomName('Mr. Brightside', true)).toBe('Make it mine again: Mr. Brightside');
	expect(forRoomName('Mr. Brightside', true)).not.toBe(forRoomName('Hey Jude', true));
});

// The phone's room-gold dot is written in QueueRow rather than as an app.css token (which `/` would pay for), so it is
// held to the TV's `--reel-room` here: one room, one gold.
test('the queue row’s room gold is the TV’s', () => {
	const gold = /--reel-room:\s*(#[0-9a-f]{6})/i;
	const dot = /\.who i\.room\s*\{\s*background:\s*(#[0-9a-f]{6})/i;
	const tv = readFileSync(at('src/lib/tv/LyricsOverlay.svelte'), 'utf8').match(gold)?.[1];
	const row = code('src/lib/components/QueueRow.svelte').match(dot)?.[1];
	expect(tv).toBeTruthy();
	expect(row?.toLowerCase()).toBe(tv!.toLowerCase());
});

test('two singers on one song get two grip names', () => {
	expect(reorderName('Sweet Caroline', 'Theo')).toBe("Reorder Sweet Caroline, Theo's turn — drag, or use arrow keys");
	expect(reorderName('Sweet Caroline', 'Theo')).not.toBe(reorderName('Sweet Caroline', 'Ana'));
});

test('"your turn" comes from ownership, never from a singer called "You"', () => {
	expect(reorderName('Sweet Caroline', 'You', true)).toBe(
		'Reorder Sweet Caroline, your turn — drag, or use arrow keys'
	);
	// A guest whose display name is literally "You", on someone else's phone.
	expect(reorderName('Sweet Caroline', 'You')).toBe("Reorder Sweet Caroline, You's turn — drag, or use arrow keys");
	expect(reorderName('Sweet Caroline', 'You', true)).not.toBe(reorderName('Sweet Caroline', 'You'));
});

/** A source file with its comments blanked, so prose describing the wiring cannot satisfy a scan. */
const code = (file: string): string =>
	readFileSync(at(file), 'utf8')
		.replace(/\/\*[\s\S]*?\*\//g, ' ')
		.replace(/<!--[\s\S]*?-->/g, ' ')
		.replace(/\/\/[^\n]*/g, ' ');

test('every repeated row and card button takes its name from the helpers, with the song in it', () => {
	// The probe drives the Sing and Queue rows; these are the buttons it does not reach.
	for (const file of ['src/lib/components/QueueRow.svelte', 'src/lib/components/ProcessingCard.svelte']) {
		const src = code(file);
		for (const call of [
			file.endsWith('QueueRow.svelte')
				? 'reorderName(title, singerName, mine)'
				: 'reorderName(title, singerName, !!onremove)',
			'removeTurnName(title)',
			'tryAgainName(title)',
			'pickAnotherName(title)'
		]) {
			expect(src, `${file}: ${call}`).toContain(`aria-label={${call}}`);
		}
	}
	// Proposal 41's toggle: its name and its words from ONE helper, so the name cannot stop starting with what it shows.
	const row = code('src/lib/components/QueueRow.svelte');
	expect(row).toContain('aria-label={forRoomName(title, forRoom)}');
	expect(row).toContain('{forRoomWords(forRoom)}</Button');
	const deck = code('src/lib/components/OnDeckCard.svelte');
	expect(deck).toContain('aria-label={keyStepName(-1, title)}');
	expect(deck).toContain('aria-label={keyStepName(1, title)}');
	// The live song's keycaps are the same card's (redesign step 5): /queue draws none of its own.
	expect(code('src/routes/(phone)/queue/+page.svelte')).not.toContain('keyStepName(');
	expect(code('src/lib/components/SongRow.svelte')).toContain('songRef(title, byline)');
});

test('a word button names itself starting with the words it shows (SC 2.5.3)', () => {
	expect(tryAgainName('Sweet Caroline').startsWith('Try again')).toBe(true);
	expect(pickAnotherName('Sweet Caroline').startsWith('Pick another')).toBe(true);
});
