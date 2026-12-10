import '../party/svelte-module';
import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';

// ENC-DS-120 (02 C16, 01 AR-25): S-01's banner timing and S-09's retry schedule.

const { ConnectionBannerTimer, SHOW_AFTER_MS, CONNECTED_MS, isTrouble, pillConnection } =
	await import('$lib/client/state/useConnectionBanner.svelte');
const { retryDelayMs, RetryLoop } = await import('$lib/client/state/useRetry.svelte');

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('S-01 banner timing (AR-25)', () => {
	test('shows after 3 s of trouble, then "Connected again" for 2 s on return', () => {
		const b = new ConnectionBannerTimer();
		b.set(true);
		jest.advanceTimersByTime(SHOW_AFTER_MS - 1);
		expect(b.showFor).toBe('none');
		jest.advanceTimersByTime(1);
		expect(b.showFor).toBe('offline');
		b.set(false);
		expect(b.showFor).toBe('back');
		jest.advanceTimersByTime(CONNECTED_MS - 1);
		expect(b.showFor).toBe('back');
		jest.advanceTimersByTime(1);
		expect(b.showFor).toBe('none');
		b.stop();
	});

	test('a blip shorter than 3 s shows nothing, not even "Connected again"', () => {
		const b = new ConnectionBannerTimer();
		b.set(true);
		jest.advanceTimersByTime(2_000);
		b.set(false);
		jest.runAllTimers();
		expect(b.showFor).toBe('none');
		b.stop();
	});

	test('S-01 §11 flapping: a new drop while "Connected again" shows goes straight back to Reconnecting…, no second 3 s', () => {
		const b = new ConnectionBannerTimer();
		b.set(true);
		jest.advanceTimersByTime(SHOW_AFTER_MS);
		b.set(false);
		expect(b.showFor).toBe('back');
		b.set(true);
		expect(b.showFor).toBe('offline');
		// The Connected hold it interrupted never fires.
		jest.advanceTimersByTime(CONNECTED_MS);
		expect(b.showFor).toBe('offline');
		b.stop();
	});

	test('01 §7.1 ?offline=1: held trouble shows at once', () => {
		const b = new ConnectionBannerTimer();
		b.set(true, true);
		expect(b.showFor).toBe('offline');
		b.stop();
	});

	test('connecting, reconnecting and offline are trouble; online and the terminal closes are not (#2265)', () => {
		expect((['connecting', 'reconnecting', 'offline'] as const).every(isTrouble)).toBe(true);
		expect((['online', 'left', 'full', 'expired'] as const).some(isTrouble)).toBe(false);
	});

	test('02 C1: the pill follows the banner: Reconnecting… while it shows, Connected while it holds', () => {
		expect([pillConnection('offline'), pillConnection('back'), pillConnection('none')]).toEqual([
			'reconnecting',
			'back',
			'online'
		]);
	});
});

describe('S-09 retry schedule (AR-25)', () => {
	test('0.5 s, 1 s, 2 s, 4 s, then every 8 s', () => {
		const mid = () => 0.5;
		expect([0, 1, 2, 3, 4, 5, 20].map((a) => retryDelayMs(a, mid))).toEqual([
			500, 1_000, 2_000, 4_000, 8_000, 8_000, 8_000
		]);
	});

	test('±20 % jitter at the extremes', () => {
		expect(retryDelayMs(0, () => 0)).toBe(400);
		expect(retryDelayMs(0, () => 1)).toBe(600);
		expect(retryDelayMs(9, () => 0)).toBe(6_400);
		expect(retryDelayMs(9, () => 1)).toBe(9_600);
	});
});

describe('S-09 retry loop: one try at a time', () => {
	/** A tryOnce whose calls each wait for the test to settle them. */
	function pending() {
		const settle: ((ok: boolean) => void)[] = [];
		return { settle, tryOnce: () => new Promise<boolean>((r) => settle.push(r)) };
	}
	const flush = () => new Promise<void>((r) => queueMicrotask(r)).then(() => Promise.resolve());

	test('an online or visible nudge during a try starts no second request', async () => {
		const p = pending();
		const loop = new RetryLoop(p.tryOnce);
		void loop.run();
		void loop.run();
		void loop.run();
		expect(p.settle).toHaveLength(1);
		p.settle[0]!(true);
		await flush();
		expect(loop.tries).toBe(1);
		jest.advanceTimersByTime(60_000);
		expect(p.settle).toHaveLength(1);
	});

	test('a nudge kept from a failed try retries at once, not after the back-off', async () => {
		const p = pending();
		const loop = new RetryLoop(p.tryOnce);
		void loop.run();
		void loop.run();
		p.settle[0]!(false);
		await flush();
		expect(p.settle).toHaveLength(2);
		p.settle[1]!(false);
		await flush();
		expect(p.settle).toHaveLength(2);
		jest.advanceTimersByTime(retryDelayMs(1, () => 1));
		expect(p.settle).toHaveLength(3);
		loop.stop();
	});

	test('stop during a try schedules nothing after it', async () => {
		const p = pending();
		const loop = new RetryLoop(p.tryOnce);
		void loop.run();
		loop.stop();
		p.settle[0]!(false);
		await flush();
		jest.advanceTimersByTime(60_000);
		expect(p.settle).toHaveLength(1);
	});
});
