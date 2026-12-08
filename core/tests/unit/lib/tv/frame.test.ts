// ENC-TVF-003 (TV-29, TVS-25, TV-36): the new TV's one rAF chain, on a fake rAF that records every request, so "exactly
// one chain" is counted: never more than one frame requested at once, and none while nothing is registered.
import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { FRAME_USERS_MARK, frameStats, onFrame, sampleFrames, startLoop, stopLoop } from '$lib/tv/frame';

const g = globalThis as Record<string, unknown>;
const saved = {
	raf: g.requestAnimationFrame,
	caf: g.cancelAnimationFrame,
	st: g.setTimeout,
	ct: g.clearTimeout
};

let queue = new Map<number, (t: number) => void>();
/** #3921: the chain's sleeps, on the same fake clock as the frames. */
let timers = new Map<number, { at: number; fn: () => void }>();
/** How late every timer fires, ms: a busy TV's main thread runs them behind. */
let late = 0;
let nextId = 1;
let requests = 0;
let maxPending = 0;
let now = 0;

beforeEach(() => {
	queue = new Map();
	late = 0;
	requests = 0;
	maxPending = 0;
	now = 0;
	g.requestAnimationFrame = (cb: (t: number) => void) => {
		requests++;
		queue.set(nextId, cb);
		maxPending = Math.max(maxPending, queue.size);
		return nextId++;
	};
	g.cancelAnimationFrame = (id: number) => queue.delete(id);
	timers = new Map();
	g.setTimeout = (fn: () => void, ms = 0) => {
		timers.set(nextId, { at: now + ms + late, fn });
		return nextId++;
	};
	g.clearTimeout = (id: number) => timers.delete(id);
});

const offs: (() => void)[] = [];
const sub = (fn: (t: number) => void, opts?: Parameters<typeof onFrame>[1]) => {
	const off = onFrame(fn, opts);
	offs.push(off);
	return off;
};

afterEach(() => {
	offs.splice(0).forEach((off) => off());
	startLoop();
	expect(frameStats()).toEqual({ users: 0, scheduled: false });
});

afterAll(() => {
	g.requestAnimationFrame = saved.raf;
	g.cancelAnimationFrame = saved.caf;
	g.setTimeout = saved.st;
	g.clearTimeout = saved.ct;
});

/** Run `n` display frames `ms` apart, the way a browser would: each runs what was requested before it, a timer due by
 *  then included. */
function frames(n: number, ms = 1000 / 60, jitter = 0): void {
	for (let i = 0; i < n; i++) {
		now += ms + (i % 2 ? jitter : -jitter);
		for (const [id, t] of [...timers]) {
			if (t.at > now) continue;
			timers.delete(id);
			t.fn();
		}
		const due = [...queue.values()];
		queue.clear();
		for (const cb of due) cb(now);
	}
}

// First in the file, so nothing has registered yet: the mark is there from the module's load, at 0.
test('TV-36 (#3785): with nothing ever registered, the frame-users mark reads 0', () => {
	const marks = performance.getEntriesByName(FRAME_USERS_MARK, 'mark') as PerformanceMark[];
	expect(marks.map((m) => m.detail)).toEqual([0]);
});

describe('one chain', () => {
	test('many subscribers share one requestAnimationFrame chain: one request per frame, never two pending', () => {
		const calls = [0, 0, 0, 0, 0];
		calls.forEach((_, i) => sub(() => calls[i]!++));
		expect(requests).toBe(1);
		frames(60);
		expect(calls).toEqual([60, 60, 60, 60, 60]);
		expect(maxPending).toBe(1);
		expect(requests).toBe(61); // the first request, then one per frame run
		expect(frameStats()).toEqual({ users: 5, scheduled: true });
	});

	test('nothing registered schedules no frame at all; the last unsubscribe cancels the pending one', () => {
		frames(3);
		expect(requests).toBe(0);
		const a = sub(() => {});
		const b = sub(() => {});
		frames(2);
		a();
		expect(frameStats().scheduled).toBe(true);
		b();
		expect(queue.size).toBe(0);
		expect(frameStats()).toEqual({ users: 0, scheduled: false });
		frames(5);
		expect(requests).toBe(3);
	});

	test('the callback gets the frame time; an unsubscribed callback is not called again, even later in that frame', () => {
		const seen: number[] = [];
		let offB = () => {};
		sub(() => offB());
		offB = sub((t) => seen.push(t));
		frames(3);
		expect(seen).toEqual([]);
		sub((t) => seen.push(t));
		frames(1);
		expect(seen).toEqual([now]);
	});

	test('a throwing callback neither breaks the chain nor the others, and is logged', () => {
		let ok = 0;
		sub(() => {
			throw new Error('bad');
		});
		sub(() => ok++);
		const logged = spyOn(console, 'error').mockImplementation(() => {});
		let errors: number;
		try {
			frames(3);
			errors = logged.mock.calls.length;
		} finally {
			logged.mockRestore();
		}
		expect(errors).toBe(3);
		expect(ok).toBe(3);
		expect(frameStats().scheduled).toBe(true);
	});
});

describe('fps', () => {
	test('lower fps are throttled off the one chain: 60, 30, 10 and 1 over 10 s of 60 Hz frames', () => {
		const n = { all: 0, f30: 0, f10: 0, f1: 0 };
		sub(() => n.all++);
		sub(() => n.f30++, { fps: 30 });
		sub(() => n.f10++, { fps: 10 });
		sub(() => n.f1++, { fps: 1 });
		frames(600, 1000 / 60, 1);
		expect(n.all).toBe(600);
		expect(n.f30).toBe(300);
		expect(n.f10).toBe(100);
		expect(n.f1).toBe(10);
		expect(maxPending).toBe(1);
	});

	test('30 fps stays at most 30 on a 120 Hz screen (TVS-34a: ≤ 305 draws in 10 s)', () => {
		let draws = 0;
		sub(() => draws++, { fps: 30 });
		frames(1200, 1000 / 120, 0.5);
		expect(draws).toBeGreaterThanOrEqual(295);
		expect(draws).toBeLessThanOrEqual(305);
	});

	test('#3921: with every user capped, the chain sleeps between calls instead of asking for every frame', () => {
		const n = { f10: 0, f1: 0 };
		sub(() => n.f10++, { fps: 10 });
		sub(() => n.f1++, { fps: 1 });
		frames(600, 1000 / 60, 1);
		expect(n.f10).toBe(100);
		expect(n.f1).toBe(10);
		// At most two frames per call, the early one and the due one (held T-04's 60 a second were ~6 per call), never two
		// pending at once.
		expect(requests).toBeLessThanOrEqual(220);
		expect(maxPending).toBe(1);
		expect(frameStats()).toEqual({ users: 2, scheduled: true });
	});

	test('#3921: with the sleep timers firing 5 ms late, the capped users still get their whole rate', () => {
		late = 5;
		const n = { f10: 0, f1: 0 };
		sub(() => n.f10++, { fps: 10 });
		sub(() => n.f1++, { fps: 1 });
		frames(600, 1000 / 60, 1);
		// Woken at the due time, a late timer's frame was the next one and every call slipped a frame (87 in 10 s).
		expect(n.f10).toBe(100);
		expect(n.f1).toBe(10);
		expect(maxPending).toBe(1);
	});

	test('#3921: a user joining a sleep runs on the next frame, and one that runs every frame ends the sleeping', () => {
		sub(() => {}, { fps: 10 });
		frames(2);
		expect(queue.size).toBe(0);
		expect(timers.size).toBe(1);
		let every = 0;
		sub(() => every++);
		expect(timers.size).toBe(0);
		frames(30);
		expect(every).toBe(30);
		expect(timers.size).toBe(0);
	});

	test('#3921: stopLoop ends a sleep; startLoop resumes on the next frame', () => {
		let calls = 0;
		sub(() => calls++, { fps: 10 });
		frames(1);
		expect(timers.size).toBe(1);
		stopLoop();
		expect(timers.size).toBe(0);
		expect(frameStats()).toEqual({ users: 1, scheduled: false });
		frames(60);
		expect(calls).toBe(1);
		startLoop();
		frames(1);
		expect(calls).toBe(2);
	});

	test('once runs on the next frame only, then leaves the registry', () => {
		let fits = 0;
		onFrame(() => fits++, { once: true });
		expect(frameStats().users).toBe(1);
		frames(5);
		expect(fits).toBe(1);
		expect(frameStats()).toEqual({ users: 0, scheduled: false });
		expect(requests).toBe(1);
	});
});

describe('the frame-users mark (TV-36, #3785)', () => {
	const marks = () => performance.getEntriesByName(FRAME_USERS_MARK, 'mark') as PerformanceMark[];

	test('each change in the count is marked, its detail the count, and only the newest is kept', () => {
		const offA = sub(() => {});
		expect(marks().map((m) => m.detail)).toEqual([1]);
		sub(() => {}, { once: true });
		expect(marks().map((m) => m.detail)).toEqual([2]);
		frames(1);
		expect(marks().map((m) => m.detail)).toEqual([1]);
		offA();
		expect(marks().map((m) => m.detail)).toEqual([0]);
	});

	test('a second unsubscribe, which changes nothing, marks nothing new', () => {
		const off = sub(() => {});
		off();
		const zero = marks()[0]!;
		expect(zero.detail).toBe(0);
		off();
		expect(marks()).toEqual([zero]);
	});
});

describe('stopLoop / startLoop (TV-43)', () => {
	test('stopped, no frame is requested and none runs, registered or newly registering; started, the chain resumes', () => {
		let calls = 0;
		sub(() => calls++);
		frames(2);
		stopLoop();
		expect(queue.size).toBe(0);
		sub(() => calls++);
		frames(10);
		expect(calls).toBe(2);
		expect(frameStats()).toEqual({ users: 2, scheduled: false });
		startLoop();
		frames(1);
		expect(calls).toBe(4);
		expect(maxPending).toBe(1);
	});

	test('startLoop with nothing registered requests nothing', () => {
		stopLoop();
		startLoop();
		expect(requests).toBe(0);
	});
});

describe('sampleFrames (D-48, TV-66)', () => {
	test("the guard reads the one chain's frame times: no frame user, never a second chain, nothing across a stop", () => {
		const seen: number[] = [];
		// The guard reads the wall clock (a backdated rAF timestamp would under-read a long frame): here, the fake one.
		const wall = spyOn(performance, 'now').mockImplementation(() => now);
		try {
			sampleFrames((_at, ms) => seen.push(Math.round(ms)));
			sub(() => {});
			frames(3, 20);
			// The first tick of a run has no frame before it; then each frame's time.
			expect(seen).toEqual([20, 20]);
			expect(frameStats().users).toBe(1);
			expect(maxPending).toBe(1);
			// A hidden page's gap is no frame time.
			stopLoop();
			now += 5_000;
			startLoop();
			frames(2, 16);
			expect(seen).toEqual([20, 20, 16]);
		} finally {
			sampleFrames(null);
			wall.mockRestore();
		}
	});

	test('the ruling on #3062: with nothing registered, the guard keeps the one chain running, as no frame user', () => {
		const seen: number[] = [];
		const wall = spyOn(performance, 'now').mockImplementation(() => now);
		try {
			// No callback at all (T-09: 0 rAF users), an extra on: the chain runs and every frame is sampled.
			sampleFrames((_at, ms) => seen.push(Math.round(ms)));
			expect(frameStats()).toEqual({ users: 0, scheduled: true });
			frames(3, 20);
			expect(seen).toEqual([20, 20]);
			// A callback joining and leaving shares that chain and doesn't stop it.
			const off = sub(() => {});
			frames(1, 20);
			off();
			expect(frameStats()).toEqual({ users: 0, scheduled: true });
			expect(maxPending).toBe(1);
			frames(1, 20);
			expect(seen).toEqual([20, 20, 20, 20]);
			// Extras off again: the chain stops at once, nothing registered.
			sampleFrames(null);
			expect(frameStats()).toEqual({ users: 0, scheduled: false });
			const before = requests;
			frames(3);
			expect(requests).toBe(before);
		} finally {
			sampleFrames(null);
			wall.mockRestore();
		}
	});
});
