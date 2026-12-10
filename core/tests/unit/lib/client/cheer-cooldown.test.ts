import '../party/svelte-module';
import { afterEach, beforeEach, expect, jest, test } from 'bun:test';
import { cheer } from '$lib/design/tokens';

// ENC-DS-114 (02 C10): after motion.cheer.cooldown-taps taps within 3 s the cheer rests on "Nice!" for 2 s and sends
// nothing; taps spread wider than 3 s never rest it.

const { CheerCooldown, cheerRefusal } = await import('$lib/client/cheer/useCheerCooldown.svelte');

test("#4972 (G-27 §5, §7): a refused cheer says nothing; the server's cooldown rests this phone's button", () => {
	const c = new CheerCooldown();
	for (const code of ['stale', 'forbidden', 'rate_limited']) {
		expect(cheerRefusal(code, c)).toBeNull();
		expect(c.resting).toBe(false);
	}
	expect(cheerRefusal('cooldown', c)).toBeNull();
	expect(c.resting).toBe(true);
	expect(c.tap(0)).toBe(false);
	jest.advanceTimersByTime(2_000);
	expect(c.resting).toBe(false);
	c.stop();
});

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test(`${cheer['cooldown-taps']} taps within 3 s send, then it rests for 2 s and sends nothing`, () => {
	const c = new CheerCooldown();
	const sent = Array.from({ length: cheer['cooldown-taps'] }, (_, i) => c.tap(1_000 + i * 100));
	expect(sent.every(Boolean)).toBe(true);
	expect(c.resting).toBe(true);
	expect(c.tap(1_600)).toBe(false);
	jest.advanceTimersByTime(1_999);
	expect(c.resting).toBe(true);
	jest.advanceTimersByTime(1);
	expect(c.resting).toBe(false);
	expect(c.tap(4_000)).toBe(true);
	c.stop();
});

test('taps more than 3 s apart never rest it', () => {
	const c = new CheerCooldown();
	for (let i = 0; i < 10; i++) expect(c.tap(i * 800)).toBe(true);
	expect(c.resting).toBe(false);
	c.stop();
});
