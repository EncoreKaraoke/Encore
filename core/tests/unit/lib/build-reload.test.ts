// #4133: a page on an older build moves to core's at a quiet moment, within #3927's reload cap.
import { expect, test } from 'bun:test';
import { mayReload, onceCap } from '$lib/reload-cap';
import { phoneBusy } from '$lib/client/shell/phone-busy';

function storage() {
	const m = new Map<string, string>();
	return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}

test('the cap allows two reloads in five minutes, one count for lazy screens and builds; no storage, none', () => {
	const s = storage();
	expect([mayReload(s, 0), mayReload(s, 1_000), mayReload(s, 2_000)]).toEqual([true, true, false]);
	// Five minutes on, the first has aged out: one more, then spent again.
	expect([mayReload(s, 5 * 60_000), mayReload(s, 5 * 60_000 + 500)]).toEqual([true, false]);
	// The lazy screens' key: their reloads and a build's share one count.
	expect(s.getItem('encore:tv-lazy-reloads')).toBe(JSON.stringify([1_000, 5 * 60_000]));
	expect(mayReload(undefined, 0)).toBe(false);
	const broken = { getItem: () => 'not json', setItem: () => {} };
	expect(mayReload(broken, 0)).toBe(false);
});

test('#4151 review: once the cap refuses a build reload, it refuses for the page’s life, window or not', () => {
	const s = storage();
	let now = 0;
	const cap = onceCap(() => mayReload(s, now));
	expect([cap(), cap(), cap()]).toEqual([true, true, false]);
	now = 10 * 60_000;
	expect(mayReload(s, now), 'the window has passed').toBe(true);
	expect(cap()).toBe(false);
});

test('a phone is busy with a sheet up, a held confirm, or a field in focus; idle otherwise', () => {
	const el = (tagName: string, isContentEditable = false) => ({ tagName, isContentEditable }) as unknown as Element;
	expect(phoneBusy({}, false, null)).toBe(false);
	expect(phoneBusy({}, false, el('BUTTON'))).toBe(false);
	expect(phoneBusy({ sheet: 'song' }, false, null)).toBe(true);
	expect(phoneBusy({}, true, null)).toBe(true);
	for (const tag of ['INPUT', 'TEXTAREA', 'SELECT']) expect(phoneBusy({}, false, el(tag)), tag).toBe(true);
	expect(phoneBusy({}, false, el('DIV', true))).toBe(true);
});
