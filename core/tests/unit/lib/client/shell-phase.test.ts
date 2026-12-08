import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { at } from '$test';
import { nextShownPhase } from '$lib/client/shell/phase';

// ENC-SHELL-004 (01 AR-40): <html data-phase> follows the room's phase, held on the singer's own phone mid-song, and
// the phone fades the phase colours over `ui`, at once under reduced motion. The TV cuts (04 TV-26).

describe('nextShownPhase', () => {
	test('follows the room, and the first phase shown is the room’s even mid-song', () => {
		expect(nextShownPhase('peak', 'late', false)).toBe('late');
		expect(nextShownPhase(null, 'warmup', true)).toBe('warmup');
	});
	test('holds the singer’s phone on its song’s phase, then catches up when the song ends', () => {
		expect(nextShownPhase('peak', 'late', true)).toBe('peak');
		expect(nextShownPhase('peak', 'late', false)).toBe('late');
	});
});

// The phone's fade, and its cut under reduced motion, are the shell-phase probe's, in a real Chromium.
test('the phase fade is the phone’s alone: the TV’s CSS never loads phase.css', () => {
	expect(readFileSync(at('src/tv.css'), 'utf8')).not.toContain('phase.css');
});
