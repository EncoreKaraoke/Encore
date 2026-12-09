// #2204: the TV debug contract for the Android shell. Only `?shell=android&debug=1` turns it on; every `dbg.*` hint is
// read against its range and dropped when out of it; the snapshot is small, plain and holds only the page's numbers.
import { expect, spyOn, test } from 'bun:test';
import { debugOn, loadHints, markReady, probe, READY_MARK, tvHints, watchSocket } from '$lib/tv/debug';
import { parseHints } from '$lib/tv/extras/debug-snapshot/hints';
import { driftMax, installDebug, snapshot, stateOf, type SnapshotDeps } from '$lib/tv/extras/debug-snapshot/snapshot';
import { groupSize, IN_FLIGHT_MAX } from '$lib/tv/extras/dense-cheers/fountain';

const ON = '?shell=android&debug=1';

test('on only with both params', () => {
	expect(debugOn(ON)).toBe(true);
	expect(debugOn('?debug=1')).toBe(false);
	expect(debugOn('?shell=android')).toBe(false);
	expect(debugOn('?shell=android&debug=true')).toBe(false);
});

test('without debug=1 no hint is read, however valid', () => {
	expect(parseHints('?shell=android&dbg.vizFps=15&dbg.uiHz=2')).toEqual({});
});

test('every hint in range is taken', () => {
	const q = `${ON}&dbg.latencyHint=balanced&dbg.vizFps=0&dbg.vizScale=0.5&dbg.reduceMotion=1&dbg.uiHz=10&dbg.reactionsCap=0`;
	expect(parseHints(q)).toEqual({
		latencyHint: 'balanced',
		vizFps: 0,
		vizScale: 0.5,
		reduceMotion: true,
		uiHz: 10,
		reactionsCap: 0
	});
	expect(parseHints(`${ON}&dbg.latencyHint=0.05&dbg.reduceMotion=0`)).toEqual({
		latencyHint: 0.05,
		reduceMotion: false
	});
});

test('a hint out of range, or not a number, is ignored, never clamped into another value', () => {
	const q =
		`${ON}&dbg.latencyHint=0.6&dbg.vizFps=20&dbg.vizScale=2&dbg.reduceMotion=yes` + '&dbg.uiHz=0&dbg.reactionsCap=21';
	expect(parseHints(q)).toEqual({});
	expect(parseHints(`${ON}&dbg.latencyHint=fast&dbg.uiHz=2.5&dbg.reactionsCap=-1&dbg.vizFps=`)).toEqual({});
});

test("dbg.reduceMotion takes only '0' or '1', never an object's own or inherited key", () => {
	for (const v of ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'true', ''])
		expect(parseHints(`${ON}&dbg.reduceMotion=${v}`)).toEqual({});
});

test('the hints are empty until loadHints reads them, once; a later URL does not move them', async () => {
	expect(tvHints()).toEqual({});
	await loadHints(() => `${ON}&dbg.uiHz=2`);
	expect(tvHints()).toEqual({ uiHz: 2 });
	await loadHints(() => `${ON}&dbg.uiHz=5`);
	expect(tvHints()).toEqual({ uiHz: 2 });
});

test('encore:ready is marked once, in one frame, however often the screen settles', () => {
	const g = globalThis as Record<string, unknown>;
	const saved = { raf: g.requestAnimationFrame, caf: g.cancelAnimationFrame };
	const frames: ((t: number) => void)[] = [];
	g.requestAnimationFrame = (cb: (t: number) => void) => frames.push(cb);
	g.cancelAnimationFrame = () => {};
	const mark = spyOn(performance, 'mark');
	try {
		markReady();
		markReady();
		for (let t = 16; frames.length && t < 200; t += 16) frames.shift()!(t);
		markReady();
		for (let t = 200; frames.length && t < 400; t += 16) frames.shift()!(t);
		expect(mark.mock.calls.filter(([name]) => name === READY_MARK)).toHaveLength(1);
	} finally {
		mark.mockRestore();
		Object.assign(g, { requestAnimationFrame: saved.raf, cancelAnimationFrame: saved.caf });
	}
});

test('without debug the socket is the same object, untouched', () => {
	const ws = { send: () => {} };
	const send = ws.send;
	expect(watchSocket(ws)).toBe(ws);
	expect(ws.send).toBe(send);
});

test("the six states, from the screen and the song's own state", () => {
	expect(stateOf({ screen: 'T-01', nowState: null })).toBe('attract');
	expect(stateOf({ screen: 'T-02', nowState: null })).toBe('lobby');
	expect(stateOf({ screen: 'T-04', nowState: 'playing' })).toBe('song');
	expect(stateOf({ screen: 'T-03', nowState: 'intro' })).toBe('song');
	expect(stateOf({ screen: 'T-04', nowState: 'paused' })).toBe('paused');
	expect(stateOf({ screen: 'T-12', nowState: null })).toBe('ended');
	expect(stateOf({ screen: 'T-16', nowState: null })).toBe('other');
	expect(stateOf({ screen: null, nowState: null })).toBe('other');
});

test('clock drift is the rolling max of |lyric - audio| over the last 10 s', () => {
	const samples: [number, number][] = [
		[0, 900],
		[5_000, -40],
		[12_000, 25]
	];
	expect(driftMax(samples, 14_000)).toBe(40);
	expect(driftMax(samples, 30_000)).toBeUndefined();
});

const deps = (over: Partial<SnapshotDeps> = {}): SnapshotDeps => ({
	read: () => ({ screen: 'T-04', nowState: 'playing', uiHz: 4 }),
	ctx: () => ({ state: 'running', sampleRate: 48_000, baseLatency: 0.01, outputLatency: 0.04 }),
	latencyHint: () => 'playback',
	hints: () => ({ vizScale: 0.75 }),
	reducedMotion: () => false,
	count: (s) => (s === '[data-cheer]' ? 2 : 0),
	now: () => 1_000_000,
	...over
});

test("the snapshot matches #2204's table, is plain JSON, and stays far under 8 KB", () => {
	const s = snapshot(deps());
	// Before the match below: Bun's toMatchObject writes its asymmetric matchers into the object it checks.
	const json = JSON.stringify(s);
	expect(JSON.parse(json)).toEqual(s);
	expect(json.length).toBeLessThan(8 * 1024);
	expect(s).toMatchObject({
		state: 'song',
		audio: {
			state: 'running',
			sampleRate: 48_000,
			baseLatency: 0.01,
			outputLatency: 0.04,
			latencyHint: 'playback',
			contexts: 1
		},
		viz: { enabled: false },
		lyricRenders: expect.any(Number),
		ws: { msgsIn: expect.any(Number), msgsOut: expect.any(Number), reconnects: expect.any(Number) },
		uiUpdates: expect.any(Number),
		layers: 0,
		reactionsOnScreen: 2,
		hints: { vizScale: 0.75, uiHz: 4, reduceMotion: false }
	});
});

test('a field Encore cannot fill is left out, not faked', () => {
	const s = snapshot(deps({ ctx: () => null }));
	expect(s.audio).toEqual({ state: 'none', latencyHint: 'playback', contexts: 0 });
	expect('clockDriftMs' in s).toBe(false);
});

test('the visualizer drawing now is reported with its fps and backing size', () => {
	probe.viz = { fps: 15, canvasW: 960, canvasH: 216 };
	try {
		expect(snapshot(deps()).viz).toEqual({ enabled: true, fps: 15, canvasW: 960, canvasH: 216 });
	} finally {
		probe.viz = null;
	}
});

test('installDebug defines window.__encoreDebug, and its removal takes it away', () => {
	const w = globalThis as { __encoreDebug?: { version: number; snapshot: () => unknown } };
	const off = installDebug(() => ({ screen: 'T-02', nowState: null, uiHz: 4 }), deps());
	try {
		expect(w.__encoreDebug?.version).toBe(1);
		expect(w.__encoreDebug?.snapshot()).toMatchObject({ state: 'song' });
	} finally {
		off();
	}
	expect(w.__encoreDebug).toBeUndefined();
});

test('dbg.reactionsCap caps the fountain; without it, its own six', () => {
	expect(groupSize(10, 0)).toBe(4);
	expect(groupSize(10, 4)).toBe(IN_FLIGHT_MAX - 4);
	expect(groupSize(10, 0, 0)).toBe(0);
	expect(groupSize(10, 1, 3)).toBe(2);
});
