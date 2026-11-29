// "Surprise song" (#1463). Who may hide a song (its singer, never the host or another guest), and that nothing the
// server sends anyone else names it until it starts: every queue frame, the resync, the TV's Up next (its prefetch),
// a song's live status, `/api/library` and the empty search. Each leak path is its own test, and each checks the whole
// serialised frame for any trace of the song, not one field.
import { test, expect } from 'bun:test';
import { handleQueueCommand, syncEvent, validateCommand, type HubDeps } from '$lib/server/realtime/hub';
import { nowPlayingEvent, reconcileOnReady } from '$lib/server/realtime/player';
import {
	SURPRISE_HOLD_MS,
	SurpriseHolds,
	fanOut,
	maskLibrary,
	redactFor,
	secretMediaFor,
	surpriseStub
} from '$lib/server/realtime/surprise';
import { AuthoritativeState } from '$lib/server/state/store';
import { openDb } from '$lib/server/db/index';
import { runMigrations, hydrate } from '$lib/server/db/migrate';
import { sqlitePersistence } from '$lib/server/state/persistence';
import { grabsSource, queueIdle } from '$lib/server/media/up-for-grabs';
import { snapshot } from '$lib/tv/catalog';
import {
	EMPTY_SONG_PROFILE,
	SURPRISE_TITLE,
	applyOp,
	isSurpriseStub,
	surpriseStubId,
	type ClientCommand,
	type Media,
	type QueueEntry,
	type QueueOp,
	type ServerEvent
} from '$lib/contract';

/** The hidden song, with every field that could name it set to something findable. */
const SECRET: Media = {
	id: 'm-secret',
	source: 'youtube',
	sourceRef: 'vid-SECRET',
	title: 'Bohemian Rhapsody',
	artist: 'Queen Official',
	artistCanonical: 'Queen',
	titleCanonical: 'Bohemian Rhapsody',
	durationSec: 354,
	thumbnail: 'https://i.ytimg.com/vi/vid-SECRET/mqdefault.jpg',
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: 'derived/stems/m-secret-instrumental.flac',
	vocalsRef: 'derived/stems/m-secret-vocals.flac',
	guideMixRef: 'derived/stems/m-secret-guide.flac',
	lyricsRef: 'derived/lyrics/m-secret.json',
	songProfile: EMPTY_SONG_PROFILE
};
const OPEN: Media = {
	id: 'm-open',
	source: 'youtube',
	sourceRef: 'vid-open',
	title: 'Open Song',
	durationSec: 200,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: 'derived/stems/m-open-instrumental.flac',
	songProfile: EMPTY_SONG_PROFILE
};

/** Anything in a frame that would name the hidden song. */
const TRACES = [
	'm-secret',
	'vid-SECRET',
	'Bohemian',
	'Queen',
	'mqdefault',
	'm-secret-instrumental',
	'm-secret-vocals',
	'm-secret-guide',
	'lyrics/m-secret'
];
function leaks(frames: ServerEvent[] | string[]): string[] {
	const text = frames.map((f) => (typeof f === 'string' ? f : JSON.stringify(f))).join('\n');
	return TRACES.filter((t) => text.includes(t));
}

let _seq = 0;
const entry = (id: string, singerId: string, over: Partial<QueueEntry> = {}): QueueEntry => ({
	id,
	mediaId: 'm-open',
	singerId,
	status: 'queued',
	rotationSeq: _seq,
	addedAt: ++_seq,
	...over
});

function harness(entries: QueueEntry[], actorSingerId = 'theo') {
	const state = new AuthoritativeState();
	state.hydrate(entries, null);
	const sent: ServerEvent[] = [];
	const mediaById = new Map([
		['m-secret', SECRET],
		['m-open', OPEN]
	]);
	const deps: HubDeps = { state, publish: (e) => sent.push(e), mediaById, actorSingerId };
	return { state, deps, sent, mediaById };
}

let _op = 0;
const cmd = (op: QueueOp): ClientCommand => ({ clientOpId: `c${++_op}`, op });
const surprise = (id: string, on: boolean): QueueOp => ({ op: 'surprise', id, on });

/** Theo's surprise waits behind Maya's open song. */
function room(actor = 'theo') {
	return harness([entry('maya1', 'maya'), entry('theo1', 'theo', { mediaId: 'm-secret', surprise: true })], actor);
}
const view = (h: ReturnType<typeof harness>, e: ServerEvent, viewer: string | undefined) =>
	redactFor(e, h.state.entries, viewer, h.mediaById);

// ---- who may hide it ----------------------------------------------------------------------------------------------

test('the singer hides and shows their own waiting song; the flag is absolute', () => {
	const h = harness([entry('a', 'theo', { mediaId: 'm-secret' })]);
	expect(handleQueueCommand(cmd(surprise('a', true)), h.deps)).not.toBeNull();
	expect(h.state.entries[0]?.surprise).toBe(true);
	handleQueueCommand(cmd(surprise('a', true)), h.deps);
	expect(h.state.entries[0]?.surprise).toBe(true);
	handleQueueCommand(cmd(surprise('a', false)), h.deps);
	expect(h.state.entries[0]?.surprise).toBe(false);
});

test('nobody else may: not another guest, and not the host either', () => {
	const h = harness([entry('a', 'theo')], 'maya');
	expect(validateCommand(cmd(surprise('a', true)), h.deps)).toBe('only the singer can change this');
	h.deps.actorIsHost = () => true;
	expect(validateCommand(cmd(surprise('a', true)), h.deps)).toBe('only the singer can change this');
});

test('only a waiting song, only a boolean, and only a known entry', () => {
	const h = harness([entry('a', 'theo', { status: 'playing' })]);
	expect(validateCommand(cmd(surprise('a', true)), h.deps)).toBe('that song is not waiting');
	expect(applyOp(h.state.entries as QueueEntry[], surprise('a', true))[0]?.surprise).toBeUndefined();
	const q = harness([entry('a', 'theo')]);
	expect(validateCommand(cmd({ op: 'surprise', id: 'a', on: 'yes' as unknown as boolean }), q.deps)).toBe(
		'invalid on: yes'
	);
	expect(validateCommand(cmd(surprise('ghost', true)), q.deps)).toBe('unknown entry: ghost');
});

test('the singer may add a song as a surprise, and a re-sent add keeps the server’s flag', () => {
	const h = harness([]);
	const add = (over: Partial<QueueEntry>) =>
		cmd({ op: 'add', entry: entry('a', 'theo', { mediaId: 'm-secret', ...over }) });
	handleQueueCommand(add({ surprise: true }), h.deps);
	expect(h.state.entries[0]?.surprise).toBe(true);
	handleQueueCommand(add({ surprise: false }), h.deps);
	expect(h.state.entries[0]?.surprise).toBe(true);
});

test('the host can still remove a surprise song they cannot see', () => {
	const h = room('maya');
	h.deps.actorIsHost = () => true;
	expect(handleQueueCommand(cmd({ op: 'remove', id: 'theo1' }), h.deps)).not.toBeNull();
	expect(h.state.entries.map((e) => e.id)).toEqual(['maya1']);
});

test('it survives a reboot, and a row written before the column reads as no surprise', () => {
	const { db } = openDb(':memory:');
	runMigrations(db);
	const state = new AuthoritativeState(sqlitePersistence(db, 'room1'));
	state.hydrate([entry('a', 'theo', { surprise: true }), entry('b', 'maya')], null);
	state.flushNow();
	const rows = hydrate(db, 'room1').entries;
	expect(rows.find((e) => e.id === 'a')?.surprise).toBe(true);
	expect(rows.find((e) => e.id === 'b')?.surprise).toBe(false);
});

// ---- what everyone else is told -----------------------------------------------------------------------------------

test('queue:patch: another phone gets the stand-in, with no trace of the song; the singer gets the song', () => {
	const h = room();
	const patch = handleQueueCommand(cmd(surprise('theo1', true)), h.deps)!;
	const maya = view(h, patch, 'maya');
	expect(leaks(maya)).toEqual([]);
	const sent = maya[0] as Extract<ServerEvent, { type: 'queue:patch' }>;
	const row = sent.patch.entries!.find((e) => e.id === 'theo1')!;
	expect(row.mediaId).toBe(surpriseStubId('theo1'));
	expect(sent.patch.media!.find((m) => m.id === row.mediaId)?.title).toBe(SURPRISE_TITLE);
	// Everything else in the frame is untouched: Maya's own song and the singer's name.
	expect(sent.patch.entries!.find((e) => e.id === 'maya1')?.mediaId).toBe('m-open');
	expect(row.singerId).toBe('theo');
	expect(view(h, patch, 'theo')).toEqual([patch]);
});

test('queue:patch ops: an add or a Pick another of a hidden turn names only the stub', () => {
	const h = harness([entry('maya1', 'maya')]);
	const added = handleQueueCommand(
		cmd({ op: 'add', entry: entry('theo1', 'theo', { mediaId: 'm-secret', surprise: true }) }),
		h.deps
	)!;
	expect(leaks(view(h, added, 'maya'))).toEqual([]);
	h.mediaById.set('m-other', { ...SECRET, id: 'm-other' });
	const swapped = handleQueueCommand(
		cmd({ op: 'replace-media', id: 'theo1', mediaId: 'm-other', keyShift: 0 }),
		h.deps
	)!;
	expect(JSON.stringify(view(h, swapped, 'maya'))).not.toContain('m-other');
	expect(leaks(view(h, swapped, 'maya'))).toEqual([]);
});

test('queue:sync (a phone’s hello): the same stand-in, so a reload cannot read the song', () => {
	const h = room();
	const sync = syncEvent(h.state, h.deps);
	expect(leaks([sync])).not.toEqual([]);
	expect(leaks(view(h, sync, 'maya'))).toEqual([]);
	expect(leaks(view(h, sync, undefined))).toEqual([]);
	expect(view(h, sync, 'theo')).toEqual([sync]);
});

test('the TV and the Up next board: nowplaying’s upNext is the stand-in, so the TV prefetches nothing of it', () => {
	const h = harness([entry('theo1', 'theo', { mediaId: 'm-secret', surprise: true })]);
	const np = nowPlayingEvent(h.deps);
	expect(np.upNext?.id).toBe('theo1');
	const tv = view(h, np, undefined)[0] as Extract<ServerEvent, { type: 'nowplaying:changed' }>;
	expect(tv.upNext?.mediaId).toBe(surpriseStubId('theo1'));
	expect(leaks([tv])).toEqual([]);
});

test('the stand-in carries the song’s readiness and nothing that loads, links or names', () => {
	const stub = surpriseStub({ id: 'theo1' }, SECRET);
	expect(isSurpriseStub(stub)).toBe(true);
	// The TV's slots take only snapshots, and a stand-in is none: its hidden slot warms nothing.
	expect(snapshot(stub)).toBeNull();
	expect(snapshot(SECRET)?.id).toBe('m-secret');
	expect(stub.stemStatus).toBe('ready');
	expect(stub.lyricsStatus).toBe('ready');
	expect(stub.thumbnail).toBeUndefined();
	expect(stub.lyricsRef).toBeUndefined();
	expect(leaks([JSON.stringify(stub)])).toEqual([]);
	expect(
		surpriseStub({ id: 'theo1' }, { ...SECRET, stemStatus: 'queued', instrumentalRef: undefined }).stemStatus
	).toBe('queued');
});

test('media:status: a hidden song’s progress goes out under its turn’s stub, and its failure row is the stub', () => {
	const h = room();
	const status: ServerEvent = { type: 'media:status', mediaId: 'm-secret', status: 'separating', pct: 40 };
	const maya = view(h, status, 'maya');
	expect(maya).toEqual([{ ...status, mediaId: surpriseStubId('theo1') }]);
	const failed: ServerEvent = { type: 'media:status', mediaId: 'm-secret', status: 'failed', pct: 0, media: SECRET };
	expect(leaks(view(h, failed, 'maya'))).toEqual([]);
	expect(view(h, failed, 'theo')).toEqual([failed]);
});

test('a song both hidden and queued openly by someone else keeps its open row and gains the stub', () => {
	const h = harness([
		entry('maya1', 'maya', { mediaId: 'm-secret' }),
		entry('theo1', 'theo', { mediaId: 'm-secret', surprise: true })
	]);
	const status: ServerEvent = { type: 'media:status', mediaId: 'm-secret', status: 'aligning', pct: 80 };
	expect(view(h, status, 'ana').map((e) => (e as { mediaId: string }).mediaId)).toEqual([
		'm-secret',
		surpriseStubId('theo1')
	]);
});

test('Everyone’s up: a surprise marked for the room is still a surprise', () => {
	const h = harness([entry('theo1', 'theo', { mediaId: 'm-secret', surprise: true, forRoom: true })]);
	expect(leaks(view(h, syncEvent(h.state, h.deps), 'maya'))).toEqual([]);
});

test('the reveal: once it starts, every frame names it, to everyone', () => {
	const h = harness([entry('theo1', 'theo', { mediaId: 'm-secret', surprise: true })]);
	reconcileOnReady(h.deps);
	expect(h.state.entries[0]?.status).toBe('playing');
	const patch = h.sent.find((e) => e.type === 'queue:patch')!;
	expect(view(h, patch, 'maya')).toEqual([patch]);
	expect(view(h, nowPlayingEvent(h.deps), undefined)[0]).toMatchObject({ current: { mediaId: 'm-secret' } });
});

test('fanOut: each socket gets its own view, serialised once per view, the TV with the guests', () => {
	const h = room();
	const got = new Map<string, string[]>();
	const sock = (name: string, viewer: string | undefined) => ({
		viewer,
		send: (f: string) => got.set(name, [...(got.get(name) ?? []), f])
	});
	const sync = syncEvent(h.state, h.deps);
	fanOut(sync, h.state.entries, h.mediaById, [sock('theo', 'theo'), sock('maya', 'maya'), sock('tv', undefined)]);
	expect(leaks(got.get('theo')!)).not.toEqual([]);
	expect(leaks(got.get('maya')!)).toEqual([]);
	expect(got.get('tv')).toEqual(got.get('maya'));
});

// ---- the HTTP routes ----------------------------------------------------------------------------------------------

test('/api/library: out of the catalog, and in flight only under the stub, except to its singer', () => {
	const h = room();
	const processing = [{ media: SECRET, status: 'separating', pct: 10 }];
	const maya = maskLibrary([SECRET, OPEN], processing, ['m-secret'], h.state.entries, 'maya', h.mediaById);
	expect(maya.library.map((m) => m.id)).toEqual(['m-open']);
	expect(maya.processing.map((p) => p.media.id)).toEqual([surpriseStubId('theo1')]);
	expect(maya.noMakerFailed).toEqual([surpriseStubId('theo1')]);
	expect(leaks([JSON.stringify(maya)])).toEqual([]);
	const theo = maskLibrary([SECRET, OPEN], processing, ['m-secret'], h.state.entries, 'theo', h.mediaById);
	expect(theo.library.map((m) => m.id)).toEqual(['m-secret', 'm-open']);
});

test('/api/search with no words: a surprise is not among the just-added songs', () => {
	const h = room();
	expect([...secretMediaFor(h.state.entries, undefined)]).toEqual(['m-secret']);
	expect([...secretMediaFor(harness([entry('a', 'theo', { mediaId: 'm-secret' })]).state.entries, undefined)]).toEqual(
		[]
	);
});

test('an unmade surprise, before its turn lands: its progress is the singer’s alone, from the first frame', () => {
	// Sing on an unmade song asks for it to be made BEFORE the add, so no entry says "surprise" yet: the hold does.
	const h = harness([entry('maya1', 'maya')]);
	const holds = new SurpriseHolds();
	holds.hold('m-secret', 'theo', 1_000);
	const live = holds.live(1_000);
	const status: ServerEvent = {
		type: 'media:status',
		mediaId: 'm-secret',
		status: 'separating',
		pct: 0,
		requestedBy: 'theo'
	};
	expect(redactFor(status, h.state.entries, 'maya', h.mediaById, live)).toEqual([]);
	expect(redactFor(status, h.state.entries, undefined, h.mediaById, live)).toEqual([]);
	expect(redactFor(status, h.state.entries, 'theo', h.mediaById, live)).toEqual([status]);
	// The in-flight list and the empty search hold it back too.
	const lib = maskLibrary([OPEN], [{ media: SECRET }], [], h.state.entries, 'maya', h.mediaById, live);
	expect(lib.processing).toEqual([]);
	expect([...secretMediaFor(h.state.entries, undefined, live)]).toEqual(['m-secret']);
	// A refused add leaves nothing held for good: the hold lapses.
	expect(holds.live(1_000 + SURPRISE_HOLD_MS).size).toBe(0);
});

test('a hold never hides a song someone else queued openly', () => {
	const h = harness([entry('maya1', 'maya', { mediaId: 'm-secret' })]);
	const holds = new Map([['m-secret', 'theo']]);
	const status: ServerEvent = { type: 'media:status', mediaId: 'm-secret', status: 'aligning', pct: 50 };
	expect(redactFor(status, h.state.entries, 'ana', h.mediaById, holds)).toEqual([status]);
});

test('Up for grabs: never offered while a surprise waits, so the lobby cannot name it', () => {
	const h = room();
	expect(queueIdle(h.state)).toBe(false);
	const grabs = grabsSource({
		enabled: () => true,
		idle: () => queueIdle(h.state),
		pick: () => [{ mediaId: 'm-secret', title: SECRET.title, artist: '' }],
		stillOffered: () => true,
		now: () => 0
	});
	expect(grabs()).toBeUndefined();
	expect(leaks(view(h, syncEvent(h.state, { ...h.deps, upForGrabs: grabs }), undefined))).toEqual([]);
});

test('with no surprise waiting, every frame is passed through as it is', () => {
	const h = harness([entry('a', 'theo', { mediaId: 'm-secret' })]);
	const sync = syncEvent(h.state, h.deps);
	expect(view(h, sync, 'maya')).toEqual([sync]);
});
