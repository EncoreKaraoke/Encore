// G-06 §12 (D-49): the banned-song popup's state — the headline rotation, once per query, and where focus goes.
import '../party/svelte-module';
import { test, expect } from 'bun:test';
import { en } from '$lib/copy/en';

const { LAST_KEY, QueryShame, ShamePopup, nextPhrase } = await import('$lib/client/shame/shame.svelte');

const memory = () => {
	const m = new Map<string, string>();
	return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};
const focusable = () => {
	const el = {
		focused: 0,
		focus() {
			el.focused++;
		}
	};
	return el;
};

function popup(pool: string[] | null | (() => Promise<string[] | null>), random = () => 0) {
	const storage = memory();
	let fetches = 0;
	const at = focusable();
	const p = new ShamePopup({
		fetchPool: async () => (fetches++, typeof pool === 'function' ? pool() : pool),
		storage: () => storage,
		random,
		focused: () => at as unknown as HTMLElement
	});
	return { p, storage, at, fetches: () => fetches };
}

test('nextPhrase never repeats the last line shown; a pool of one repeats; an empty pool is null', () => {
	const pool = ['A', 'B', 'C'];
	for (let i = 0; i < 50; i++) expect(nextPhrase(pool, 'B', Math.random)).not.toBe('B');
	expect(nextPhrase(['Only'], 'Only')).toBe('Only');
	expect(nextPhrase([], null)).toBeNull();
});

test('G-06-AT-18: once per query; re-settling the same q does not reopen, another q then back does', () => {
	const s = new QueryShame();
	const banned = { banned: true as const, title: 'Sweet Caroline' };
	expect(s.settle('sweet caroline', banned)).toBe(true);
	expect(s.settle('sweet caroline', banned)).toBe(false);
	expect(s.settle('sweet caroline', banned)).toBe(false);
	expect(s.settle('sweet caroline live', undefined)).toBe(false);
	expect(s.settle('sweet caroline', banned)).toBe(true);
	expect(s.settle('caroline', { title: 'Caroline' })).toBe(false);
});

test('#3583: a settled partial query never opens it, and does not use up the whole one', () => {
	const s = new QueryShame();
	const banned = { banned: true as const, title: 'Sweet Caroline' };
	for (const q of ['s', 'sweet', 'sweet c', 'sweet carol']) expect(s.settle(q, banned)).toBe(false);
	expect(s.settle('sweet caroline', banned)).toBe(true);
	expect(s.settle('sweet caroline', banned)).toBe(false);
});

test('built in: its own headline, never the pool, never a fetch', async () => {
	const { p, fetches } = popup(['X']);
	await p.show({ shame: 'builtin', title: 'Sweet Caroline' });
	expect(p.open).toMatchObject({ shame: 'builtin', title: 'Sweet Caroline', headline: en.shame.builtin.headline });
	expect(fetches()).toBe(0);
});

test('no title known: the sentence names "That song", never a blank', async () => {
	const { p } = popup(['X']);
	await p.show({ shame: 'builtin', title: '' });
	expect(p.open?.title).toBe(en.shame.thatSong);
});

test('G-06-AT-17: custom: a pool line, fetched once a session, a different one each time, the last kept', async () => {
	const { p, storage, fetches } = popup(['One', 'Two'], () => 0);
	await p.show({ shame: 'custom', title: 'Wonderwall' });
	const first = p.open!.headline;
	expect(['One', 'Two']).toContain(first);
	expect(storage.m.get(LAST_KEY)).toBe(first);
	await p.close(false);
	await p.show({ shame: 'custom', title: 'Wonderwall' });
	expect(p.open!.headline).not.toBe(first);
	expect(storage.m.get(LAST_KEY)).toBe(p.open!.headline);
	expect(fetches()).toBe(1);
});

test('a failed pool fetch is the fallback headline, and the next popup tries again', async () => {
	let ok = false;
	const { p, fetches } = popup(async () => (ok ? ['Back'] : Promise.reject(new Error('offline'))));
	await p.show({ shame: 'custom', title: 'Wonderwall' });
	expect(p.open!.headline).toBe(en.shame.custom.fallback);
	await p.close(false);
	ok = true;
	await p.show({ shame: 'custom', title: 'Wonderwall' });
	expect(p.open!.headline).toBe('Back');
	expect(fetches()).toBe(2);
});

test('closing: Pick something else runs the search clear; Fine... or with no onPick, focus goes back', async () => {
	const { p, at } = popup(null);
	let picked = 0;
	await p.show({ shame: 'builtin', title: 'Sweet Caroline', onPick: () => picked++ });
	await p.close(true);
	expect(p.open).toBeNull();
	expect([picked, at.focused]).toEqual([1, 0]);
	await p.show({ shame: 'builtin', title: 'Sweet Caroline', onPick: () => picked++ });
	await p.close(false);
	expect([picked, at.focused]).toEqual([1, 1]);
	await p.show({ shame: 'builtin', title: 'Sweet Caroline' });
	await p.close(true);
	expect(at.focused).toBe(2);
	// Closing what is not open does nothing.
	await p.close(false);
	expect(at.focused).toBe(2);
});
