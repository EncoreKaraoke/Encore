// #5852: what each room control covers, the one table the server's gates and the phone's locks share.
import { test, expect, describe } from 'bun:test';
import { controlNeeded, controlOf, othersMaySkip, ownsControl, SONG_CONTROLS, type RoomOp } from '$lib/contract';

describe('controlOf: the control each op asks for', () => {
	const cases: [RoomOp['op'] | 'play.end-mine', string | null][] = [
		['play.skip', 'skip'],
		['play.pause', 'playback'],
		['play.resume', 'playback'],
		['play.restart', 'playback'],
		['play.seek', 'playback'],
		// #5674: someone else's key and guide are their own lock, not the transport.
		['play.key', 'sound'],
		['play.guide', 'sound'],
		['play.end-mine', null],
		['line.remove', 'line'],
		['line.swap', 'line'],
		['line.move', 'line'],
		['line.play-next', 'line'],
		['line.undo', 'line'],
		['line.move-mine', null],
		['line.add', null],
		['turn.prefs', null]
	];
	for (const [op, control] of cases) test(`${op} → ${control}`, () => expect(controlOf(op)).toBe(control as never));

	test('an Object.prototype name is no op', () => {
		for (const op of ['toString', 'constructor', '__proto__']) expect(controlOf(op)).toBeNull();
	});

	test('a skip of a break (#5676) and a remove of the song on stage (#1571) are skips', () => {
		expect(controlOf('play.seek', { gap: true })).toBe('skip');
		expect(controlOf('line.remove', { onStage: true })).toBe('skip');
		// Only a seek skips a break, and only a remove ends the song.
		expect(controlOf('play.pause', { gap: true })).toBe('playback');
		expect(controlOf('line.swap', { onStage: true })).toBe('line');
	});
});

describe('controlNeeded: your own song or turn is always yours (D-02)', () => {
	test('no lock reaches your own song on stage, or your own turn', () => {
		for (const op of ['play.skip', 'play.pause', 'play.key', 'play.guide', 'line.remove', 'line.swap', 'line.undo'])
			expect(controlNeeded(op, { mine: true })).toBeNull();
		expect(controlNeeded('play.seek', { gap: true, mine: true })).toBeNull();
		expect(controlNeeded('line.remove', { onStage: true, mine: true })).toBeNull();
	});

	test('a reorder of the whole line asks for `line` on your own turn too (D-04)', () => {
		expect(controlNeeded('line.move', { mine: true })).toBe('line');
		expect(controlNeeded('line.play-next', { mine: true })).toBe('line');
	});

	test("someone else's asks what controlOf says", () => {
		expect(controlNeeded('play.key', { mine: false })).toBe('sound');
		expect(controlNeeded('line.remove', { onStage: true, mine: false })).toBe('skip');
		expect(controlNeeded('line.remove', { mine: false })).toBe('line');
	});
});

test('ownsControl: the singer owns every song control; a joined partner the key and guide (DL-BLD-188)', () => {
	for (const c of SONG_CONTROLS) expect(ownsControl(c, 'singer')).toBe(true);
	expect(ownsControl('sound', 'partner')).toBe(true);
	expect(ownsControl('playback', 'partner')).toBe(false);
	expect(ownsControl('skip', 'partner')).toBe(false);
	// #5676: an intro or solo skip is the partner's too; the outro (no gap landing) stays the singer's.
	expect(ownsControl('skip', 'partner', { gap: true })).toBe(true);
	expect(ownsControl('playback', 'partner', { gap: true })).toBe(false);
	expect(ownsControl('skip', null, { gap: true })).toBe(false);
	expect(ownsControl('sound', null)).toBe(false);
	// Not a song control: no turn makes it yours.
	expect(ownsControl('line', 'singer')).toBe(false);
});

test('othersMaySkip: under "Only the singer" the host alone skips someone else\'s song (D-31, #4930)', () => {
	expect(othersMaySkip('everyone', false)).toBe(true);
	expect(othersMaySkip(undefined, false)).toBe(true);
	expect(othersMaySkip('singer', false)).toBe(false);
	expect(othersMaySkip('singer', true)).toBe(true);
});
