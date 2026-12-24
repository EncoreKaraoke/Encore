// ENC-TVF-004 (04 §5; TV-32, TV-33, TV-34, TV-45): the TV's audio clock against a fake AudioContext, wake lock and
// timer, so every rule is driven, not read.
import { expect, test } from 'bun:test';
import { createClock, PAUSE_RELEASE_MS, type ClockDeps } from '$lib/tv/clock';

function world(latency = { baseLatency: 0.01, outputLatency: 0.04 }) {
	const made: AudioContextOptions[] = [];
	const fake = () => ({
		currentTime: 0,
		state: 'running' as AudioContextState,
		resume: async () => {},
		suspend: async () => {},
		...latency
	});
	// The first context is this one; one made again after a close is a fresh one, its time starting at 0.
	const ctx = fake();
	const later: ReturnType<typeof fake>[] = [];
	let held = 0;
	let releases = 0;
	const timers: { fn: () => void; ms: number }[] = [];
	const deps: ClockDeps = {
		newContext: (o) => {
			made.push(o);
			if (made.length === 1) return ctx;
			later.push(fake());
			return later.at(-1)!;
		},
		awake: () => {
			held++;
			return () => void releases++;
		},
		setTimeout: (fn, ms) => timers.push({ fn, ms }) - 1,
		clearTimeout: (id) => void (timers[id as number] = { fn: () => {}, ms: -1 })
	};
	const fire = () => timers.splice(0).forEach((t) => t.ms >= 0 && t.fn());
	return { clock: createClock(deps), ctx, later, made, fire, lock: () => ({ held, releases }) };
}

test('TV-32: three songs in a row share one AudioContext, made with playback latency', () => {
	const { clock, made } = world();
	for (const _ of [1, 2, 3]) {
		clock.play(0);
		clock.stop();
	}
	clock.context();
	expect(made).toEqual([{ latencyHint: 'playback' }]);
});

test('#6086: a stopped song holds where it stopped, not at 0; the next song starts from its own play', () => {
	const { clock, ctx } = world({ baseLatency: 0, outputLatency: 0 });
	clock.play(40);
	ctx.currentTime = 20;
	clock.stop();
	ctx.currentTime = 25;
	expect([clock.playing, clock.songSec()]).toEqual([false, 60]);
	clock.play(0);
	expect(clock.songSec()).toBe(0);
});

test('TV-32: a context someone closed is made again; a suspended one is resumed, not replaced', () => {
	const { clock, ctx, made } = world();
	let resumed = 0;
	ctx.resume = async () => void resumed++;
	clock.play(0);
	ctx.state = 'suspended';
	clock.play(0);
	expect([made.length, resumed]).toEqual([1, 1]);
	ctx.state = 'closed';
	clock.play(0);
	expect(made).toHaveLength(2);
});

test('TV-33: the clock is the heard time, less output and base latency, from where the song started', () => {
	const { clock, ctx } = world({ baseLatency: 0.01, outputLatency: 0.04 });
	ctx.currentTime = 10;
	clock.play(30);
	expect(clock.songSec()).toBe(30);
	// Not heard yet: the first 50 ms are still on their way to the speakers, so the clock holds.
	ctx.currentTime = 10.03;
	expect(clock.songSec()).toBe(30);
	// 2.5 s on, the room has heard 2.45 s of it.
	ctx.currentTime = 12.5;
	expect(clock.songSec()).toBeCloseTo(32.45, 6);
	// With no outputLatency (Safari) the base latency alone comes off.
	const safari = world({ baseLatency: 0.02, outputLatency: undefined as unknown as number });
	safari.ctx.currentTime = 1;
	safari.clock.play(0);
	safari.ctx.currentTime = 3;
	expect(safari.clock.songSec()).toBeCloseTo(1.98, 6);
});

test('TV-32: a context closed mid-song and made again carries the song on from where it was', () => {
	const { clock, ctx, later, made } = world({ baseLatency: 0.01, outputLatency: 0.04 });
	ctx.currentTime = 100;
	clock.play(10);
	ctx.currentTime = 130;
	ctx.state = 'closed';
	// A UI sound asks for the context (TV-35): a new one, whose time starts at 0. The song was heard to 39.95.
	clock.context();
	expect(made).toHaveLength(2);
	expect(clock.songSec()).toBeCloseTo(39.95, 6);
	// It goes on from there on the new context's time, the output delay behind it again.
	later[0]!.currentTime = 5;
	expect(clock.songSec()).toBeCloseTo(39.95 + 5 - 0.05, 6);
});

test('a pause holds the clock; play() goes on from there; sync() jumps only on a real jump or a restart to 0', () => {
	const { clock, ctx } = world();
	ctx.currentTime = 0;
	clock.play(0);
	ctx.currentTime = 20;
	clock.pause();
	const held = clock.songSec();
	ctx.currentTime = 50;
	expect(clock.songSec()).toBe(held);
	expect(held).toBeCloseTo(19.95, 6);
	clock.play();
	ctx.currentTime = 52;
	expect(clock.songSec()).toBeCloseTo(held + 2 - 0.05, 6);
	// Telemetry close to the clock is not a jump; 1.5 s off is.
	expect(clock.sync(clock.songSec() + 0.5)).toBe(false);
	expect(clock.sync(90)).toBe(true);
	expect(clock.songSec()).toBe(90);
	expect(clock.sync(0)).toBe(true);
	expect(clock.songSec()).toBe(0);
});

test('hold(): a song replacing one still playing stands at its playhead until the room hears it, awake', () => {
	const { clock, ctx, fire, lock } = world();
	ctx.currentTime = 0;
	clock.play(0);
	ctx.currentTime = 120;
	// A skip straight to the next turn: the new song loads at 0 while the old one was running.
	clock.hold(0);
	ctx.currentTime = 120.4;
	expect(clock.songSec()).toBe(0);
	expect(clock.playing).toBe(false);
	// Mid-song with no sound yet: it holds at the room's place, never runs off it.
	clock.hold(225);
	ctx.currentTime = 121;
	expect(clock.songSec()).toBe(225);
	// No sleep timer: the stage is up, so the screen keeps its lock.
	fire();
	expect(lock()).toEqual({ held: 1, releases: 0 });
	// Played: it runs from there, the output delay behind (TV-33).
	clock.play(225);
	ctx.currentTime = 123;
	expect(clock.songSec()).toBeCloseTo(225 + 2 - 0.05, 6);
});

test('TV-45: the screen stays awake while a song plays, sleeps a minute into a pause, and at once when it ends', () => {
	const { clock, fire, lock } = world();
	clock.play(0);
	clock.play(5);
	expect(lock()).toEqual({ held: 1, releases: 0 });
	clock.pause();
	clock.play();
	// Back within the minute: the release never ran, and no second lock was taken.
	fire();
	expect(lock()).toEqual({ held: 1, releases: 0 });
	clock.pause();
	fire();
	expect(lock()).toEqual({ held: 1, releases: 1 });
	clock.play();
	clock.stop();
	expect(lock()).toEqual({ held: 2, releases: 2 });
	expect(PAUSE_RELEASE_MS).toBe(60_000);
});

test('TV-43, #3585: hidden lets the lock go and keeps a playing song running; between songs it suspends, and shown resumes', () => {
	const { clock, ctx, fire, lock } = world();
	const calls: string[] = [];
	ctx.suspend = async () => {
		calls.push('suspend');
		ctx.state = 'suspended';
	};
	ctx.resume = async () => {
		calls.push('resume');
		ctx.state = 'running';
	};
	// Before any song there is no context to suspend, and nothing is made for it.
	const { clock: fresh, made } = world();
	fresh.hidden();
	fresh.shown();
	expect(made).toEqual([]);

	// Mid-song the song plays on through the context: nothing suspends, and the song clock keeps running.
	clock.play(30);
	clock.hidden();
	expect(calls).toEqual([]);
	expect(ctx.state).toBe('running');
	expect(lock()).toEqual({ held: 1, releases: 1 });
	clock.shown();
	expect(calls).toEqual([]);
	expect(lock()).toEqual({ held: 2, releases: 1 });
	// Paused, nothing plays: a hide suspends, and shown resumes. A pause's pending release never runs over a hide;
	// between songs, shown takes no lock.
	clock.pause();
	clock.hidden();
	expect(calls).toEqual(['suspend']);
	fire();
	clock.stop();
	clock.shown();
	expect(calls).toEqual(['suspend', 'resume']);
	expect(lock()).toEqual({ held: 2, releases: 2 });
});

test('#3585: a song that ends or pauses while hidden lets the context sleep then; a song after resumes it', () => {
	for (const end of ['stop', 'pause'] as const) {
		const { clock, ctx } = world();
		const calls: string[] = [];
		ctx.suspend = async () => {
			calls.push('suspend');
			ctx.state = 'suspended';
		};
		ctx.resume = async () => {
			calls.push('resume');
			ctx.state = 'running';
		};
		clock.play(30);
		clock.hidden();
		expect(calls).toEqual([]);
		clock[end]();
		expect(calls, end).toEqual(['suspend']);
		// The next song, still hidden, wakes it: the room hears it.
		clock.play(0);
		expect(calls.at(-1), end).toBe('resume');
		expect(ctx.state).toBe('running');
		// Shown, nothing more is needed; hold (a song loading) never suspends.
		clock.shown();
		clock.hidden();
		clock.hold(5);
		expect(
			calls.filter((c) => c === 'suspend'),
			end
		).toHaveLength(1);
	}
});

test('#3585: a play that lands while a hide-time suspend is still on its way resumes after it', () => {
	const { clock, ctx } = world();
	const calls: string[] = [];
	// A suspend that has not landed yet: the state still reads `running`.
	ctx.suspend = () => {
		calls.push('suspend');
		return new Promise<void>(() => {});
	};
	ctx.resume = async () => {
		calls.push('resume');
		ctx.state = 'running';
	};
	clock.play(0);
	clock.stop();
	clock.hidden();
	expect(calls).toEqual(['suspend']);
	clock.play(0);
	expect(calls).toEqual(['suspend', 'resume']);
});

test('TV-34: a new key shows at once, before any audio follows', () => {
	const { clock } = world();
	clock.setKey(-2);
	expect(clock.key).toBe(-2);
});

test('#2546: while the key shifts, the clock is the shifter delay behind too, and back at key 0 it is not', () => {
	const { clock, ctx } = world({ baseLatency: 0.01, outputLatency: 0.04 });
	ctx.currentTime = 10;
	clock.play(30);
	ctx.currentTime = 12.5;
	expect(clock.songSec()).toBeCloseTo(32.45, 6);
	clock.shifted(0.031);
	expect(clock.songSec()).toBeCloseTo(32.419, 6);
	clock.shifted(0);
	expect(clock.songSec()).toBeCloseTo(32.45, 6);
	clock.shifted(Number.NaN);
	expect(clock.songSec()).toBeCloseTo(32.45, 6);
});
