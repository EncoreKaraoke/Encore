import { expect, test } from 'bun:test';
import { tvScreenId } from '$lib/tv/screen-id';
import { readTvScreen } from '$lib/server/rooms/tv-seat';

function memory(): Storage {
	const m = new Map<string, string>();
	return {
		getItem: (k) => m.get(k) ?? null,
		setItem: (k, v) => void m.set(k, v),
		removeItem: (k) => void m.delete(k),
		clear: () => m.clear(),
		key: () => null,
		get length() {
			return m.size;
		}
	};
}

test('a page mints one id core accepts, and keeps it across reloads', () => {
	const store = memory();
	const id = tvScreenId(store);
	expect(readTvScreen(id)).toBe(id);
	expect(tvScreenId(store)).toBe(id);
	expect(tvScreenId(memory())).not.toBe(id);
});

test('a garbled kept id is replaced; storage that throws gives no id', () => {
	const store = memory();
	store.setItem('encore:tv:screen', 'not-an-id');
	expect(readTvScreen(tvScreenId(store))).toBeDefined();
	const broken = {
		...memory(),
		getItem: () => {
			throw new Error('denied');
		}
	} as Storage;
	expect(tvScreenId(broken)).toBe('');
});
