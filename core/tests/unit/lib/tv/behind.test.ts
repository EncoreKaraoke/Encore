// D-44's `tvBehind` on the new TV (#2558): the song's colours as the backdrop, the visualizer band's levels.
import { expect, test } from 'bun:test';
import { barsAt, meanLevel, songWash } from '$lib/tv/behind';

test('Song colours: three soft linear layers of the song palette, scaled by the phase glow; none without a palette', () => {
	const wash = songWash(['#ff3366', '#22ccee', '#ffaa00'])!;
	for (const c of ['#ff3366', '#22ccee', '#ffaa00']) expect(wash).toContain(c);
	expect(wash.match(/linear-gradient\(/g)).toHaveLength(3);
	// RoT §3.2.3 (TV-54): never a radial or conic one on the TV.
	expect(wash).not.toMatch(/radial-gradient|conic-gradient/);
	expect(wash).toContain('var(--enc-phase-glow-strength, 1)');
	expect(songWash(undefined)).toBeUndefined();
	expect(songWash(['#ff3366'])).toBeUndefined();
});

test("the still band stands at the song's mean level; a song with no energy gets a low one", () => {
	expect(meanLevel([0, 255])).toBeCloseTo(0.5);
	expect(meanLevel([255, 255])).toBe(1);
	expect(meanLevel([])).toBe(0.25);
	expect(meanLevel(undefined)).toBe(0.25);
});

test('the live band: the level each second up to now, newest on the right, eased between seconds', () => {
	const energy = [0, 51, 102, 153, 204, 255];
	expect(barsAt(energy, 5, 3)).toEqual([153 / 255, 204 / 255, 1]);
	expect(barsAt(energy, 1.5, 2)[1]).toBeCloseTo(76.5 / 255);
	// Before the song's start and past its end, no bar.
	expect(barsAt(energy, 0, 3)).toEqual([0, 0, 0]);
	expect(barsAt(energy, 9, 2)).toEqual([0, 0]);
});
