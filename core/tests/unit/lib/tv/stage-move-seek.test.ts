// #4419: a move of the room's playhead (a seek, under `headRev`) puts the TV's audio there, however near. The TV only
// seeked when the room's place was SEEK_JUMP_SEC (1.5 s) off its own, the bar for telemetry drift, so a seek of under
// 1.5 s, paused or playing, left the audio where it was: after a seek to 0.3 s from 0.85 s while paused, the resume
// played from 0.85, and the TV's first report jumped every phone 0.55 s ahead. Drift with no move still waits for 1.5 s,
// and the moves that aren't a new place (a pause, a resume, #4226's re-anchor on the TV's own report) move nothing.
import '../party/svelte-module';
import { afterAll, beforeAll, expect, test } from 'bun:test';

const { createStageAudio } = await import('$lib/tv/stage/stageAudio');

const g = globalThis as Record<string, unknown>;
const saved = { HTMLMediaElement: g.HTMLMediaElement };
beforeAll(() => {
	g.HTMLMediaElement = {
		HAVE_NOTHING: 0,
		HAVE_METADATA: 1,
		HAVE_CURRENT_DATA: 2,
		HAVE_FUTURE_DATA: 3,
		HAVE_ENOUGH_DATA: 4
	};
});
afterAll(() => Object.assign(g, saved));

class FakeAudio extends EventTarget {
	readyState = 4;
	networkState = 1;
	paused = true;
	seeking = false;
	currentTime = 0;
	src = '';
	load() {}
	play() {
		this.paused = false;
		return Promise.resolve();
	}
	pause() {
		if (this.paused) return;
		this.paused = true;
		this.dispatchEvent(new Event('pause'));
	}
}

const node = () => ({ connect: (n: unknown) => n ?? node(), gain: { value: 0 }, fftSize: 0 });
const ctx = {
	state: 'running',
	currentTime: 0,
	destination: node(),
	createChannelSplitter: node,
	createChannelMerger: node,
	createGain: node,
	createAnalyser: node,
	createMediaElementSource: node
};
const clock = { context: () => ctx, songSec: () => 0, play() {}, pause() {}, stop() {}, hold() {} };

/** The TV on a loaded song, with the element at `sec` and the room's `now` as given. */
async function onStage(state: string, sec: number, headRev: number) {
	const el = new FakeAudio();
	const audio = createStageAudio(el as unknown as HTMLAudioElement, clock as never, {
		send: () => {},
		onSlow: () => {},
		onRun: () => {},
		onSeek: () => {},
		linkUp: () => true
	});
	const base = {
		turnId: 't-1',
		keyShift: 0,
		guideLevel: 0,
		durationSec: 120,
		audio: { stemsUrl: '/stems/a.m4a', guideUrl: null }
	};
	const set = (state: string, positionSec: number, headRev: number) =>
		audio.update({ ...base, state, positionSec, headRev, positionAt: new Date().toISOString() } as never);
	await set(state, sec, headRev);
	el.currentTime = sec;
	return { el, audio, set };
}

test('#4419: a seek while paused to 0.55 s before the audio puts it there, so the resume plays from the seek', async () => {
	const { el, audio, set } = await onStage('paused', 0.85, 5);
	await set('paused', 0.3, 6);
	expect(el.currentTime).toBe(0.3);
	audio.destroy();
});

test('#4419: a seek while playing to under 1.5 s away moves the audio', async () => {
	const { el, audio, set } = await onStage('playing', 10, 5);
	await set('playing', 9.2, 6);
	expect(el.currentTime).toBeCloseTo(9.2, 1);
	audio.destroy();
});

test("drift with no move waits for 1.5 s, and a move that is the TV's own place (a re-anchor) seeks nothing", async () => {
	const { el, audio, set } = await onStage('playing', 10, 5);
	// A room update a second off, under the same move: telemetry jitter, left alone.
	await set('playing', 11, 5);
	expect(el.currentTime).toBe(10);
	// #4226's re-anchor: a move, but to where the TV said it was a report ago.
	await set('playing', 10.05, 6);
	expect(el.currentTime).toBe(10);
	audio.destroy();
});

test('a second Play on a playing song (no move, player.ts) leaves the audio where it is, a report ahead of the room', async () => {
	const { el, audio, set } = await onStage('playing', 10, 5);
	// The audio ran on 0.3 s past the TV's last report; core's no-op Play sends the same move, at that report's place.
	el.currentTime = 10.3;
	await set('playing', 10, 5);
	expect(el.currentTime).toBe(10.3);
	audio.destroy();
});

test('a pause and a resume are moves, not a new place: the audio stays where it stopped (#3586)', async () => {
	const { el, audio, set } = await onStage('playing', 10, 5);
	// The room paused where it last heard the TV; the audio ran on 0.3 s until the pause reached it.
	el.currentTime = 10.3;
	await set('paused', 10, 6);
	expect(el.currentTime).toBe(10.3);
	await set('playing', 10, 7);
	expect(el.currentTime).toBe(10.3);
	audio.destroy();
});
