// #4505: a play() the browser refuses (no gesture yet) is not a stall (stageAudio.ts `play`). Before, the watchdog
// showed Catching up 1 s on and reloaded at 4 s over a silent, healthy song; now the TV waits for its context to run
// (the page unlocked) and asks again.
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
const settle = async () => {
	for (let i = 0; i < 5; i++) await Promise.resolve();
};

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

/** An element on a page with no gesture yet: play() is refused until `unlocked`. */
class FakeAudio extends EventTarget {
	readyState = 0;
	networkState = 1;
	paused = true;
	seeking = false;
	currentTime = 0;
	src = '';
	plays = 0;
	loads = 0;
	unlocked = false;
	load() {
		this.loads++;
	}
	play() {
		this.plays++;
		if (!this.unlocked) return Promise.reject(Object.assign(new Error('no gesture'), { name: 'NotAllowedError' }));
		this.paused = false;
		return Promise.resolve();
	}
	pause() {
		this.paused = true;
	}
}

const node = () => ({ connect: (n: unknown) => n ?? node(), gain: { value: 0 }, fftSize: 0 });
const ctx = Object.assign(new EventTarget(), {
	state: 'suspended' as AudioContextState,
	currentTime: 0,
	destination: node(),
	createChannelSplitter: node,
	createChannelMerger: node,
	createGain: node,
	createAnalyser: node,
	createMediaElementSource: node
});
const clock = { context: () => ctx, songSec: () => 0, play() {}, pause() {}, stop() {}, hold() {} };

/** A playing song asked of a page whose context is `state`, with what the TV sent and showed. */
async function started(state: AudioContextState) {
	timers = [];
	ctx.state = state;
	const el = new FakeAudio();
	const sent: TelemetryFrame[] = [];
	const slow: boolean[] = [];
	const audio = createStageAudio(el as unknown as HTMLAudioElement, clock as never, {
		send: (f) => void sent.push(f),
		onSlow: (on) => void slow.push(on),
		onRun: () => {},
		onSeek: () => {},
		linkUp: () => true
	});
	await audio.update({
		turnId: 't-1',
		state: 'playing',
		positionSec: 0,
		positionAt: new Date(Date.now()).toISOString(),
		keyShift: 0,
		guideLevel: 0,
		audio: { stemsUrl: '/stems/a.m4a', guideUrl: null }
	} as never);
	await settle();
	return { el, sent, slow, audio };
}

test('a refused play() shows no Catching up, reloads nothing and fails nothing; it plays once the page unlocks', async () => {
	const { el, sent, slow, audio } = await started('suspended');
	expect(el.plays).toBe(1);

	// Nothing unlocks the page for 20 s (T-07's screen): the watchdog never ran.
	advance(20_000);
	expect(slow.filter(Boolean)).toEqual([]);
	expect(el.loads).toBe(0);
	expect(sent.filter((f) => f.status === 'failed')).toEqual([]);
	// A `stalled` from the idle fetch is no stall either.
	el.dispatchEvent(new Event('stalled'));
	advance(20_000);
	expect(slow.filter(Boolean)).toEqual([]);

	// A gesture unlocks the page and the context runs: the song is asked to play again, and plays.
	el.unlocked = true;
	ctx.state = 'running';
	ctx.dispatchEvent(new Event('statechange'));
	await settle();
	expect(el.plays).toBe(2);
	expect(el.paused).toBe(false);
	// Once is enough: a later state change asks nothing more.
	ctx.dispatchEvent(new Event('statechange'));
	expect(el.plays).toBe(2);
	audio.destroy();
});

test('#5352: a refused play() waiting for the unlock starts nothing once the room is in an intro (OK under T-03)', async () => {
	const { el, audio } = await started('suspended');
	await audio.update({
		turnId: 't-2',
		state: 'intro',
		positionSec: 0,
		positionAt: new Date(Date.now()).toISOString(),
		keyShift: 0,
		guideLevel: 0,
		audio: { stemsUrl: '/stems/b.m4a', guideUrl: null }
	} as never);
	const plays = el.plays;
	el.unlocked = true;
	ctx.state = 'running';
	ctx.dispatchEvent(new Event('statechange'));
	await settle();
	expect(el.plays).toBe(plays);
	expect(el.paused).toBe(true);
	audio.destroy();
});

test('refused with the context already running (a gesture per element): the watchdog still reloads and reports failed', async () => {
	const { el, sent, slow, audio } = await started('running');
	expect(el.plays).toBe(1);
	// No `statechange` will come: Catching up at 1 s, the reload (asking again) at 4 s, `failed` at 8 s.
	advance(1_000);
	expect(slow.at(-1)).toBe(true);
	advance(3_000);
	await settle();
	expect(el.loads).toBe(1);
	expect(el.plays).toBe(2);
	advance(4_000);
	expect(sent.filter((f) => f.status === 'failed')).toHaveLength(1);
	audio.destroy();
});
