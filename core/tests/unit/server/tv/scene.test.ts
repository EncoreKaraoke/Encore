// ENC-API-060 (03 D-21): `scene()` at every party.js moment and state returns the prototype's scene. The oracle is
// party.js (the story) and tv.js's Play the night, which shows T-01 at doors, T-04 while someone sings, T-09 then
// T-02 when the night turns late, and T-12 after the last song.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import type { TvScene } from '$lib/contract/state';
import { scene, type SceneInput } from '$lib/server/tv/scene';
import { at } from '$test';

const PARTY = readFileSync(join(at('tests/fixtures/party'), 'source', 'party.js'), 'utf8');
interface Entry {
	who: string;
	song: string;
}
interface Moment {
	now: Entry | null;
	line: Entry[];
	sung: Entry[];
	here: string[];
}
interface Party {
	at(id: string): Moment;
	state(songId: string, momentId: string): string;
}
function load(moment: string): Party {
	const sandbox = { window: {} as { ENC_PARTY?: Party }, location: { search: `?at=${moment}` } };
	runInNewContext(PARTY, sandbox);
	return sandbox.window.ENC_PARTY!;
}

const T = 1_000_000;
/** Whether the host has started the night at a moment: the FND-004 fixture's `room.started` (doors is before, DL-BLD-52). */
const startedAt = (moment: string): boolean =>
	JSON.parse(readFileSync(join(at('tests/fixtures/party'), `${moment}.json`), 'utf8')).snapshot.room.started;

/** The scene input at a party.js moment. */
function inputAt(moment: string, over: Partial<SceneInput> = {}): SceneInput {
	const party = load(moment);
	const m = party.at(moment);
	return {
		now: T,
		here: m.here.length,
		started: startedAt(moment),
		boxReady: true,
		ended: false,
		audioBlocked: false,
		testing: false,
		stage: m.now ? { introEndsAt: null, songReady: party.state(m.now.song, moment) === 'ready' } : null,
		hold: null,
		...over
	};
}

// The prototype's screen at each moment, as its Play the night shows it.
const AT: [string, TvScene][] = [
	['doors', 'attract'],
	['arrive', 'singing'],
	['theo', 'singing'],
	['jo', 'singing'],
	['duet', 'singing'],
	['late', 'lobby'],
	['finale', 'singing'],
	['packed', 'singing'],
	['crowd3', 'singing'],
	['crowd8', 'singing'],
	['crowd13', 'singing'],
	['crowd20', 'singing']
];

describe('scene() at every party.js moment', () => {
	for (const [moment, want] of AT)
		test(`${moment} -> ${want}`, () => {
			expect(scene(inputAt(moment))).toBe(want);
		});
});

describe('scene() in every state, from the moments the prototype shows them at', () => {
	test('T-03: a turn inside its intro is `intro`, then `singing` once it ends', () => {
		expect(scene(inputAt('theo', { stage: { introEndsAt: T + 1, songReady: true } }))).toBe('intro');
		expect(scene(inputAt('theo', { stage: { introEndsAt: T, songReady: true } }))).toBe('singing');
		// #5353: held past its count (G-24's partner not ready, a night ending), the song is still in its intro.
		expect(scene(inputAt('theo', { stage: { introEndsAt: T - 5_000, songReady: true, intro: true } }))).toBe('intro');
	});
	test('T-05: a turn whose song is still being made is `making`', () => {
		expect(scene(inputAt('theo', { stage: { introEndsAt: null, songReady: false } }))).toBe('making');
	});
	test('T-09, T-10, T-11: a between-songs hold shows until it ends, then `lobby`', () => {
		for (const kind of ['phase', 'featured', 'so-far'] as const) {
			expect(scene(inputAt('late', { hold: { kind, endsAt: T + 1 } }))).toBe(kind);
			expect(scene(inputAt('late', { hold: { kind, endsAt: T } }))).toBe('lobby');
		}
	});
	test('a hold never covers a song on stage', () => {
		expect(scene(inputAt('duet', { hold: { kind: 'phase', endsAt: T + 1 } }))).toBe('singing');
	});
	test('T-12: an ended night is `finale`, whatever else is true', () => {
		expect(scene(inputAt('finale', { ended: true }))).toBe('finale');
		expect(scene(inputAt('doors', { ended: true, boxReady: false }))).toBe('finale');
	});
	test('T-02: once the host starts the night, an empty line is `lobby`, not `attract` (DL-BLD-52)', () => {
		expect(scene(inputAt('doors'))).toBe('attract');
		expect(scene(inputAt('doors', { started: true }))).toBe('lobby');
	});
	test('T-01: nobody here, or the party not started, is `attract`; the box starting up is `waiting`', () => {
		expect(scene(inputAt('late', { here: 0 }))).toBe('attract');
		expect(scene(inputAt('late', { started: false }))).toBe('attract');
		expect(scene(inputAt('theo', { boxReady: false }))).toBe('waiting');
	});
	test('T-07 and T-08: the TV reporting no sound is `tap-for-sound`; a running test is `test`', () => {
		expect(scene(inputAt('theo', { audioBlocked: true }))).toBe('tap-for-sound');
		expect(scene(inputAt('late', { testing: true, stage: null }))).toBe('test');
	});
	test('T-08: a song started inside the test window is shown; the test never hides the stage', () => {
		const onStage = inputAt('theo', { testing: true });
		expect(onStage.stage).not.toBeNull();
		expect(scene(onStage)).toBe(scene(inputAt('theo')));
		expect(scene(onStage)).not.toBe('test');
	});
});
