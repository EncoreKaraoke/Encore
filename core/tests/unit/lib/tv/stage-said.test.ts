// #4650: core drops an `ended` or `failed` sent under a playhead the room has since left. The TV's side: a Restart or
// a seek of the song it played out puts it there and plays; a pause or a resume moves no place, so the TV says the
// word again under it. And the report a seek fires just before its `seeked` (the clock still at the old place) is
// not sent under the seek's `headRev`.
import '../party/svelte-module';
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { TelemetryFrame } from '$lib/tv/telemetry';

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
	fire(type: string) {
		this.dispatchEvent(new Event(type));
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

async function onStage(caps?: (canKey: boolean) => void) {
	const el = new FakeAudio();
	let sec = 0;
	const clock = {
		context: () => ctx,
		songSec: () => sec,
		play: (from: number) => void (sec = from),
		pause() {},
		stop() {},
		hold() {}
	};
	const sent: TelemetryFrame[] = [];
	const audio = createStageAudio(el as unknown as HTMLAudioElement, clock as never, {
		send: (f) => void sent.push(f),
		onSlow: () => {},
		onRun: () => {},
		onSeek: () => {},
		linkUp: () => true,
		onCaps: caps
	});
	const base = {
		turnId: 't-1',
		keyShift: 0,
		guideLevel: 0,
		durationSec: 180,
		audio: { stemsUrl: '/stems/a.m4a', guideUrl: null }
	};
	const set = (state: string, positionSec: number, headRev: number) =>
		audio.update({ ...base, state, positionSec, headRev, positionAt: new Date().toISOString() } as never);
	await set('playing', 170, 5);
	return { el, audio, set, sent, at: (s: number) => (sec = s) };
}

/** The song plays out under headRev 5. */
async function playedOut() {
	const s = await onStage();
	s.el.currentTime = 180;
	s.at(180);
	s.el.paused = true;
	s.el.fire('ended');
	s.sent.length = 0;
	return s;
}

test('a pause after the song ended says `ended` again under the pause, and the audio stays at its end', async () => {
	const { el, audio, set, sent } = await playedOut();
	await set('paused', 179.8, 6);
	expect(sent.map((f) => [f.status, f.headRev])).toEqual([['ended', 6]]);
	expect(el.currentTime).toBe(180);
	// The resume after it: no new place either.
	await set('playing', 179.8, 7);
	expect(sent.map((f) => [f.status, f.headRev])).toEqual([
		['ended', 6],
		['ended', 7]
	]);
	expect(el.paused).toBe(true);
	audio.destroy();
});

test('a Restart of the song it played out plays it from 0, saying no `ended`', async () => {
	const { el, audio, set, sent } = await playedOut();
	await set('playing', 0, 6);
	expect(sent.filter((f) => f.status === 'ended')).toEqual([]);
	expect(el.currentTime).toBeCloseTo(0, 1);
	expect(el.paused).toBe(false);
	audio.destroy();
});

test('#6344: a Resume where the file has already ended says `ended`, and never starts the song from 0', async () => {
	const { el, audio, set, sent } = await onStage();
	// The file is 5 s shorter than the library's 180 s: the seek past the end parks the room at 179, past the file.
	(el as unknown as { duration: number }).duration = 175;
	await set('paused', 179, 6);
	expect(el.currentTime).toBe(179);
	sent.length = 0;
	await set('playing', 179, 7);
	expect(sent.map((f) => [f.status, f.headRev])).toEqual([['ended', 7]]);
	expect(el.paused).toBe(true);
	expect(el.currentTime).toBe(179);
	audio.destroy();
});

test('#6344: a Resume inside the file plays on from there', async () => {
	const { el, audio, set, sent } = await onStage();
	(el as unknown as { duration: number }).duration = 180;
	await set('paused', 179, 6);
	await set('playing', 179, 7);
	expect(sent.filter((f) => f.status === 'ended')).toEqual([]);
	expect(el.paused).toBe(false);
	audio.destroy();
});

test("a failed the song took back by playing again (#4629's relink) is not said again under a pause", async () => {
	const { el, audio, set, sent } = await onStage();
	el.fire('error');
	expect(sent.filter((f) => f.status === 'failed')).toHaveLength(1);
	el.fire('playing');
	await set('paused', 171, 6);
	expect(sent.filter((f) => f.status === 'failed')).toHaveLength(1);
	audio.destroy();
});

test('a snapshot under the move it ended on (a redial before core heard the end) starts nothing and says nothing', async () => {
	const { el, audio, set, sent } = await playedOut();
	await set('playing', 179.8, 5);
	expect(sent).toEqual([]);
	expect(el.paused).toBe(true);
	audio.destroy();
});

test('a relink (an `online`, a reopen) during a seek still landing reloads nothing', async () => {
	const { el, audio, set } = await onStage();
	let loads = 0;
	el.load = () => void loads++;
	await set('playing', 90, 6);
	el.fire('seeking');
	el.fire('waiting');
	audio.relinked();
	expect(loads).toBe(0);
	audio.destroy();
});

test("the report a seek fires before its `seeked` isn't sent; the next, at the new place, is", async () => {
	const { el, audio, set, sent, at } = await onStage();
	el.paused = false;
	at(20);
	await set('playing', 90, 6);
	el.fire('seeking');
	el.fire('timeupdate');
	expect(sent.filter((f) => f.status === 'playing')).toEqual([]);
	el.fire('seeked');
	el.fire('timeupdate');
	expect(sent.filter((f) => f.status === 'playing').map((f) => [Math.round(f.positionSec), f.headRev])).toEqual([
		[90, 6]
	]);
	audio.destroy();
});

test('#5048: the built graph says whether the key can move; no pitch shifter, it can’t', async () => {
	const said: boolean[] = [];
	await onStage((k) => void said.push(k));
	expect(said).toEqual([false]);
});
