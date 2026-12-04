import '../party/svelte-module';
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Delta, RoomSnapshot, ServerFrame, TvSnapshot } from '$lib/contract';
import type { PartySocket } from '$lib/party/client';
import { createCoalescer } from '$lib/party/coalesce';
import { buildTvSnapshot, type TvFacts } from '$lib/server/tv/tv-snapshot';
import { diffTv } from '$lib/server/tv/tv-diff';
import { shellOf, tvEnv } from '$lib/tv/env';
import { at, read } from '$test';

// ENC-TVF-001 (TV-41, TV-46, TV-47; SHARED TVS-21): `/tv`'s first paint, the TV store, its socket and the shell.

const { TvStore } = await import('$lib/tv/tv-store.svelte');
const { PartyStore } = await import('$lib/party/store.svelte');
const { PartyClient } = await import('$lib/party/client');

const room = (moment: string): RoomSnapshot =>
	JSON.parse(readFileSync(join(at('tests/fixtures/party'), `${moment}.json`), 'utf8')).snapshot as RoomSnapshot;
const facts = (over: Partial<TvFacts> = {}): TvFacts => ({
	now: Date.parse('2026-12-05T22:41:00Z'),
	screen: { id: 'tv-1', role: 'main', status: 'ok', name: null, limit: 4, audioBlocked: false },
	joinOrigin: 'http://192.168.1.20:3000',
	typed: (o) => o,
	stage: (songId) => ({ stemsUrl: `/media/${songId}.flac`, lyricsUrl: `/media/${songId}.json` }),
	...over
});
const tv = (moment: string, over?: Partial<TvFacts>) => buildTvSnapshot(room(moment), facts(over));

test('TV-41: the page load paints the store; the socket snapshot of the same moment writes only what it adds', () => {
	const first = tv('jo', { screen: { ...facts().screen, id: '' } });
	const store = new TvStore({ epoch: 'e1', rev: 7, tv: first });
	expect(store.tv!.scene).toBe(first.scene);
	const line = store.tv!.line;
	// Same epoch and rev, but the socket knows this screen's id: only `screen` is written; the line is the same object.
	store.snapshot(tv('jo'), 'e1', 7);
	expect(store.tv!.screen.id).toBe('tv-1');
	expect(store.tv!.line).toBe(line);
	// A later rev, or another epoch, replaces the screen.
	store.snapshot(tv('duet'), 'e1', 9);
	expect(store.tv!.line).toEqual(tv('duet').line);
	store.snapshot(tv('late'), 'e2', 1);
	expect(store.tv!.scene).toBe(tv('late').scene);
	// No page snapshot (prerender): the socket's first one paints.
	const empty = new TvStore(null);
	expect(empty.tv).toBeNull();
	empty.snapshot(tv('jo'), 'e1', 3);
	expect(empty.tv!.room.code).toBe(tv('jo').room.code);
});

test('TVS-21: deltas through the coalescer reach the store; tv.now goes at once; patches in one batch merge in place', () => {
	const store = new TvStore({ epoch: 'e', rev: 1, tv: tv('jo') });
	const timers: (() => void)[] = [];
	const batches: Delta[][] = [];
	const c = createCoalescer(250, (b) => {
		batches.push(b);
		for (const d of b) store.delta(d);
	});
	const realSet = globalThis.setTimeout;
	globalThis.setTimeout = ((fn: () => void) => (timers.push(fn), 0)) as unknown as typeof setTimeout;
	try {
		const next = tv('duet');
		for (const d of diffTv(tv('jo'), next)) c.push(d);
		c.push({ type: 'tv.patch', patch: { boxWarnings: [{ id: 'w', key: 'box.maker' }] } });
		// `tv.now` never waits for the batch.
		expect(batches.some((b) => b.some((d) => d.type === 'tv.now'))).toBe(
			diffTv(tv('jo'), next).some((d) => d.type === 'tv.now')
		);
		for (const fn of timers.splice(0)) fn();
		const batch = batches.at(-1)!;
		// One tv.patch, still first, carrying both patches.
		expect(batch.filter((d) => d.type === 'tv.patch')).toHaveLength(1);
		expect(batch[0]!.type).toBe('tv.patch');
		expect(store.tv).toEqual({ ...next, boxWarnings: [{ id: 'w', key: 'box.maker' }] });
	} finally {
		globalThis.setTimeout = realSet;
	}
});

/** `s` with the song `id` renamed, everything else the same. */
const renamed = (s: TvSnapshot, id: string): TvSnapshot => ({
	...s,
	songs: s.songs.map((x) => (x.id === id ? { ...x, title: `${x.title} (live)` } : x))
});

test('songs never ride in tv.patch: moments and song changes batched in one 250 ms frame end on the last songs', () => {
	const moments = ['theo', 'jo', 'duet'];
	const snaps = moments.map((m) => tv(m));
	// Then a song in the line renamed while neither the line nor the stage moved, in the same frame.
	const last = snaps.at(-1)!;
	snaps.push(renamed(last, last.line.turns[0]!.songId));
	const store = new TvStore({ epoch: 'e', rev: 1, tv: snaps[0]! });
	const timers: (() => void)[] = [];
	const c = createCoalescer(250, (b) => {
		for (const d of b) store.delta(d);
	});
	const realSet = globalThis.setTimeout;
	globalThis.setTimeout = ((fn: () => void) => (timers.push(fn), 0)) as unknown as typeof setTimeout;
	try {
		const sent: Delta[] = [];
		for (let i = 1; i < snaps.length; i++) {
			const d = diffTv(snaps[i - 1]!, snaps[i]!);
			sent.push(...d);
			for (const x of d) c.push(x);
			// Box warnings in the same window, as a room patch would add them.
			c.push({ type: 'tv.patch', patch: { boxWarnings: [{ id: `w${i}`, key: 'box.maker' }] } });
		}
		for (const fn of timers.splice(0)) fn();
		// Songs never travel in tv.patch, so no later patch in the frame can overwrite them.
		for (const d of sent) if (d.type === 'tv.patch') expect('songs' in d.patch).toBe(false);
		expect(store.tv!.songs).toEqual(snaps.at(-1)!.songs);
		expect(store.tv!.now?.songId).toBe(snaps.at(-1)!.now?.songId);
	} finally {
		globalThis.setTimeout = realSet;
	}
});

test('a song alone changed re-sends the delta that names it, never a tv.patch', () => {
	const prev = tv('jo');
	if (!prev.now) throw new Error('jo has someone singing');
	// The stage's song renamed: tv.now with it.
	const stage = renamed(prev, prev.now.songId);
	const song = stage.songs.find((s) => s.id === prev.now!.songId)!;
	expect(diffTv(prev, stage)).toEqual([{ type: 'tv.now', now: stage.now, songs: [song] }]);
	// A line song renamed: tv.line with the line's songs.
	const lineId = prev.line.turns.find((t) => t.songId !== prev.now!.songId)!.songId;
	const line = renamed(prev, lineId);
	const d = diffTv(prev, line);
	expect(d.map((x) => x.type)).toEqual(['tv.line']);
	expect(d[0]!.type === 'tv.line' && d[0]!.songs?.find((s) => s.id === lineId)?.title).toContain('(live)');
});

test('tv.patch merge: a later drop wins over an earlier write, a later write over an earlier drop; tv.ideas merge', () => {
	const making = { steps: [] } as unknown as TvSnapshot['making'];
	const recap = tv('finale').recap;
	const batch = (...ds: Delta[]): Delta[] => {
		const out: Delta[] = [];
		const c = createCoalescer(250, (b) => out.push(...b));
		for (const d of ds) c.push(d);
		// An immediate delta flushes the batch ahead of itself.
		c.push({ type: 'tv.now', now: null });
		return out.slice(0, -1);
	};
	// A later write over an earlier drop.
	expect(
		batch({ type: 'tv.patch', patch: { boxWarnings: [] }, drop: ['making'] }, { type: 'tv.patch', patch: { making } })
	).toEqual([{ type: 'tv.patch', patch: { boxWarnings: [], making } } as Delta]);
	// A later drop over an earlier write.
	expect(
		batch({ type: 'tv.patch', patch: { recap, making } }, { type: 'tv.patch', patch: {}, drop: ['recap'] })
	).toEqual([{ type: 'tv.patch', patch: { making }, drop: ['recap'] } as Delta]);
	expect(batch({ type: 'tv.ideas', ideas: [] }, { type: 'tv.ideas', featuredCrate: null })).toEqual([
		{ type: 'tv.ideas', ideas: [], featuredCrate: null }
	]);
});

class FakeSocket implements PartySocket {
	sent: unknown[] = [];
	readyState = 0;
	onopen: (() => void) | null = null;
	onclose: ((ev?: { code?: number }) => void) | null = null;
	onmessage: ((ev: { data: string }) => void) | null = null;
	constructor(readonly url: string) {}
	send(data: string) {
		this.sent.push(JSON.parse(data));
	}
	close() {}
	frame(f: ServerFrame) {
		this.onmessage?.({ data: JSON.stringify(f) });
	}
}

test("the TV channel's snapshot and deltas go to the screen's store, not the phone store", () => {
	const party = new PartyStore();
	const screen = new TvStore(null);
	const socks: FakeSocket[] = [];
	const client = new PartyClient({
		role: 'tv',
		store: party,
		tv: screen,
		bindLifecycle: false,
		connect: (u) => (socks.push(new FakeSocket(u)), socks.at(-1)!),
		setTimeoutFn: () => 0,
		clearTimeoutFn: () => {}
	});
	client.open();
	const s = socks[0]!;
	expect(s.url.startsWith('/ws?role=tv')).toBe(true);
	const first = tv('jo');
	s.frame({ t: 'snapshot', epoch: 'e', rev: 4, room: first });
	expect(screen.tv!.room.code).toBe(first.room.code);
	expect(party.tvExtras).toEqual(first.extras);
	const next = tv('duet');
	s.frame({ t: 'delta', epoch: 'e', from: 5, rev: 5, d: diffTv(first, next) });
	// Both sides as the wire carries them (the socket drops `undefined` fields).
	const wire = (x: unknown) => JSON.parse(JSON.stringify(x));
	expect(wire(screen.tv)).toEqual(wire(next));
	// The phone store's room is untouched by the TV's deltas.
	expect(party.room).toBeNull();
	client.close();
});

test('TV-47: ?shell=android is read once into tvEnv().shell; anything else is a browser', () => {
	expect(shellOf('?shell=android')).toBe('android');
	expect(shellOf('?shell=Android')).toBe('browser');
	expect(shellOf('')).toBe('browser');
	expect(tvEnv(() => '?shell=android').shell).toBe('android');
	// Read once: a later URL doesn't move it.
	expect(tvEnv(() => '').shell).toBe('android');
});

test('TV-46: no hard-coded origin in the new /tv code; the socket dials this page origin', () => {
	const files = [
		'src/lib/tv/TvApp.svelte',
		'src/lib/tv/tv-store.svelte.ts',
		'src/lib/tv/tv-apply.ts',
		'src/lib/tv/env.ts',
		'src/lib/party/client.ts',
		'src/lib/party/coalesce.ts',
		'src/routes/tv/next/+page.svelte',
		'src/routes/tv/next/+page.server.ts',
		'src/hooks.ts'
	];
	for (const f of files) expect(read(f), f).not.toMatch(/['"`](?:https?|wss?):\/\//);
	expect(read('src/lib/tv/TvApp.svelte')).toContain(
		"new WebSocket(`${location.origin.replace(/^http/, 'ws')}${path}`)"
	);
});

test('TV-41: /tv?ui=next is its own route, previewed only, painted from the snapshot its socket would be sent', async () => {
	const { reroute } = await import('../../../../src/hooks');
	const at = (u: string) => reroute({ url: new URL(u, 'http://tv.local'), fetch } as Parameters<typeof reroute>[0]);
	expect(at('/tv?ui=next')).toBe('/tv/next');
	expect(at('/tv?ui=next&shell=android')).toBe('/tv/next');
	for (const u of ['/tv', '/tv?ui=old', '/tv?show=words', '/next?ui=next']) expect(at(u), u).toBeUndefined();
	const load = read('src/routes/tv/next/+page.server.ts');
	expect(load).toContain("if (!previewUi()) redirect(307, '/tv');");
	expect(load).toContain('getApp().tvPageSnapshot?.({ tvId, joinOrigin: joinOrigin(request, url), fixture })');
	// #2587: the fixture is only ever the one a fixture build's `?at=` marked on this request.
	expect(load).toContain('const fixture = fixtureTv(locals);');
	// The old page's route files don't import the new TV, so its bundle is its own.
	for (const f of ['src/routes/tv/+layout.svelte', 'src/routes/tv/+page.svelte'])
		expect(read(f), f).not.toContain('TvApp');
	// Built the way a socket's is, by the one `tvSnapshotOf`, with the ring's epoch and rev.
	const room = read('src/lib/server/ws/room.ts').split('app.tvPageSnapshot = ')[1]!.split('\n\t};')[0]!;
	expect(room).toContain('tvSnapshotOf(screen, viewOf(undefined, syncNow()))');
	expect(room).toContain('epoch: ring.epoch, rev: ring.rev');
	expect(room).toContain('tvSnapshotOf(screen, fixture.room, fixture.facts)');
});

test("#2598 (TV-13/TV-14): /tv?ui=next resets past /tv's layout, so it never loads app.css; the old /tv still does", () => {
	const layout = read('src/routes/tv/next/+layout@.svelte');
	expect(layout).toContain("import '$lib/tv/next.css';");
	const css = read('src/lib/tv/next.css');
	const imports = [...css.matchAll(/@import\s+'([^']+)'/g)].map((m) => m[1]);
	expect(imports).toEqual(['../design/tokens.css', '../design/fonts.css', './glow-tv.css']);
	// The old page is unchanged: its layout still brings tv.css, and tv.css app.css.
	expect(read('src/routes/tv/+layout.svelte')).toContain("import '../../tv.css';");
	expect(read('src/tv.css')).toContain("@import './app.css';");
});
