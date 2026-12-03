import { afterEach, expect, test } from 'bun:test';
import { RoomLink } from '$lib/stores/room';
import { cleanup, NETWORK_DOWN, restore, stub } from './room-connect-harness';

afterEach(cleanup);

/** An EventTarget that counts the wake listeners the retry sleep adds and removes. */
class CountingTarget extends EventTarget {
	live = 0;
	peak = 0;
	override addEventListener(
		t: string,
		l: EventListenerOrEventListenerObject | null,
		o?: AddEventListenerOptions
	): void {
		if (t === 'online' || t === 'visibilitychange') this.peak = Math.max(this.peak, ++this.live);
		super.addEventListener(t, l, o);
	}
	override removeEventListener(
		t: string,
		l: EventListenerOrEventListenerObject | null,
		o?: EventListenerOptions
	): void {
		if (t === 'online' || t === 'visibilitychange') this.live--;
		super.removeEventListener(t, l, o);
	}
}

test('a long outage holds at most one wake listener each, and none once closed', async () => {
	// A retry sleep that forgot to remove its listener left one per retry.
	const win = new CountingTarget();
	const doc = Object.assign(new CountingTarget(), { visibilityState: 'visible' });
	stub('window', win);
	stub('document', doc);
	stub('location', { protocol: 'http:', host: '127.0.0.1:1' });
	stub('fetch', () => NETWORK_DOWN());
	const link = new RoomLink();
	restore.push(() => link.close());
	void link.connect();
	await Bun.sleep(6000);
	expect(win.peak, 'online listeners piled up across retries').toBe(1);
	expect(doc.peak, 'visibilitychange listeners piled up across retries').toBe(1);
	link.close();
	await Bun.sleep(1700); // the sleep in flight wakes on its own timer
	expect(win.live).toBe(0);
	expect(doc.live).toBe(0);
}, 15_000);
