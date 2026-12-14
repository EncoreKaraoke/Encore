// The room channel's two time-driven edges, on the real app and channels: a TV snapshot carries the struck old code
// for its 10 minutes (D-19), and a quiet host's locks lifting sends the phones `notice.open` once (D-02). And /tv's
// load paints from that same channel (TV-41).
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Ws } from '$lib/server/ws/socket-data';

// getApp() opens DATA_DIR: a temp one, never the checkout's ./data.
const envBefore = process.env.DATA_DIR;
const dataDir = mkdtempSync(join(tmpdir(), 'enc-room-sweeps-'));
process.env.DATA_DIR = dataDir;
const { getApp } = await import('$lib/server/app');
const { createTvChannel } = await import('$lib/server/ws/tv');
const { createRoomChannel } = await import('$lib/server/ws/room');
const { rotateRoomCode } = await import('$lib/server/rooms/code');
const { PREVIOUS_CODE_MS } = await import('$lib/server/rooms/repository');
const { AWAY_AFTER_MS } = await import('$lib/server/realtime/presence');
const { TV_COOKIE, TV_SEAT_SLOW_BOOT_MS } = await import('$lib/server/rooms/tv-seat');
const { mintSessionToken } = await import('$lib/server/singers/repository');
const { joinOrigin } = await import('$lib/server/public-origin');
const { load: tvLoad } = await import('$routes/tv/+page.server');

(await import('../own-app')).ownApp();
const app = getApp();
const nowBefore = app.now;
let clock = nowBefore();
app.now = () => clock;
// Building the channel puts its outbox on the app: tvPageSnapshot, refreshMembership, roomChanged.
const tv = createTvChannel(app);
const room = createRoomChannel(app, tv);
afterAll(() => {
	app.now = nowBefore;
	if (envBefore === undefined) delete process.env.DATA_DIR;
	else process.env.DATA_DIR = envBefore;
	rmSync(dataDir, { recursive: true, force: true });
});

const tvRoom = () => app.outbox.tvPageSnapshot({ joinOrigin: 'http://127.0.0.1' })!.tv.room;

test("TV-41: /tv's first paint is the room channel's snapshot for the screen its cookie names", () => {
	const url = new URL('http://127.0.0.1/tv');
	const tvId = mintSessionToken();
	const request = new Request(url, { headers: { cookie: `${TV_COOKIE}=${tvId}` } });
	const cookies = { set: () => {} };
	const page = tvLoad({ cookies, locals: {}, request, url } as never) as {
		first: { tv: { room: { code: string }; screen: { id: string } } };
	};
	expect(page.first).toEqual(app.outbox.tvPageSnapshot({ tvId, joinOrigin: joinOrigin(request, url, app.settings) })!);
	// It names the cookie's screen, and the room's code.
	expect(page.first.tv.screen.id).toBe(tvId);
	expect(page.first.tv.room.code).toBe(app.rooms.byId(app.activeRoomId)!.code);
});

test('after a rotation every TV snapshot carries the old code for 10 minutes, then drops it', () => {
	const old = app.rooms.byId(app.activeRoomId)!.code;
	rotateRoomCode(app, app.activeRoomId);
	const rotated = clock;
	expect(tvRoom().previousCode).toBe(old);
	clock = rotated + PREVIOUS_CODE_MS - 1;
	expect(tvRoom().previousCode).toBe(old);
	clock = rotated + PREVIOUS_CODE_MS;
	expect(tvRoom().previousCode).toBeUndefined();
});

test("a quiet host's locks lifting sends the phones notice.open once, and again only after the host is back", () => {
	const roomId = app.activeRoomId;
	app.settings.setRoom({ presenceGraceMinutes: 1 }, roomId);
	const host = app.singers.create('Alex', 1, clock, roomId);
	const guest = app.singers.create('Sam', 2, clock, roomId);
	app.rooms.takeHost(roomId, host.id, clock);
	app.rooms.setHostLocks(roomId, ['skip']);
	// A guest's phone socket in the room: it hears every notice as an `event` frame.
	const topics = new Set<string>();
	const sent: string[] = [];
	const phone = {
		data: { role: 'phone', singerId: guest.id, sessionToken: guest.sessionToken, roomId },
		send: (s: string) => void sent.push(s),
		subscribe: (t: string) => void topics.add(t),
		isSubscribed: (t: string) => topics.has(t)
	} as unknown as Ws;
	room.open(phone);
	room.join(phone);
	room.present(phone);
	app.presence.connect(host.id, clock);
	const opened = () => sent.filter((s) => s.includes('"notice.open"')).length;

	// The host's phone goes; past the 1-minute grace the locks open.
	app.presence.disconnect(host.id, clock);
	clock += AWAY_AFTER_MS + 60_000;
	app.outbox.refreshMembership();
	expect(opened()).toBe(1);
	// The next sweeps change nothing, so they send nothing.
	app.outbox.refreshMembership();
	clock += 20_000;
	app.outbox.refreshMembership();
	expect(opened()).toBe(1);
	// Back, and locked again with no notice; gone again, and the next lift is news.
	app.presence.connect(host.id, clock);
	app.outbox.refreshMembership();
	expect(opened()).toBe(1);
	app.presence.disconnect(host.id, clock);
	clock += AWAY_AFTER_MS + 60_000;
	app.outbox.refreshMembership();
	expect(opened()).toBe(2);
});

test("the room's TV back mid-song waits, and the room's broadcast at the next song hands it the seat", () => {
	const screen = (tvId?: string) =>
		({
			data: { role: 'tv', roomId: app.activeRoomId, tvId },
			send: () => {},
			publish: () => {},
			close: () => {},
			ping: () => {},
			terminate: () => {},
			subscribe: () => {},
			isSubscribed: () => false
		}) as unknown as Ws;
	const playing = app.state.playback.currentEntryId;
	try {
		// The room's TV opens first, a second screen beside it; the TV goes, and past its wait the other stands in.
		const first = screen('tv-room');
		const standIn = screen('tv-stand-in');
		tv.open(first);
		tv.open(standIn);
		tv.close(first);
		clock += TV_SEAT_SLOW_BOOT_MS;
		tv.open(screen()); // any connect looks at the wait
		expect(tv.seated(standIn)).toBe(true);
		// A song is on when the room's TV comes back: the stand-in keeps playing it.
		app.state.setPlayback({ currentEntryId: 'e-1' });
		app.outbox.roomChanged();
		const back = screen('tv-room');
		tv.open(back);
		app.outbox.roomChanged();
		expect(tv.seated(back)).toBe(false);
		// The next song: the room's broadcast is the boundary.
		app.state.setPlayback({ currentEntryId: 'e-2' });
		app.outbox.roomChanged();
		expect(tv.seated(back)).toBe(true);
		expect(tv.seated(standIn)).toBe(false);
	} finally {
		app.state.setPlayback({ currentEntryId: playing });
		// getApp() is one per process: a later file's channel must not find this test's seat saved.
		app.rooms.setTvSeat(app.activeRoomId, null);
	}
});
