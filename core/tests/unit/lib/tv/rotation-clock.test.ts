// ENC-TVF-003 (TVS-25, TV-30, TV-43): the new TV's holds on fake timers, and the visibility wiring that stops them and
// the frame chain together.
import { describe, expect, test } from 'bun:test';
import { RotationClock, TV_HOLD_MS, type ClockTimers } from '$lib/tv/rotation-clock';
import { pauseWhileHidden } from '$lib/tv/lifecycle';

/** A fake setTimeout queue: `advance(ms)` runs every timer due by then, in deadline order. */
function fakeTimers() {
	let now = 1_000_000;
	let id = 0;
	const timers = new Map<number, { at: number; fn: () => void }>();
	const t: ClockTimers = {
		now: () => now,
		setTimeout: (fn, ms) => {
			timers.set(++id, { at: now + ms, fn });
			return id as unknown as ReturnType<typeof setTimeout>;
		},
		clearTimeout: (h) => void timers.delete(h as unknown as number)
	};
	const advance = (ms: number) => {
		const end = now + ms;
		for (;;) {
			const next = [...timers].filter(([, v]) => v.at <= end).sort((x, y) => x[1].at - y[1].at)[0];
			if (!next) break;
			timers.delete(next[0]);
			now = next[1].at;
			next[1].fn();
		}
		now = end;
	};
	return { t, advance, armed: () => timers.size, now: () => now };
}

describe('holds (TV-30)', () => {
	test('a 4 s code refresh and a 2 s flourish fire once, on time; a cancelled hold never fires', () => {
		const { t, advance } = fakeTimers();
		const clock = new RotationClock(t);
		const log: string[] = [];
		clock.hold(TV_HOLD_MS.codeRefresh, () => log.push('code'));
		clock.hold(TV_HOLD_MS.joinFlourish, () => log.push('joined'));
		const cancel = clock.hold(1_000, () => log.push('never'));
		cancel();
		advance(1_999);
		expect(log).toEqual([]);
		advance(2_001);
		expect(log).toEqual(['joined', 'code']);
		advance(60_000);
		expect(log).toEqual(['joined', 'code']);
		expect(clock.stats().holds).toBe(0);
	});

	test('a notice holds to its expiresAt (5 s from the server), and one already past fires on the next turn', () => {
		const { t, advance, now } = fakeTimers();
		const clock = new RotationClock(t);
		const log: string[] = [];
		clock.holdUntil(now() + 5_000, () => log.push('notice'));
		clock.holdUntil(now() - 1, () => log.push('late'));
		advance(0);
		expect(log).toEqual(['late']);
		advance(5_000);
		expect(log).toEqual(['late', 'notice']);
	});

	test("a deadline past setTimeout's ceiling waits for it, never firing early", () => {
		const { t, advance } = fakeTimers();
		const clock = new RotationClock(t);
		let fired = false;
		clock.hold(2 ** 31 + 10_000, () => (fired = true));
		advance(2 ** 31);
		expect(fired).toBe(false);
		advance(10_000);
		expect(fired).toBe(true);
	});
});

describe('hidden and visible (TV-43, TVS-34)', () => {
	test('paused, nothing is armed; resumed, holds land on their deadlines', () => {
		const { t, advance, armed } = fakeTimers();
		const clock = new RotationClock(t);
		const log: string[] = [];
		clock.hold(5_000, () => log.push('notice'));
		clock.hold(20_000, () => log.push('later'));
		advance(3_000);
		clock.pause();
		expect(armed()).toBe(0);
		clock.hold(1_000, () => log.push('while hidden'));
		advance(10_000);
		expect(log).toEqual([]);
		clock.resume();
		advance(0);
		expect(log).toEqual(['notice', 'while hidden']); // both deadlines passed while hidden
		advance(6_999);
		expect(log).toEqual(['notice', 'while hidden']);
		advance(1); // 20 s from the start
		expect(log).toEqual(['notice', 'while hidden', 'later']);
	});

	/** The page's parts, each logging what it is told. */
	function parts(hidden: boolean) {
		const listeners = new Map<string, () => void>();
		const target = {
			hidden,
			addEventListener: (k: string, fn: () => void) => void listeners.set(k, fn),
			removeEventListener: (k: string) => void listeners.delete(k)
		};
		const log: string[] = [];
		const o = {
			doc: target as never,
			win: target as never,
			loop: { start: () => log.push('start'), stop: () => log.push('stop') },
			clock: { pause: () => log.push('pause'), resume: () => log.push('resume') } as never,
			audio: { hidden: () => log.push('suspend'), shown: () => log.push('unsuspend') },
			resync: () => log.push('resync')
		};
		return { target, listeners, log, o };
	}

	test('TV-43: hidden and pagehide stop the loop, the clocks and the audio; visible and pageshow bring them back and resync', () => {
		const { target, listeners, log, o } = parts(false);
		const unwire = pauseWhileHidden(o);
		expect(log).toEqual([]);
		target.hidden = true;
		listeners.get('visibilitychange')!();
		expect(log).toEqual(['stop', 'pause', 'suspend']);
		target.hidden = false;
		listeners.get('visibilitychange')!();
		// TVS-34: back from hidden, the page asks for a snapshot.
		expect(log.slice(3)).toEqual(['start', 'resume', 'unsuspend', 'resync']);
		listeners.get('pagehide')!();
		listeners.get('pageshow')!();
		expect(log.slice(7)).toEqual(['stop', 'pause', 'suspend', 'start', 'resume', 'unsuspend', 'resync']);
		// A pageshow with no hide before it (a first show) asks for nothing.
		listeners.get('pageshow')!();
		expect(log.slice(14)).toEqual(['start', 'resume', 'unsuspend']);
		unwire();
		expect(listeners.size).toBe(0);
	});

	test('a page that loads hidden starts stopped', () => {
		const { log, o } = parts(true);
		pauseWhileHidden(o);
		expect(log).toEqual(['stop', 'pause', 'suspend']);
	});
});
