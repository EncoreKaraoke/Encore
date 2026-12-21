// What only the room's TV seat may do on the TV channel, and what a removed screen may not (D-28, D-41, D-47): a
// copy's caps and audio leave the seat's alone, a removed screen's frames move nothing, a layout change reaches the
// phones, and a tap that takes the seat starts a song held waiting for a TV. Each test here pins a guard a hand
// mutation pass found the suite did not read.
import { afterAll, expect, jest, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EMPTY_SONG_PROFILE, type ClientEvent, type QueueEntry } from '$lib/contract';
import type { HubDeps } from '$lib/server/realtime/hub';
import type { Ws } from '$lib/server/ws/socket-data';

// getApp() opens DATA_DIR: a temp one, never the checkout's ./data.
const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-tv-seat-guards-'));
process.env.DATA_DIR = dataDir;
(await import('../own-app')).ownApp();
const { getApp, serverHub } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { resumeWait } = await import('$lib/server/realtime/player');
afterAll(() => {
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

const app = getApp();
app.rooms.start(app.activeRoomId, app.now());
const SHUT_OUT_MS = 20;

/** A TV socket the channel can talk to, keeping what it was sent and what it published to the other screens. */
function screen(tvId: string) {
	const sent: { type?: string }[] = [];
	const published: { type?: string }[] = [];
	const ws = {
		data: { role: 'tv', roomId: app.activeRoomId, tvId },
		send: (s: string) => void sent.push(JSON.parse(s)),
		publish: (_topic: string, s: string) => void published.push(JSON.parse(s)),
		close: () => {},
		ping: () => {},
		terminate: () => {},
		subscribe: () => {},
		isSubscribed: () => false
	} as unknown as Ws;
	return { ws, sent, published };
}

/** A fresh channel with the room's TV (the first screen, which takes the seat) and one copy, both open. */
function room() {
	app.rooms.setTvSeat(app.activeRoomId, null);
	app.rooms.setRoomTv(app.activeRoomId, null);
	const tv = createTvChannel(app, { shutOutAfterMs: SHUT_OUT_MS });
	const main = screen('tv-main');
	const copy = screen('tv-copy');
	tv.open(main.ws);
	tv.open(copy.ws);
	expect(tv.seated(main.ws)).toBe(true);
	return { tv, main, copy };
}

const frame = (f: Record<string, unknown>) => f as unknown as ClientEvent;
const deps = () => ({ ...serverHub(app), tvConnected: () => true }) as HubDeps;

test("a copy's caps and audio reports leave the seat's alone", () => {
	const { tv, main, copy } = room();
	tv.message(main.ws, frame({ type: 'tv:caps', canKey: true }), deps());
	tv.message(main.ws, frame({ type: 'tv:audio', blocked: false }), deps());
	expect(tv.canKey()).toBe(true);
	expect(app.screens!.audio()).toBe('ok');
	tv.message(copy.ws, frame({ type: 'tv:caps', canKey: false }), deps());
	tv.message(copy.ws, frame({ type: 'tv:audio', blocked: true }), deps());
	expect(tv.canKey()).toBe(true);
	expect(app.screens!.audio()).toBe('ok');
});

test("a removed screen's frames move nothing, its own state included", async () => {
	const { tv, main, copy } = room();
	expect(app.screens!.remove('tv-copy', { singerId: 'host-1' })).toBe('ok');
	await Bun.sleep(SHUT_OUT_MS * 3);
	expect(copy.ws.data.shutOut?.status).toBe('removed');
	let changed = 0;
	tv.onScreenChange(() => void changed++);
	expect(tv.message(copy.ws, frame({ type: 'tv:audio', blocked: true }), deps())).toBe(true);
	expect(tv.screenState(copy.ws).audioBlocked).toBe(false);
	expect(changed).toBe(0);
	tv.message(copy.ws, frame({ type: 'tv:claim' }), deps());
	expect(tv.seated(copy.ws)).toBe(false);
	expect(tv.seated(main.ws)).toBe(true);
	// Nor can it be asked to resync: it shows nothing to resync.
	expect(app.screens!.resync('tv-copy')).toBe('down');
});

test("a screen's new layout reaches the phones", () => {
	const { tv } = room();
	let told = 0;
	tv.onStatus(() => void told++);
	expect(app.screens!.setShow('tv-copy', 'words')).toBe('ok');
	expect(told).toBeGreaterThan(0);
});

test('the test sound never plays over a singer', () => {
	const { main } = room();
	const playing = app.state.playback.currentEntryId;
	app.state.setPlayback({ currentEntryId: 'e-on-stage' });
	try {
		expect(app.screens!.chime()).toBe('mid-song');
		expect(main.sent.some((f) => f.type === 'tv:chime')).toBe(false);
	} finally {
		app.state.setPlayback({ currentEntryId: playing });
	}
	expect(app.screens!.chime()).toBe('ok');
	expect(main.sent.some((f) => f.type === 'tv:chime')).toBe(true);
});

test('a tap that takes the seat starts a song held waiting for a TV, and the new seat alone relays the clock', () => {
	const { tv, main, copy } = room();
	const song = {
		id: 'm-seat-guards',
		source: 'youtube',
		sourceRef: 'x',
		title: 'Held',
		durationSec: 120,
		stemStatus: 'ready',
		lyricsStatus: 'ready',
		instrumentalRef: 'derived/stems/m-seat-guards-instrumental.flac',
		songProfile: EMPTY_SONG_PROFILE
	} as const;
	// The row too: without it every write-behind flush fails its foreign key (#5648).
	app.media.upsert(song);
	app.mediaById.set(song.id, song);
	const jo: QueueEntry = { id: 'jo', mediaId: song.id, singerId: 'jo', status: 'playing', rotationSeq: 0, addedAt: 1 };
	app.state.applyQueueOp({ op: 'line.add', entry: jo }, { heldId: null });
	// Jo's song on stage, paused, its hold's fallback already due: it waits for a TV to play it.
	app.state.setPlayback({ currentEntryId: 'jo', isPlaying: false, heldUntilMs: app.now() - 1 });
	jest.useFakeTimers();
	try {
		// The fallback runs while no TV answers, so it waits for one (hold-restart-no-tv.test.ts).
		resumeWait({ ...serverHub(app), tvConnected: () => false });
		jest.advanceTimersByTime(60_000);
	} finally {
		jest.useRealTimers();
	}
	expect(app.state.playback).toMatchObject({ currentEntryId: 'jo', isPlaying: false });

	tv.message(copy.ws, frame({ type: 'tv:claim' }), deps());
	expect(tv.seated(copy.ws)).toBe(true);
	expect(app.state.playback).toMatchObject({ currentEntryId: 'jo', isPlaying: true, heldUntilMs: null });

	const report = frame({ type: 'tv:telemetry', status: 'playing', positionSec: 3, entryId: 'jo' });
	tv.message(copy.ws, report, deps());
	expect(copy.published.filter((f) => f.type === 'tv:clock')).toHaveLength(1);
	tv.message(main.ws, report, deps());
	expect(main.published).toEqual([]);
	expect(() => app.state.flushNow()).not.toThrow();
});
