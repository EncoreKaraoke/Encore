// ENC-NGSH-003 (AT-SH-05): the You're up banner shows a turn for at most 5 s; a new turn starts its own 5 s, and a tap
// takes it down at once.
import { expect, test } from 'bun:test';
import { createUpBanner, UP_BANNER_MS } from '$lib/client/turn/up-banner';

function clock() {
	let next = 0;
	const due = new Map<number, { at: number; run: () => void }>();
	let now = 0;
	return {
		after: (ms: number, run: () => void) => {
			due.set(++next, { at: now + ms, run });
			return next;
		},
		cancel: (id: unknown) => void due.delete(id as number),
		advance(ms: number) {
			now += ms;
			for (const [id, d] of [...due])
				if (d.at <= now) {
					due.delete(id);
					d.run();
				}
		},
		pending: () => due.size
	};
}

function banner() {
	const c = clock();
	const seen: (string | null)[] = [];
	return { b: createUpBanner((id) => seen.push(id), c), c, seen, last: () => seen.at(-1) };
}

test('AT-SH-05: shown for 5 s, then gone', () => {
	const { b, c, last } = banner();
	b.show('t1');
	expect(last()).toBe('t1');
	c.advance(UP_BANNER_MS - 1);
	expect(last()).toBe('t1');
	c.advance(1);
	expect(last()).toBeNull();
	expect(c.pending()).toBe(0);
});

test("a new turn's banner gives the new turn its own 5 s", () => {
	const { b, c, last } = banner();
	b.show('t1');
	c.advance(3000);
	b.show('t2');
	expect(last()).toBe('t2');
	c.advance(3000);
	expect(last()).toBe('t2');
	c.advance(2000);
	expect(last()).toBeNull();
	expect(c.pending()).toBe(0);
});

test('a tap hides it at once, and the old timer does nothing later', () => {
	const { b, c, seen, last } = banner();
	b.show('t1');
	b.hide();
	expect(last()).toBeNull();
	expect(c.pending()).toBe(0);
	c.advance(UP_BANNER_MS);
	expect(seen).toEqual(['t1', null]);
});
