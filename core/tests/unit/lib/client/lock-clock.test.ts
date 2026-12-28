// C-24 §7 (#5127): the page plate and the Locked sheet read one 15 s clock, so their minutes never differ.
import '../party/svelte-module';
import { expect, mock, test } from 'bun:test';

// locked.svelte also holds the locked-tap toast; stub it so svelte-sonner (and runed) never load here.
void mock.module('$lib/components/enc/toast/toast', () => ({ toast: { info() {}, action() {}, fail() {} } }));
const { holdLockClock, lockClock } = await import('$lib/client/host/locked.svelte');

test('two holders share one clock: the second reads it fresh for both, and it stops only when both let go', () => {
	let now = 1000;
	const releaseA = holdLockClock(() => now);
	expect(lockClock.now).toBe(1000);
	now = 2000;
	const releaseB = holdLockClock(() => now);
	expect(lockClock.now).toBe(2000);
	releaseA();
	releaseB();
	now = 3000;
	expect(lockClock.now).toBe(2000);
});
