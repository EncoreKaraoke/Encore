// #3799 (the #3927 review): a failed lazy-screens import is tried again while a lazy screen is up, then reloads.
import { expect, test } from 'bun:test';
import { lazyLoader, retryLoad } from '$lib/tv/screens-retry';

const WAITS = [1, 1, 1];
/** A loader over an importer that rejects `fails` times, then resolves; counts the imports. */
function loader(fails: number) {
	const got = { imports: 0, module: null as string | null };
	const load = lazyLoader(
		() => (++got.imports <= fails ? Promise.reject(new Error('chunk gone')) : Promise.resolve('screens')),
		(m) => void (got.module = m)
	);
	return { got, load };
}
/** sessionStorage as far as the reload count goes. */
function storage() {
	const m = new Map<string, string>();
	return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
}
const until = async (done: () => boolean) => {
	for (let i = 0; i < 200 && !done(); i++) await Bun.sleep(1);
};

test('a failed import is tried again on the next call, and a loaded one is not imported twice', async () => {
	const { got, load } = loader(1);
	expect(await load()).toBe(false);
	expect(await load()).toBe(true);
	expect(await load()).toBe(true);
	expect(got).toEqual({ imports: 2, module: 'screens' });
});

test('fail, retry, success: the screens come in and nothing reloads', async () => {
	const { got, load } = loader(2);
	let reloads = 0;
	retryLoad({ load, online: () => true, reload: () => reloads++, waits: WAITS });
	await until(() => got.module !== null);
	expect(got).toEqual({ imports: 3, module: 'screens' });
	expect(reloads).toBe(0);
});

test('fail on every try: one reload, after the first try and one per wait', async () => {
	const { got, load } = loader(Infinity);
	let reloads = 0;
	retryLoad({ load, online: () => true, reload: () => reloads++, waits: WAITS, store: storage() });
	await until(() => reloads > 0);
	await Bun.sleep(10);
	expect(reloads).toBe(1);
	expect(got).toEqual({ imports: WAITS.length + 1, module: null });
});

test('the cap: after 2 reloads in five minutes it stays put and tries at the slow wait; later it may reload again', async () => {
	const store = storage();
	let clock = 1_000_000;
	let reloads = 0;
	// Each page load runs its own retry loop; the count lives in the store across them.
	const page = (spent = 1) => {
		const { got, load } = loader(Infinity);
		const reload = () => reloads++;
		const stop = retryLoad({ load, online: () => true, reload, waits: WAITS, spent, store, now: () => clock });
		return { got, stop };
	};
	for (const n of [1, 2]) {
		const { stop } = page();
		await until(() => reloads === n);
		stop();
		clock += 60_000;
	}
	// The third page load, 2 minutes after the first reload: no reload, but it keeps trying.
	const third = page();
	await until(() => third.got.imports > WAITS.length + 3);
	third.stop();
	expect(reloads).toBe(2);
	// Five minutes after the first reload, one of the two has aged out.
	clock += 4 * 60_000;
	const later = page();
	await until(() => reloads === 3);
	later.stop();
	expect(reloads).toBe(3);
});

test('the cap: no storage means no reload, only tries', async () => {
	const { got, load } = loader(Infinity);
	let reloads = 0;
	const broken = {
		getItem: () => {
			throw new Error('denied');
		},
		setItem: () => {}
	};
	const stop = retryLoad({ load, online: () => true, reload: () => reloads++, waits: WAITS, spent: 1, store: broken });
	await until(() => got.imports > WAITS.length + 2);
	stop();
	expect(reloads).toBe(0);
});

test('offline, it keeps trying at the last wait instead of reloading, and stops when told', async () => {
	const { got, load } = loader(Infinity);
	let reloads = 0;
	const stop = retryLoad({ load, online: () => false, reload: () => reloads++, waits: WAITS });
	await until(() => got.imports > WAITS.length + 2);
	stop();
	const at = got.imports;
	await Bun.sleep(10);
	expect(reloads).toBe(0);
	expect(got.imports).toBe(at);
});
