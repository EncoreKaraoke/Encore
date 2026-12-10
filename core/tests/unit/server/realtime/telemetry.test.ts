// Ended telemetry advances rotation, picks next by seq; nowplaying carries upNext.
import { test, expect, spyOn } from 'bun:test';
import { handlePlayerCommand, handleTelemetry, reconcileOnReady } from '$lib/server/realtime/player';
import { AuthoritativeState } from '$lib/server/state/store';
import { type HubDeps } from '$lib/server/realtime/hub';
import { type ServerEvent, type Media, type QueueEntry } from '$lib/contract';
import { EMPTY_SONG_PROFILE } from '$lib/contract';

const media = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'x',
	title: id,
	durationSec: 100,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: 'derived/stems/i-instrumental.flac',
	songProfile: EMPTY_SONG_PROFILE
});
let _s = 0;
const entry = (id: string, mediaId: string, singerId = 's1'): QueueEntry => ({
	id,
	mediaId,
	singerId,
	status: 'queued',
	rotationSeq: -1,
	addedAt: ++_s
});

function harness() {
	const published: ServerEvent[] = [];
	const state = new AuthoritativeState();
	const deps: HubDeps = {
		state,
		publish: (e) => published.push(e),
		mediaById: new Map([
			['m1', media('m1')],
			['m2', media('m2')],
			['m3', media('m3')]
		])
	};
	return { published, state, deps };
}

test('ended telemetry marks current done and advances to next by seq', () => {
	const { state, deps } = harness();
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm1') });
	state.applyQueueOp({ op: 'line.add', entry: entry('q2', 'm2') });
	handlePlayerCommand({ cmd: 'play' }, deps); // q1 playing
	expect(state.playback.currentEntryId).toBe('q1');

	handleTelemetry({ entryId: 'q1', positionSec: 100, ended: true }, deps);
	expect(state.playback.currentEntryId).toBe('q2');
	// q1 is marked done -> pruned from the queue; terminal entries do not linger
	expect(state.entries.find((e) => e.id === 'q1')).toBeUndefined();
	expect(state.entries.find((e) => e.id === 'q2')!.status).toBe('playing');
});

test('ended on the last entry goes to no-current (attract)', () => {
	const { state, deps } = harness();
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm1') });
	handlePlayerCommand({ cmd: 'play' }, deps);
	handleTelemetry({ entryId: 'q1', positionSec: 100, ended: true }, deps);
	expect(state.playback.currentEntryId).toBeNull();
	expect(state.playback.isPlaying).toBe(false);
});

test('nowplaying:changed carries current + soonest-ready upNext', () => {
	const { state, deps, published } = harness();
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm1') });
	state.applyQueueOp({ op: 'line.add', entry: entry('q2', 'm2') });
	handlePlayerCommand({ cmd: 'play' }, deps); // emits nowplaying
	const np = published.filter((e) => e.type === 'nowplaying:changed').at(-1) as Extract<
		ServerEvent,
		{ type: 'nowplaying:changed' }
	>;
	expect(np.current?.id).toBe('q1');
	expect(np.upNext?.id).toBe('q2');
});

test('position-only telemetry updates position without advancing', () => {
	const { state, deps } = harness();
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm1') });
	handlePlayerCommand({ cmd: 'play' }, deps);
	handleTelemetry({ positionSec: 42.7 }, deps);
	expect(state.playback.currentEntryId).toBe('q1'); // unchanged
	expect(state.playback.positionSec).toBe(42.7); // tracked with sub-second precision
});

test('held-slot: ended skips a not-ready file entry, plays the ready one', () => {
	const { state, deps } = harness();
	// q1 ready iframe (playing), q2 is a processing file, q3 ready
	deps.mediaById.set('m2', { ...media('m2'), stemStatus: 'queued' });
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm1') });
	state.applyQueueOp({ op: 'line.add', entry: entry('q2', 'm2') });
	state.applyQueueOp({ op: 'line.add', entry: entry('q3', 'm3') });
	handlePlayerCommand({ cmd: 'play' }, deps); // q1
	handleTelemetry({ entryId: 'q1', positionSec: 100, ended: true }, deps);
	// q2 not ready -> held -> advance picks q3
	expect(state.playback.currentEntryId).toBe('q3');
});

test('reconcileOnReady: room idled while processing → the freshly-ready song starts playing', () => {
	const { state, deps, published } = harness();
	// the only queued song is a processing file — nothing plays yet (room idle)
	deps.mediaById.set('m1', { ...media('m1'), stemStatus: 'queued' });
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm1') });
	expect(state.playback.currentEntryId).toBeNull();

	// stems finish → media ready → reconcile starts it
	deps.mediaById.set('m1', {
		...media('m1'),
		stemStatus: 'ready',
		lyricsStatus: 'ready',
		instrumentalRef: 'derived/stems/i-instrumental.flac'
	});
	reconcileOnReady(deps);
	expect(state.playback.currentEntryId).toBe('q1');
	expect(state.playback.isPlaying).toBe(true);
	expect(published.some((e) => e.type === 'playback:state')).toBe(true);
	expect(published.at(-1)!.type).toBe('nowplaying:changed');
});

test('reconcileOnReady: something already playing → only re-emits nowplaying (no preemption)', () => {
	const { state, deps, published } = harness();
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm1') }); // ready iframe
	deps.mediaById.set('m2', { ...media('m2'), stemStatus: 'queued' });
	state.applyQueueOp({ op: 'line.add', entry: entry('q2', 'm2') }); // processing
	handlePlayerCommand({ cmd: 'play' }, deps); // q1 playing
	const before = state.playback.currentEntryId;
	published.length = 0;

	deps.mediaById.set('m2', {
		...media('m2'),
		stemStatus: 'ready',
		lyricsStatus: 'ready',
		instrumentalRef: 'derived/stems/i-instrumental.flac'
	});
	reconcileOnReady(deps);
	expect(state.playback.currentEntryId).toBe(before); // q1 NOT preempted
	// no new playback:state (we didn't change playback), just a nowplaying refresh so TV preloads m2
	expect(published.every((e) => e.type !== 'playback:state')).toBe(true);
	expect(published.some((e) => e.type === 'nowplaying:changed')).toBe(true);
});

test('two ended frames do not double-advance: the stale ended for a no-longer-current entry is ignored', () => {
	// A SECOND `ended` (a duplicate send, a second TV, or a reconnecting TV replaying its last frame) must not
	// consume Bob's turn too.
	const { state, deps } = harness();
	deps.mediaById.set('m3', media('m3'));
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm1') }); // Alice
	state.applyQueueOp({ op: 'line.add', entry: entry('q2', 'm2') }); // Bob
	state.applyQueueOp({ op: 'line.add', entry: entry('q3', 'm3') }); // Cara
	handlePlayerCommand({ cmd: 'play' }, deps);
	expect(state.playback.currentEntryId).toBe('q1');

	// First ended carries Alice's id (the entry that actually ended on screen). Advances to Bob.
	handleTelemetry({ entryId: 'q1', positionSec: 100, ended: true }, deps);
	expect(state.playback.currentEntryId).toBe('q2');

	// Second (stale/duplicate) ended still names Alice (q1) — no longer current. It must be IGNORED.
	handleTelemetry({ entryId: 'q1', positionSec: 100, ended: true }, deps);
	expect(state.playback.currentEntryId).toBe('q2'); // still Bob, NOT Cara
	expect(state.entries.find((e) => e.id === 'q2')!.status).toBe('playing'); // Bob's turn survives
	expect(state.entries.find((e) => e.id === 'q3')).toBeDefined(); // Cara still queued, not skipped
});

test('a genuine ended whose id matches the current entry advances as before', () => {
	const { state, deps } = harness();
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm1') });
	state.applyQueueOp({ op: 'line.add', entry: entry('q2', 'm2') });
	handlePlayerCommand({ cmd: 'play' }, deps);
	handleTelemetry({ entryId: 'q1', positionSec: 100, ended: true }, deps);
	expect(state.playback.currentEntryId).toBe('q2');
});

test('an ended with no entry id is ignored: it cannot skip the singer without naming them', () => {
	// An id-less `ended` was a free skip for any frame that reached handleTelemetry (BE-07). The TV stamps every
	// frame (src/lib/tv/telemetry.ts), so only a frame that names nobody loses its effect.
	const { state, deps } = harness();
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm1') });
	state.applyQueueOp({ op: 'line.add', entry: entry('q2', 'm2') });
	handlePlayerCommand({ cmd: 'play' }, deps);
	handleTelemetry({ positionSec: 100, ended: true }, deps);
	expect(state.playback.currentEntryId).toBe('q1');
	expect(state.entries.find((e) => e.id === 'q1')!.status).toBe('playing');
});

test('a stale position frame naming the outgoing entry after an advance does NOT move the playhead', () => {
	// The outgoing <audio> for q1 fires one more ontimeupdate across the round-trip and slot swap: a POSITION
	// frame naming an entry that is no longer current. Written unconditionally it lands on q2 (positionSec=87)
	// and is fed back to the TV as a seek target, starting the next singer 87s in.
	const { state, deps } = harness();
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm1') });
	state.applyQueueOp({ op: 'line.add', entry: entry('q2', 'm2') });
	handlePlayerCommand({ cmd: 'play' }, deps); // q1 playing
	handleTelemetry({ entryId: 'q1', positionSec: 87.4 }, deps);
	expect(state.playback.positionSec).toBe(87.4); // a live frame for the current entry still tracks (sub-second kept)

	// Advance to q2 (its own play resets positionSec to 0).
	handleTelemetry({ entryId: 'q1', positionSec: 100, ended: true }, deps);
	expect(state.playback.currentEntryId).toBe('q2');
	expect(state.playback.positionSec).toBe(0);

	// The stale trailing position frame from q1's outgoing <audio> — no longer current. Must be dropped.
	handleTelemetry({ entryId: 'q1', positionSec: 87.4 }, deps);
	expect(state.playback.positionSec).toBe(0); // NOT 87 — q2 does not inherit q1's playhead
	expect(state.playback.currentEntryId).toBe('q2');
});

test('a position frame for the current entry still updates position (guard hoist does not break the live path)', () => {
	const { state, deps } = harness();
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm1') });
	handlePlayerCommand({ cmd: 'play' }, deps);
	handleTelemetry({ entryId: 'q1', positionSec: 42.7 }, deps);
	expect(state.playback.positionSec).toBe(42.7); // broadcast position keeps sub-second precision
});

test('#3586: a playing TV that falls 0.3 s off where its last report put it is told to the room; on time it is not', () => {
	const { published, state, deps } = harness();
	let now = 1_000_000;
	deps.now = () => now;
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm1') });
	handlePlayerCommand({ cmd: 'play' }, deps);
	const told = () => published.filter((e) => e.type === 'playback:state').length;
	handleTelemetry({ entryId: 'q1', positionSec: 10, playing: true }, deps);
	const base = told();
	now += 500;
	handleTelemetry({ entryId: 'q1', positionSec: 9, playing: true }, deps); // under a second since: not yet
	now += 1_000;
	handleTelemetry({ entryId: 'q1', positionSec: 11.5, playing: true }, deps); // on time
	expect(told()).toBe(base);
	now += 1_500;
	handleTelemetry({ entryId: 'q1', positionSec: 12.5, playing: true }, deps); // 0.5 s behind 13
	expect(told()).toBe(base + 1);
	now += 1_000;
	handleTelemetry({ entryId: 'q1', positionSec: 13.5, playing: true }, deps); // on time from the new anchor
	expect(told()).toBe(base + 1);
});

test("#4226: a song's first report past 0 moves the room's playhead onto the TV's, in one broadcast, once", () => {
	const { published, state, deps } = harness();
	let now = 1_000_000;
	deps.now = () => now;
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm1') });
	handlePlayerCommand({ cmd: 'play' }, deps);
	const told = () => published.filter((e) => e.type === 'playback:state').length;
	const base = told();
	const moved = state.headRev;
	// A dead file's 0 moves nothing.
	handleTelemetry({ entryId: 'q1', positionSec: 0, playing: true, headRev: moved }, deps);
	expect([told(), state.headRev]).toEqual([base, moved]);
	// The TV's audio started 90 ms after the play: 0.16 s in, 0.25 s after it.
	now += 250;
	handleTelemetry({ entryId: 'q1', positionSec: 0.16, playing: true, headRev: moved }, deps);
	expect(state.headRev).toBeGreaterThan(moved);
	expect([state.playback.positionSec, state.positionAt]).toEqual([0.16, now]);
	expect(told()).toBe(base + 1);
	now += 1_000;
	// On time from the TV's anchor.
	handleTelemetry({ entryId: 'q1', positionSec: 1.16, playing: true, headRev: state.headRev }, deps);
	expect(told()).toBe(base + 1);
});

test("#4226: a song's first report with no headRev makes no playhead move (headRev), only every report's position update", () => {
	const { state, deps } = harness();
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm1') });
	handlePlayerCommand({ cmd: 'play' }, deps);
	handlePlayerCommand({ cmd: 'seek', positionSec: 90, entryId: 'q1' }, deps);
	const seek = state.headRev;
	handleTelemetry({ entryId: 'q1', positionSec: 0.2, playing: true }, deps);
	expect(state.headRev).toBe(seek);
});

test('#3586: where the TV really paused is told to the room once; a paused report at the held place is not', () => {
	const { published, state, deps } = harness();
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm1') });
	handlePlayerCommand({ cmd: 'play' }, deps);
	handleTelemetry({ entryId: 'q1', positionSec: 10, playing: true }, deps);
	handlePlayerCommand({ cmd: 'pause' }, deps);
	const told = () => published.filter((e) => e.type === 'playback:state').length;
	const base = told();
	handleTelemetry({ entryId: 'q1', positionSec: 10.2, paused: true }, deps);
	expect(state.playback.positionSec).toBe(10.2);
	expect(told()).toBe(base + 1);
	handleTelemetry({ entryId: 'q1', positionSec: 10.2, paused: true }, deps);
	expect(told()).toBe(base + 1);
});

test('#4207: a report the TV sent before a seek reached it, arriving after the seek, neither moves nor stamps the playhead', () => {
	// Pause, seek and play inside ~100 ms (word-fill:224, tv-seek:59): the TV's reports from before the seek are still on
	// the wire when core takes it, and each one wrote the old place back over the seek.
	const { state, deps } = harness();
	deps.now = () => 1_000_000;
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm1') });
	handlePlayerCommand({ cmd: 'play' }, deps);
	const before = state.headRev;
	handleTelemetry({ entryId: 'q1', positionSec: 5, playing: true, headRev: before }, deps);
	expect(state.playback.positionSec).toBe(5);

	handlePlayerCommand({ cmd: 'seek', positionSec: 30, entryId: 'q1' }, deps);
	expect(state.headRev).toBeGreaterThan(before);
	// Sent under the old move, heard after the seek: where the TV was, not where the room is.
	handleTelemetry({ entryId: 'q1', positionSec: 5.25, playing: true, headRev: before }, deps);
	expect(state.playback.positionSec).toBe(30);
	expect(state.positionAt).toBeNull();
	handleTelemetry({ entryId: 'q1', positionSec: 5.3, paused: true, headRev: before }, deps);
	expect(state.playback.positionSec).toBe(30);

	// Once the seek reached the TV, its reports carry it and count again.
	handleTelemetry({ entryId: 'q1', positionSec: 30.25, playing: true, headRev: state.headRev }, deps);
	expect(state.playback.positionSec).toBe(30.25);
	expect(state.positionAt).toBe(1_000_000);
});

test('#4650: an ended or failed the TV sent before a Restart reached it skips nothing; one under it advances', () => {
	const { state, deps } = harness();
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm1') });
	state.applyQueueOp({ op: 'line.add', entry: entry('q2', 'm2') });
	handlePlayerCommand({ cmd: 'play' }, deps);
	const before = state.headRev;
	handlePlayerCommand({ cmd: 'restart', entryId: 'q1' }, deps);
	expect(state.headRev).toBeGreaterThan(before);

	handleTelemetry({ entryId: 'q1', positionSec: 180, ended: true, headRev: before }, deps);
	handleTelemetry({ entryId: 'q1', positionSec: 180, failed: true, headRev: before }, deps);
	expect(state.playback.currentEntryId).toBe('q1');

	handleTelemetry({ entryId: 'q1', positionSec: 180, ended: true, headRev: state.headRev }, deps);
	expect(state.playback.currentEntryId).toBe('q2');
});

test("#4419: a play on a song already playing moves nothing, so neither the TV nor the phones go back to the last report's place", () => {
	// Two phones tapping Play on a resume: the second lands on a playing room. Moving `headRev` there made the TV read a
	// seek to its last report's place, up to a report behind the audio.
	const { state, deps } = harness();
	deps.now = () => 1_000_000;
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm1') });
	handlePlayerCommand({ cmd: 'play' }, deps); // the intro
	handlePlayerCommand({ cmd: 'play' }, deps); // Start: the song plays
	handleTelemetry({ entryId: 'q1', positionSec: 10, playing: true, headRev: state.headRev }, deps);
	const at = { headRev: state.headRev, positionSec: state.playback.positionSec, positionAt: state.positionAt };
	expect(state.playback.isPlaying).toBe(true);
	handlePlayerCommand({ cmd: 'play' }, deps);
	expect({ headRev: state.headRev, positionSec: state.playback.positionSec, positionAt: state.positionAt }).toEqual(at);
	// A play after a pause still starts it again.
	handlePlayerCommand({ cmd: 'pause' }, deps);
	handlePlayerCommand({ cmd: 'play' }, deps);
	expect(state.playback.isPlaying).toBe(true);
});

test('an id-less position frame keeps legacy behaviour (older TV unaffected)', () => {
	const { state, deps } = harness();
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm1') });
	handlePlayerCommand({ cmd: 'play' }, deps);
	handleTelemetry({ positionSec: 33.3 }, deps);
	expect(state.playback.positionSec).toBe(33.3); // no id -> still applied (sub-second kept)
});

test('a dropped id-less ended warns once per process, not once per frame', async () => {
	// The latch is module state, so a fresh instance of player.ts is imported: another test in this process may
	// already have tripped the shared one.
	const fresh: typeof import('$lib/server/realtime/player') = await import(
		`../../../../src/lib/server/realtime/player.ts?warn-once=${Date.now()}`
	);
	const { state, deps } = harness();
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm1') });
	fresh.handlePlayerCommand({ cmd: 'play' }, deps);
	const warned: unknown[] = [];
	const warn = spyOn(console, 'warn').mockImplementation((...args: unknown[]) => void warned.push(args));
	try {
		fresh.handleTelemetry({ positionSec: 100, ended: true }, deps);
		fresh.handleTelemetry({ positionSec: 100, ended: true }, deps);
	} finally {
		warn.mockRestore();
	}
	expect(warned).toHaveLength(1);
	expect(state.playback.currentEntryId).toBe('q1');
});
