// #3885: a room pause that lands mid-stall drops the stall watchdog's timers (stageAudio.ts `onWaiting`): `onWaiting`
// never arms while paused, and player.ts says a real pause is one "the TV's watchdog does not count". Before, the 4 s
// retry called `el.play()` on the paused song, and at 8 s the TV reported `failed`, which moved the room on.
import '../party/svelte-module';
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { TelemetryFrame } from '$lib/tv/telemetry';

const { createStageAudio } = await import('$lib/tv/stage/stageAudio');

const g = globalThis as Record<string, unknown>;
const saved = { setTimeout: g.setTimeout, clearTimeout: g.clearTimeout, HTMLMediaElement: g.HTMLMediaElement };

let clockMs = 0;
let timers: { at: number; fn: () => void; live: boolean }[] = [];
function advance(ms: number): void {
	const end = clockMs + ms;
	for (;;) {
		const due = timers.filter((t) => t.live && t.at <= end).sort((a, b) => a.at - b.at)[0];
		if (!due) break;
		due.live = false;
		clockMs = due.at;
		due.fn();
	}
	clockMs = end;
}

beforeAll(() => {
	g.HTMLMediaElement = {
		HAVE_NOTHING: 0,
		HAVE_METADATA: 1,
		HAVE_CURRENT_DATA: 2,
		HAVE_FUTURE_DATA: 3,
		HAVE_ENOUGH_DATA: 4,
		NETWORK_IDLE: 1,
		NETWORK_LOADING: 2
	};
	g.setTimeout = (fn: () => void, ms = 0) => timers.push({ at: clockMs + ms, fn, live: true }) - 1;
	g.clearTimeout = (id: number | undefined) => {
		if (id !== undefined && timers[id]) timers[id]!.live = false;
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
	plays = 0;
	load() {}
	play() {
		this.plays++;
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
const clock = {
	context: () => ctx,
	songSec: () => 0,
	play() {},
	pause() {},
	stop() {},
	hold() {}
};

/** Whether the TV can reach core (#4629). */
let linkUp = true;

/** A playing song whose audio ran dry and waits, with what the TV sent and showed. */
async function stalled(positionSec = 0) {
	timers = [];
	linkUp = true;
	const el = new FakeAudio();
	const sent: TelemetryFrame[] = [];
	const slow: boolean[] = [];
	const stops: (string | null)[] = [];
	const audio = createStageAudio(el as unknown as HTMLAudioElement, clock as never, {
		send: (f) => void sent.push(f),
		onSlow: (on) => void slow.push(on),
		onRun: () => {},
		onSeek: () => {},
		linkUp: () => linkUp,
		onStop: (id) => void stops.push(id)
	});
	const now = {
		turnId: 't-1',
		state: 'playing',
		positionSec,
		positionAt: new Date(Date.now()).toISOString(),
		keyShift: 0,
		guideLevel: 0,
		audio: { stemsUrl: '/stems/a.m4a', guideUrl: null }
	};
	await audio.update(now as never);
	el.dispatchEvent(new Event('playing'));
	// Wi-fi hiccup: the element runs dry and waits.
	el.readyState = 2;
	el.dispatchEvent(new Event('waiting'));
	const set = (state: string) =>
		audio.update({ ...now, state, positionAt: new Date(Date.now()).toISOString() } as never);
	return { el, sent, slow, stops, audio, set };
}

test('#5025: a stall offline that outlasts the watch stops the turn for T-16, unsaid; playing again takes it back', async () => {
	const { el, sent, stops, audio } = await stalled(90);
	expect(stops).toEqual([null]);
	linkUp = false;
	advance(40_000);
	expect(sent.filter((f) => f.status === 'failed')).toEqual([]);
	expect(stops.at(-1)).toBe('t-1');
	linkUp = true;
	audio.relinked();
	el.readyState = 4;
	el.dispatchEvent(new Event('playing'));
	expect(stops.at(-1)).toBeNull();
	audio.destroy();
});

test('#5025: an ended song stops its turn; the same turn playing again (a Restart) takes it back', async () => {
	const { el, stops, audio } = await stalled(90);
	el.readyState = 4;
	el.dispatchEvent(new Event('playing'));
	el.dispatchEvent(new Event('ended'));
	expect(stops.at(-1)).toBe('t-1');
	el.dispatchEvent(new Event('playing'));
	expect(stops.at(-1)).toBeNull();
	audio.destroy();
});

test('a room pause during a stall: the TV neither replays the song nor reports it failed', async () => {
	const { el, sent, audio, set } = await stalled();
	// The host pauses the room 500 ms into the stall.
	advance(500);
	await set('paused');
	expect(el.paused).toBe(true);
	const playsAtPause = el.plays;

	advance(20_000);

	// The room paused: a paused song is not a failed one, and nothing may start the audio again.
	expect(sent.filter((f) => f.status === 'failed')).toEqual([]);
	expect(el.plays).toBe(playsAtPause);
	expect(el.paused).toBe(true);
	audio.destroy();
});

test('a pause mid-stall clears Catching up; a resume with the audio still dry is caught as a stall again', async () => {
	const { el, sent, slow, audio, set } = await stalled();
	advance(2_500);
	expect(slow.at(-1)).toBe(true);
	await set('paused');
	expect(slow.at(-1)).toBe(false);
	advance(20_000);
	expect(sent.filter((f) => f.status === 'failed')).toEqual([]);

	// The room resumes, but the audio still has nothing to play: the watch starts fresh and reports it failed once.
	await set('playing');
	advance(20_000);
	expect(sent.filter((f) => f.status === 'failed')).toHaveLength(1);
	expect(el.readyState).toBe(2);
	audio.destroy();
});

test('#4629: a stall that outlasts the buffer while the link is down is not reported failed; back online, the song is tried again', async () => {
	const { el, sent, slow, audio } = await stalled(90);
	linkUp = false;
	const loads = { n: 0 };
	el.load = () => void loads.n++;
	advance(40_000);
	// The outage's doing, not the song's: nothing failed, and Catching up stays up.
	expect(sent.filter((f) => f.status === 'failed')).toEqual([]);
	expect(slow.at(-1)).toBe(true);

	// The link is back: the song is loaded again and played where the room is (90 s on core's clock, the fake timers
	// don't move it), not where its audio ran dry.
	el.currentTime = 31;
	linkUp = true;
	const plays = el.plays;
	const before = loads.n;
	audio.relinked();
	expect(loads.n).toBe(before + 1);
	expect(el.currentTime).toBeCloseTo(90, 0);
	expect(el.plays).toBe(plays + 1);
	el.readyState = 4;
	el.dispatchEvent(new Event('playing'));
	advance(20_000);
	expect(sent.filter((f) => f.status === 'failed')).toEqual([]);
	expect(sent.at(-1)?.status).toBe('playing');
	audio.destroy();
});

test('#4629: back online, a song that still cannot play is reported failed once, a full watch after the relink', async () => {
	const { el, sent, audio } = await stalled();
	linkUp = false;
	el.dispatchEvent(new Event('error'));
	advance(40_000);
	expect(sent.filter((f) => f.status === 'failed')).toEqual([]);
	linkUp = true;
	audio.relinked();
	advance(7_000);
	expect(sent.filter((f) => f.status === 'failed')).toEqual([]);
	advance(2_000);
	expect(sent.filter((f) => f.status === 'failed')).toHaveLength(1);
	audio.destroy();
});

test('#4629: a link that reads as up while it is gone, back before 8 s: the watch starts again from the relink', async () => {
	// The route to core is lost with the network up: `linkUp` stays true, and the socket only notices later.
	const { el, sent, audio } = await stalled(90);
	advance(5_000);
	el.currentTime = 31;
	audio.relinked();
	expect(el.currentTime).toBeCloseTo(90, 0);
	// 8 s after the stall began is only 3 s into the new watch: nothing failed.
	advance(4_000);
	expect(sent.filter((f) => f.status === 'failed')).toEqual([]);
	// The song plays on: no failure at all.
	el.readyState = 4;
	el.dispatchEvent(new Event('playing'));
	advance(20_000);
	expect(sent.filter((f) => f.status === 'failed')).toEqual([]);
	audio.destroy();
});

test('#4629: a failed the TV reported on a link that read as up is tried again at the relink; a playing song is not', async () => {
	const { el, sent, audio } = await stalled(90);
	advance(9_000);
	// TvApp drops this one unsent on the open, and relinks before any re-send.
	expect(sent.filter((f) => f.status === 'failed')).toHaveLength(1);
	const plays = el.plays;
	audio.relinked();
	expect(el.plays).toBe(plays + 1);
	expect(el.currentTime).toBeCloseTo(90, 0);
	el.readyState = 4;
	el.dispatchEvent(new Event('playing'));
	advance(20_000);
	expect(sent.filter((f) => f.status === 'failed')).toHaveLength(1);
	// Once it plays, a relink leaves it alone.
	audio.relinked();
	expect(el.plays).toBe(plays + 1);
	audio.destroy();
});

test('#5352, #5353: a song in its intro never plays on the stage, however it got there; playing starts it', async () => {
	const { el, set, audio } = await stalled(0);
	await set('intro');
	expect(el.paused).toBe(true);
	const plays = el.plays;
	await set('intro');
	expect(el.plays).toBe(plays);
	await set('playing');
	expect(el.plays).toBe(plays + 1);
	audio.destroy();
});

test('#5352: in an intro, a wait arms no watch and a relink reloads nothing', async () => {
	const { el, sent, slow, audio, set } = await stalled(0);
	await set('intro');
	const plays = el.plays;
	let loads = 0;
	el.load = () => void loads++;
	el.dispatchEvent(new Event('waiting'));
	advance(20_000);
	audio.relinked();
	advance(20_000);
	expect(el.plays).toBe(plays);
	expect(loads).toBe(0);
	expect(slow.filter(Boolean)).toEqual([]);
	expect(sent.filter((f) => f.status === 'failed')).toEqual([]);
	audio.destroy();
});
