import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
	DEVICE_KEY,
	applyPrefs,
	readDevice,
	readPrefs,
	savePrefs,
	writeDevice
} from '../../../../src/lib/design/prefs';

// AR-17b, AR-43, AR-44: the enc-device record and the two attributes it drives on <html> (G-35).
function fakeStore(init?: string) {
	const m = new Map<string, string>(init === undefined ? [] : [[DEVICE_KEY, init]]);
	return {
		m,
		getItem: (k: string) => m.get(k) ?? null,
		setItem: (k: string, v: string) => void m.set(k, v),
		removeItem: (k: string) => void m.delete(k)
	};
}
function fakeRoot() {
	const attrs = new Map<string, string>();
	return {
		attrs,
		setAttribute: (k: string, v: string) => void attrs.set(k, v),
		removeAttribute: (k: string) => void attrs.delete(k)
	};
}

describe('device prefs', () => {
	test('Reduce motion sets html[data-motion=reduce] and survives a reload', () => {
		const store = fakeStore();
		const root = fakeRoot();
		savePrefs(store, root, { textSize: 100, reduceMotion: true });
		expect(root.attrs.get('data-motion')).toBe('reduce');
		expect(JSON.parse(store.m.get(DEVICE_KEY)!)).toEqual({ textSize: 100, reduceMotion: true, v: 1 });

		const reloaded = fakeRoot();
		applyPrefs(reloaded, readPrefs(store));
		expect(reloaded.attrs.get('data-motion')).toBe('reduce');
		expect(reloaded.attrs.has('data-text')).toBe(false);
	});

	test('Bigger text sets data-text="130"; turning both off removes the attributes', () => {
		const root = fakeRoot();
		applyPrefs(root, { textSize: 130, reduceMotion: true });
		expect(root.attrs.get('data-text')).toBe('130');
		applyPrefs(root, { textSize: 100, reduceMotion: false });
		expect(root.attrs.size).toBe(0);
	});

	test('writes merge into the shared record, so client-only fields stay', () => {
		const store = fakeStore();
		writeDevice(store, { buzz: false, seenHints: ['pill-hint'] });
		savePrefs(store, fakeRoot(), { textSize: 130, reduceMotion: false });
		expect(readDevice(store)).toEqual({
			buzz: false,
			seenHints: ['pill-hint'],
			textSize: 130,
			reduceMotion: false,
			v: 1
		});
	});

	test('another version or broken JSON falls back to the defaults, and the old key is removed', () => {
		for (const raw of ['{"v":0,"reduceMotion":true}', 'not json']) {
			const store = fakeStore(raw);
			expect(readPrefs(store)).toEqual({ textSize: 100, reduceMotion: false });
			if (raw.startsWith('{')) expect(store.m.has(DEVICE_KEY)).toBe(false);
		}
	});

	test('a throwing localStorage (private mode) keeps the defaults and does not throw', () => {
		const boom = () => {
			throw new Error('denied');
		};
		const store = { getItem: boom, setItem: boom, removeItem: boom };
		expect(readPrefs(store)).toEqual({ textSize: 100, reduceMotion: false });
		expect(() => savePrefs(store, fakeRoot(), { textSize: 130, reduceMotion: true })).not.toThrow();
	});

	test("app.html's pre-paint script reads the same key, version and values (AR-44)", () => {
		const html = readFileSync(resolve(import.meta.dir, '../../../../src/app.html'), 'utf8');
		expect(html).toContain(`localStorage.getItem('${DEVICE_KEY}')`);
		expect(html).toContain('d.v === 1 && d.textSize === 130');
		expect(html).toContain("setAttribute('data-motion', 'reduce')");
	});
});
