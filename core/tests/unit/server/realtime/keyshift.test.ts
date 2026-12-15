// The `key` player command transposes a process (file) song, clamped to ±MAX_KEY_SHIFT,
// and resets to 0 on every song change. Refused on a YouTube iframe or a not-yet-ready file.
import { test, expect } from 'bun:test';
import { handlePlayerCommand } from '$lib/server/realtime/player';
import { AuthoritativeState } from '$lib/server/state/store';
import { type HubDeps } from '$lib/server/realtime/hub';
import { MAX_KEY_SHIFT, type Media, type QueueEntry, type ServerEvent, EMPTY_SONG_PROFILE } from '$lib/contract';

let _s = 0;
const entry = (id: string, mediaId: string): QueueEntry => ({
	id,
	mediaId,
	singerId: 's1',
	status: 'queued',
	rotationSeq: -1,
	addedAt: ++_s
});
const media = (id: string, over: Partial<Media> = {}): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'x',
	title: id,
	durationSec: 100,
	stemStatus: 'none',
	...over
});

function harness() {
	const published: ServerEvent[] = [];
	const state = new AuthoritativeState();
	const deps: HubDeps = {
		state,
		publish: (e) => published.push(e),
		// The singer's own phone: the playing song's key is its singer's alone (singer-owns-key.test.ts).
		actorSingerId: 's1',
		// m-file is a processed song; m-unprocessed has no instrumental; m-processing is still separating
		mediaById: new Map<string, Media>([
			[
				'm-file',
				media('m-file', {
					stemStatus: 'ready',
					lyricsStatus: 'ready',
					instrumentalRef: 'derived/stems/m-file-instrumental.wav',
					songProfile: EMPTY_SONG_PROFILE
				})
			],
			[
				'm-no-lyrics',
				media('m-no-lyrics', {
					stemStatus: 'ready',
					lyricsStatus: 'queued',
					instrumentalRef: 'derived/stems/m-no-lyrics-instrumental.wav',
					songProfile: EMPTY_SONG_PROFILE
				})
			],
			['m-iframe', media('m-iframe')],
			['m-processing', media('m-processing', { stemStatus: 'queued' })]
		])
	};
	return { published, state, deps };
}

test('key shifts a ready file song and broadcasts playback:state', () => {
	const { state, deps, published } = harness();
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm-file') });
	handlePlayerCommand({ cmd: 'play' }, deps);
	published.length = 0;

	handlePlayerCommand({ cmd: 'key', semitones: 3, entryId: 'q1' }, deps);
	expect(state.playback.keyShift).toBe(3);
	expect(published.some((e) => e.type === 'playback:state')).toBe(true);

	handlePlayerCommand({ cmd: 'key', semitones: -2, entryId: 'q1' }, deps); // absolute target, not a delta
	expect(state.playback.keyShift).toBe(-2);
});

test('key is clamped to ±MAX_KEY_SHIFT', () => {
	const { state, deps } = harness();
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm-file') });
	handlePlayerCommand({ cmd: 'play' }, deps);

	handlePlayerCommand({ cmd: 'key', semitones: 99, entryId: 'q1' }, deps);
	expect(state.playback.keyShift).toBe(MAX_KEY_SHIFT);
	handlePlayerCommand({ cmd: 'key', semitones: -99, entryId: 'q1' }, deps);
	expect(state.playback.keyShift).toBe(-MAX_KEY_SHIFT);
});

/** #5755: a key or guide the song can't take is refused `stale` to its sender, never acked with nothing changed. */
function expectRefused(cmd: Parameters<typeof handlePlayerCommand>[0] & { cmd: 'key' | 'guide' }, mediaId: string) {
	const { state, deps, published } = harness();
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', mediaId) });
	// force it current even though not ready (held-slot edge)
	state.setPlayback({ currentEntryId: 'q1' });
	published.length = 0;
	const told: ServerEvent[] = [];
	expect(handlePlayerCommand(cmd, deps, (e) => told.push(e))).toBe('stale');
	expect(told).toEqual([{ type: 'player:stale', cmd: cmd.cmd }]);
	expect(published).toEqual([]);
	expect(state.playback.keyShift).toBe(0);
	return state;
}

test('key is refused on a YouTube iframe song (cannot re-pitch)', () => {
	expectRefused({ cmd: 'key', semitones: 4, entryId: 'q1' }, 'm-iframe');
});

test('key is refused on a file song whose stems are not ready yet', () => {
	expectRefused({ cmd: 'key', semitones: 4, entryId: 'q1' }, 'm-processing');
});

test('key applies on a separated song whose lyrics are being re-timed (#5755)', () => {
	const { state, deps } = harness();
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm-no-lyrics') });
	state.setPlayback({ currentEntryId: 'q1' });
	expect(handlePlayerCommand({ cmd: 'key', semitones: 1, entryId: 'q1' }, deps)).toBeNull();
	expect(state.playback.keyShift).toBe(1);
});

test('guide is refused on a song with no guide track', () => {
	const state = expectRefused({ cmd: 'guide', level: 0.5, entryId: 'q1' }, 'm-file');
	expect(state.playback.guideLevel).not.toBe(0.5);
});

test('keyShift resets to 0 when the song changes (skip)', () => {
	const { state, deps } = harness();
	state.applyQueueOp({ op: 'line.add', entry: entry('q1', 'm-file') });
	state.applyQueueOp({ op: 'line.add', entry: entry('q2', 'm-iframe') });
	handlePlayerCommand({ cmd: 'play' }, deps); // q1 (file)
	handlePlayerCommand({ cmd: 'key', semitones: 5, entryId: 'q1' }, deps);
	expect(state.playback.keyShift).toBe(5);

	handlePlayerCommand({ cmd: 'skip', entryId: 'q1' }, deps); // → q2, fresh song
	expect(state.playback.keyShift).toBe(0);
});
