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

test('a room pause during a stall: the TV neither replays the song nor reports it failed', async () => {
	timers = [];
	const el = new FakeAudio();
	const sent: TelemetryFrame[] = [];
	const audio = createStageAudio(el as unknown as HTMLAudioElement, clock as never, {
		send: (f) => void sent.push(f),
		onSlow: () => {},
		onRun: () => {},
		onSeek: () => {}
	});
	const at = new Date(Date.now()).toISOString();
	const now = {
		turnId: 't-1',
		state: 'playing',
		positionSec: 0,
		positionAt: at,
		keyShift: 0,
		guideLevel: 0,
		audio: { stemsUrl: '/stems/a.m4a', guideUrl: null }
	};
	await audio.update(now as never);
	el.dispatchEvent(new Event('playing'));
	// Wi-fi hiccup: the element runs dry and waits.
	el.readyState = 2;
	el.dispatchEvent(new Event('waiting'));
	// The host pauses the room 500 ms into the stall.
	advance(500);
	await audio.update({ ...now, state: 'paused', positionAt: new Date(Date.now()).toISOString() } as never);
	expect(el.paused).toBe(true);
	const playsAtPause = el.plays;

	advance(20_000);

	// The room paused: a paused song is not a failed one, and nothing may start the audio again.
	expect(sent.filter((f) => f.status === 'failed')).toEqual([]);
	expect(el.plays).toBe(playsAtPause);
	expect(el.paused).toBe(true);
	audio.destroy();
});
