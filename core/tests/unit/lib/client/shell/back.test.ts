// #4917: Back goes back only past the tab's fresh entry into the app (G-02 §3, G-06/G-07 §6); unsure reads as no.
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { cameBack, hasAppEntryBefore, noteEntry } from '$lib/client/shell/back';

type G = { history?: unknown; sessionStorage?: unknown; performance?: unknown };
const g = globalThis as G;
const saved: G = {};
let how: string;
let store: Map<string, string>;
const at = (i: number) => (g.history = { state: { 'sveltekit:history': i } });

beforeEach(() => {
	saved.history = g.history;
	saved.sessionStorage = g.sessionStorage;
	saved.performance = g.performance;
	store = new Map();
	how = 'navigate';
	g.sessionStorage = {
		getItem: (k: string) => store.get(k) ?? null,
		setItem: (k: string, v: string) => store.set(k, v)
	};
	g.performance = { getEntriesByType: () => [{ type: how }] };
});
afterEach(() => {
	g.history = saved.history;
	g.sessionStorage = saved.sessionStorage;
	g.performance = saved.performance;
});

test('a cold load has nothing of the app before it; a push does; Back onto the first entry has nothing again', () => {
	at(1_000);
	noteEntry({ type: 'enter' });
	expect(hasAppEntryBefore()).toBe(false);
	at(1_001);
	noteEntry({ type: 'link' });
	expect(hasAppEntryBefore()).toBe(true);
	// Search cold → a crate → Back → this page's own Back: the entry is the first one again.
	at(1_000);
	noteEntry({ type: 'popstate' });
	expect(hasAppEntryBefore()).toBe(false);
});

test('a reload keeps the tab’s first entry; a fresh load from another site starts again', () => {
	at(1_000);
	noteEntry({ type: 'enter' });
	at(1_003);
	how = 'reload';
	noteEntry({ type: 'enter' });
	expect(hasAppEntryBefore()).toBe(true);
	// Out to another site and in again by a link: Kit's new document starts at a new Date.now().
	at(9_000);
	how = 'navigate';
	noteEntry({ type: 'enter' });
	expect(hasAppEntryBefore()).toBe(false);
});

test('nothing noted, or no storage, reads as no', () => {
	at(5);
	expect(hasAppEntryBefore()).toBe(false);
	g.sessionStorage = {
		getItem: () => {
			throw new Error('blocked');
		},
		setItem: () => {
			throw new Error('blocked');
		}
	};
	noteEntry({ type: 'enter' });
	expect(hasAppEntryBefore()).toBe(false);
});

test('QA-11: a page Back or Forward brought back asks the guard again, online only', () => {
	const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
	const online = (onLine: boolean) =>
		Object.defineProperty(globalThis, 'navigator', { value: { onLine }, configurable: true });
	try {
		online(true);
		how = 'back_forward';
		expect(cameBack({ type: 'enter' })).toBe(true);
		expect(cameBack({ type: 'popstate' }), 'an in-app Back runs the guard itself').toBe(false);
		how = 'navigate';
		expect(cameBack({ type: 'enter' })).toBe(false);
		expect(cameBack({ persisted: true } as PageTransitionEvent)).toBe(true);
		expect(cameBack({ persisted: false } as PageTransitionEvent)).toBe(false);
		online(false);
		how = 'back_forward';
		expect(cameBack({ type: 'enter' })).toBe(false);
		expect(cameBack({ persisted: true } as PageTransitionEvent)).toBe(false);
	} finally {
		if (nav) Object.defineProperty(globalThis, 'navigator', nav);
	}
});
