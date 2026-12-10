// ENC-ROOM-403 (C-03 §3–§5, §11; D-13, D-43): which test block shows, why Play waits, and the guide's three steps.
import { expect, test } from 'bun:test';
import { t } from '$lib/copy';
import { LEVEL, answerSpent, guideOf, playBlocked, testBlock, whereOf } from '$lib/client/room/sound';

const fresh = { tested: false, lastHeard: null };

test('C-03 §3: one block; Playing and Ask only after a test from this page', () => {
	expect(testBlock({ state: 'ready' }, fresh)).toBe('works');
	expect(testBlock({ state: 'not-ready' }, fresh)).toBe('unchecked');
	expect(testBlock(undefined, fresh)).toBe('unchecked');
	// Another phone's test: this page doesn't ask.
	expect(testBlock({ state: 'checking' }, fresh)).toBe('unchecked');
	expect(testBlock({ state: 'needs-you' }, fresh)).toBe('unchecked');
	const here = { tested: true, lastHeard: null };
	expect(testBlock({ state: 'checking' }, here)).toBe('playing');
	expect(testBlock({ state: 'needs-you' }, here)).toBe('ask');
	// #5126: the server goes asked → Needs you at once, so the page holds Playing while its chime sounds.
	expect(testBlock({ state: 'needs-you' }, { ...here, playing: true })).toBe('playing');
	expect(testBlock({ state: 'ready' }, { ...here, playing: true })).toBe('works');
	expect(testBlock({ state: 'needs-you' }, { ...fresh, playing: true })).toBe('unchecked');
	// No sound, until the check moves (another phone says Yes, or the output changes it back to not-ready).
	expect(testBlock({ state: 'not-ready' }, { tested: false, lastHeard: false })).toBe('no');
	expect(testBlock({ state: 'ready' }, { tested: false, lastHeard: false })).toBe('works');
	// Answered here before the room's patch lands: the answer's block, not Ask again.
	expect(testBlock({ state: 'needs-you' }, { tested: false, lastHeard: false })).toBe('no');
	expect(testBlock({ state: 'needs-you' }, { tested: false, lastHeard: true })).toBe('works');
});

test('C-03 §5, §11: Play waits offline, locked, with the TV down or unpaired, and mid-song', () => {
	const base = { offline: false, locked: false, tv: 'ok' as const, tvLine: undefined, now: null };
	expect(playBlocked(base)).toBeUndefined();
	expect(playBlocked({ ...base, offline: true, locked: true })).toBe(t.state.conn.chip);
	expect(playBlocked({ ...base, locked: true })).toBe(t.room.sound.lockedReason);
	expect(playBlocked({ ...base, tv: 'reconnecting' })).toBe(t.room.check.tv.down);
	expect(playBlocked({ ...base, tv: 'none', tvLine: 'No TV yet.' })).toBe('No TV yet.');
	expect(playBlocked({ ...base, now: { state: 'playing' } })).toBe(t.room.sound.test.busy);
	expect(playBlocked({ ...base, now: { state: 'paused' } })).toBe(t.room.sound.test.busy);
	expect(playBlocked({ ...base, now: { state: 'failed' } })).toBeUndefined();
});

test('C-03 §4: the guide steps save 0 / 0.35 / 1, and any stored level shows its nearest step', () => {
	expect(LEVEL).toEqual({ off: 0, low: 0.35, high: 1 });
	expect(guideOf(0)).toBe('off');
	expect(guideOf(0.35)).toBe('low');
	expect(guideOf(0.5)).toBe('low');
	expect(guideOf(0.8)).toBe('high');
	expect(guideOf(1)).toBe('high');
});

test('C-03 §8: the output in a sentence, never "the machine" (R4C-08)', () => {
	expect(whereOf({ audioOutput: 'tv' })).toBe('TV speakers');
	expect(whereOf({ audioOutput: 'soundbar' })).toBe('soundbar');
	expect(whereOf({ audioOutput: 'box' })).toBe("box's speaker");
	expect(whereOf(null)).toBe('TV speakers');
});

test("#4936: an answer is spent on Ready, a new output, or another phone's test", () => {
	expect(answerSpent('needs-you', 'not-ready', true)).toBe(false);
	expect(answerSpent('not-ready', 'not-ready', true)).toBe(false);
	expect(answerSpent('not-ready', 'ready', true)).toBe(true);
	expect(answerSpent('not-ready', 'not-ready', false)).toBe(true);
	expect(answerSpent('not-ready', 'needs-you', true)).toBe(true);
});
