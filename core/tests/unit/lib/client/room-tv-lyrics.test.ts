// ENC-ROOM-404 (C-04 §3, §8; D-44): the timing's value and words, and where the preview cuts the line being sung.
import { expect, test } from 'bun:test';
import { nudgeText, signedSeconds, sungSplit } from '$lib/client/room/tv-lyrics';

test('C-04 §8: the timing reads +0.3 s / −0.3 s (U+2212) / 0.0 s, and its words follow', () => {
	expect(signedSeconds(0)).toBe('0.0 s');
	expect(signedSeconds(0.3)).toBe('+0.3 s');
	expect(signedSeconds(-0.3)).toBe('−0.3 s');
	expect(signedSeconds(1)).toBe('+1.0 s');
	// Floating-point sums from 0.1 steps still read cleanly.
	expect(signedSeconds(0.1 + 0.2)).toBe('+0.3 s');
	expect(nudgeText(0)).toBe('Words right on time');
	expect(nudgeText(0.3)).toBe('Words 0.3 s later');
	expect(nudgeText(-1)).toBe('Words 1.0 s earlier');
	expect(nudgeText(0.04)).toBe('Words right on time');
});

test('C-04 §4: the sung part is 55 % of the line, cut back to the last space', () => {
	const line = 'Hold the note and let the whole room in';
	const [sung, rest] = sungSplit(line);
	expect(sung + rest).toBe(line);
	// 39 characters × 0.55 is 21, a space: the cut is there.
	expect(sung).toBe('Hold the note and let');
	expect(rest).toBe(' the whole room in');
	expect(sungSplit('Every light in the room')).toEqual(['Every light', ' in the room']);
	// No space before the cut: cut where it lands.
	expect(sungSplit('Supercalifragilistic')).toEqual(['Supercalifr', 'agilistic']);
});
