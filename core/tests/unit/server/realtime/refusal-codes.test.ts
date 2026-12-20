// #3956: every hub refusal carries its D-01 code, so rewording a `reason` can never change the code the phone reads.
import { expect, test } from 'bun:test';
import { runQueueCommand, type HubDeps } from '$lib/server/realtime/hub';
import { commandRefusal } from '$lib/server/realtime/queue-refusals';
import { handlePlayerCommand } from '$lib/server/realtime/player';
import type { Refusal } from '$lib/server/realtime/refusal';
import { AuthoritativeState } from '$lib/server/state/store';
import type { ErrorCode } from '$lib/contract/errors';
import type { HostState } from '$lib/contract/roles';
import { EMPTY_SONG_PROFILE, type ClientCommand, type Media, type QueueEntry, type QueueOp } from '$lib/contract';

const media = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'x',
	title: id,
	durationSec: 100,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	songProfile: EMPTY_SONG_PROFILE
});

const e = (id: string, singerId: string, i: number, over: Partial<QueueEntry> = {}): QueueEntry => ({
	id,
	mediaId: 'm1',
	singerId,
	status: 'queued',
	rotationSeq: i,
	addedAt: i + 1,
	...over
});

const HOST = { by: { singerId: 'maya' }, since: '', locks: [], all: true } as HostState;

/** Maya sings `live`; waiting: Theo's `held` (On deck), Ana's `ana1` and `ana2`, and `extra` per row. */
function room(actor: string | undefined, over: Partial<HubDeps> = {}, extra: QueueEntry[] = []): HubDeps {
	const state = new AuthoritativeState();
	state.hydrate([e('live', 'maya', 0), e('held', 'theo', 1), e('ana1', 'ana', 2), e('ana2', 'ana', 3), ...extra], null);
	const mediaById = new Map(['m1', 'm2', 'banned'].map((id) => [id, media(id)]));
	mediaById.set('cooking', { ...media('cooking'), stemStatus: 'queued', instrumentalRef: undefined });
	const deps: HubDeps = { state, publish: () => {}, mediaById, actorSingerId: 'maya' };
	handlePlayerCommand({ cmd: 'play' }, deps);
	return { ...deps, actorSingerId: actor, bannedShame: (id) => (id === 'banned' ? 'builtin' : null), ...over };
}

// Ana's turns hold m1, so her new one takes m2 (one song once per singer, #5329).
const add = (over: Partial<QueueEntry> = {}): QueueOp => ({
	op: 'line.add',
	entry: e('new', 'ana', 9, { mediaId: 'm2', ...over })
});
const locked = { roomGate: () => ({ ok: false, code: 'locked', host: HOST }) } as Partial<HubDeps>;
const unjoined = { roomGate: () => ({ ok: false, code: 'not_joined' }) } as Partial<HubDeps>;
const whoCanSkip = { getSettings: () => ({ room: { whoCanSkip: 'singer' } }) } as unknown as Partial<HubDeps>;
const pick = (id: string, retries: number) => e(id, 'ana', 4, { status: 'picking', retries });

type Row = [
	name: string,
	op: unknown,
	code: ErrorCode,
	reason: string,
	setup?: { actor?: string | null; over?: Partial<HubDeps>; extra?: QueueEntry[]; detail?: Record<string, string> }
];

// prettier-ignore
const ROWS: Row[] = [
	['malformed command', undefined, 'bad_request', 'malformed command'],
	['missing clientOpId', 'no-id', 'bad_request', 'missing clientOpId'],
	['malformed op', 'no-op', 'bad_request', 'malformed op'],
	['not joined', { op: 'line.remove', id: 'ana1' }, 'not_joined', 'join the room first', { actor: null }],
	['add: missing entry id', add({ id: '' }), 'bad_request', 'missing entry id'],
	['add: missing singerId', add({ singerId: '' }), 'bad_request', 'missing singerId'],
	['add: someone else`s singerId', add({ singerId: 'theo' }), 'bad_request', 'singerId does not match'],
	['add: unknown media', add({ mediaId: 'nope' }), 'bad_request', 'unknown media: nope'],
	['add: id taken', add({ id: 'held' }), 'bad_request', 'entry id already taken: held'],
	['add: banned', add({ mediaId: 'banned' }), 'song_banned', 'that song is banned: builtin', { detail: { shame: 'builtin' } }],
	['add: invalid addedAt', add({ addedAt: NaN }), 'bad_request', 'invalid addedAt'],
	['add: invalid status', add({ status: 'playing' }), 'bad_request', 'invalid status: playing'],
	['add: missing partner', add({ duet: { state: 'invited', to: '' } }), 'bad_request', 'missing duet partner'],
	['add: invite yourself', add({ duet: { state: 'invited', to: 'ana' } }), 'bad_request', 'you cannot invite yourself'],
	['add: unknown singer', add({ duet: { state: 'invited', to: 'zed' } }), 'bad_request', 'unknown singer: zed'],
	['add: invalid duet', add({ duet: { state: 'joined' } }), 'bad_request', 'invalid duet: joined'],
	['add: invalid keyShift', add({ keyShift: 99 }), 'bad_request', 'invalid keyShift: 99'],
	['add: invalid guideLevel', add({ guideLevel: 7 }), 'bad_request', 'invalid guideLevel: 7'],
	['duet.expire', { op: 'duet.expire', id: 'ana1' }, 'bad_request', 'duet.expire is server-owned'],
	['status', { op: 'status', id: 'ana1', status: 'done' }, 'bad_request', 'status is server-owned'],
	['play-failed', { op: 'play-failed', id: 'ana1' }, 'bad_request', 'play-failed is server-owned'],
	['unknown op', { op: 'obliterate' }, 'bad_request', 'unknown op: obliterate'],
	['duet: unknown entry', { op: 'duet.open', id: 'ghost' }, 'stale', 'unknown entry: ghost'],
	['duet: not yours', { op: 'duet.open', id: 'held' }, 'not_yours', 'only the singer can change this entry'],
	['duet: not waiting', { op: 'duet.open', id: 'live' }, 'stale', 'that song is not waiting', { actor: 'maya' }],
	['duet: ask over', { op: 'duet.decline', id: 'ana1' }, 'stale', 'that duet ask is over'],
	['mine: unknown entry', { op: 'line.move-mine', id: 'ghost', toSeq: 0 }, 'stale', 'unknown entry: ghost'],
	['mine: invalid toSeq', { op: 'line.move-mine', id: 'ana1', toSeq: 1.5 }, 'bad_request', 'invalid toSeq: 1.5'],
	['mine: not yours', { op: 'line.move-mine', id: 'held', toSeq: 0 }, 'not_yours', 'only the singer can change this entry'],
	['mine: not waiting', { op: 'line.move-mine', id: 'live', toSeq: 0 }, 'stale', 'that song is not waiting', { actor: 'maya' }],
	['mine: failed turn', { op: 'line.move-mine', id: 'pick', toSeq: 0 }, 'bad_request', 'a failed turn cannot move', { extra: [pick('pick', 0)], detail: { reason: 'failed_turn' } }],
	['mine: on deck held', { op: 'line.move-mine', id: 'ana2', toSeq: 0 }, 'stale', 'on deck is held: held', { extra: [e('cook', 'ana', 0.5, { mediaId: 'cooking' })] }],
	['entry: unknown entry', { op: 'line.remove', id: 'ghost' }, 'stale', 'unknown entry: ghost'],
	['entry: invalid toIdx', { op: 'line.move', id: 'ana1', toIdx: 1.5 }, 'bad_request', 'invalid toIdx: 1.5'],
	['entry: not waiting', { op: 'line.move', id: 'live', toIdx: 0 }, 'stale', 'that song is not waiting', { actor: 'maya' }],
	['swap: someone else`s picking turn', { op: 'line.swap', id: 'pick', mediaId: 'm2', keyShift: 0 }, 'not_yours', 'only the singer can change this entry', { actor: 'theo', extra: [pick('pick', 0)] }],
	['swap: unknown media', { op: 'line.swap', id: 'ana1', mediaId: 'nope', keyShift: 0 }, 'bad_request', 'unknown media: nope'],
	['swap: banned', { op: 'line.swap', id: 'ana1', mediaId: 'banned', keyShift: 0 }, 'song_banned', 'that song is banned: builtin', { detail: { shame: 'builtin' } }],
	['swap: not waiting', { op: 'line.swap', id: 'live', mediaId: 'm2', keyShift: 0 }, 'stale', 'only a waiting turn can change song', { actor: 'maya' }],
	['swap: missing keyShift', { op: 'line.swap', id: 'ana1', mediaId: 'm2' }, 'bad_request', 'missing keyShift'],
	['swap: invalid keyShift', { op: 'line.swap', id: 'ana1', mediaId: 'm2', keyShift: 99 }, 'bad_request', 'invalid keyShift: 99'],
	['swap: someone else`s guide', { op: 'line.swap', id: 'ana1', mediaId: 'm2', keyShift: 0, guideLevel: 0.5 }, 'not_yours', 'only the singer can change this entry', { actor: 'theo' }],
	['swap: failed twice', { op: 'line.swap', id: 'pick', mediaId: 'm1', keyShift: 0 }, 'bad_request', 'this song failed twice; pick another', { extra: [pick('pick', 1)] }],
	['entry: singer-only skip', { op: 'line.remove', id: 'live' }, 'not_yours', 'only the singer can skip this song', { actor: 'theo', over: whoCanSkip }],
	['entry: locked', { op: 'line.remove', id: 'ana1' }, 'locked', 'The host locked this.', { actor: 'theo', over: locked }],
	['entry: gate not joined', { op: 'line.remove', id: 'ana1' }, 'not_joined', 'join the room first', { actor: 'theo', over: unjoined }],
	['entry: on deck held', { op: 'line.move', id: 'ana2', toIdx: 0 }, 'stale', 'on deck is held: held'],
	['on deck: unknown entry', { op: 'turn.retry', id: 'ghost' }, 'stale', 'unknown entry: ghost'],
	['on deck: not yours', { op: 'turn.retry', id: 'ana1' }, 'not_yours', 'only the singer can change this entry', { actor: 'theo' }],
	['on deck: not waiting', { op: 'turn.prefs', id: 'live', keyShift: 0, guideLevel: null }, 'stale', 'that song is not waiting', { actor: 'maya' }],
	['prefs: missing field', { op: 'turn.prefs', id: 'ana1', keyShift: 0 }, 'bad_request', 'missing keyShift or guideLevel'],
	['prefs: invalid keyShift', { op: 'turn.prefs', id: 'ana1', keyShift: 99, guideLevel: null }, 'bad_request', 'invalid keyShift: 99'],
	['retry: not held', { op: 'turn.retry', id: 'ana1' }, 'stale', 'this turn is not held'],
	['retry: failed twice', { op: 'turn.retry', id: 'pick' }, 'bad_request', 'this song failed twice; pick another', { extra: [pick('pick', 1)] }],
	['not yet: invalid toIdx', { op: 'line.let-others-first', id: 'ana1', toIdx: 0 }, 'bad_request', 'invalid toIdx: 0'],
	['not yet: nobody behind', { op: 'line.let-others-first', id: 'ana1', toIdx: -1 }, 'stale', 'invalid toIdx: -1'],
	['not yet: own song', { op: 'line.let-others-first', id: 'ana1', toIdx: 2 }, 'bad_request', 'that is your own song'],
	['for-room: unknown entry', { op: 'turn.for-room', id: 'ghost', on: true }, 'stale', 'unknown entry: ghost'],
	['for-room: not yours', { op: 'turn.for-room', id: 'held', on: true }, 'not_yours', 'only the singer can change this entry'],
	['for-room: not waiting', { op: 'turn.for-room', id: 'live', on: true }, 'stale', 'that song is not waiting', { actor: 'maya' }],
	['for-room: invalid on', { op: 'turn.for-room', id: 'ana1', on: 'yes' }, 'bad_request', 'invalid on: yes'],
	['surprise: unknown entry', { op: 'turn.surprise', id: 'ghost', on: true }, 'stale', 'unknown entry: ghost'],
	['surprise: not yours', { op: 'turn.surprise', id: 'held', on: true }, 'not_yours', 'only the singer can change this entry'],
	['surprise: not waiting', { op: 'turn.surprise', id: 'live', on: true }, 'stale', 'that song is not waiting', { actor: 'maya' }],
	['surprise: invalid on', { op: 'turn.surprise', id: 'ana1', on: 'yes' }, 'bad_request', 'invalid on: yes'],
	['ready: unknown entry', { op: 'turn.ready', id: 'ghost', ready: true }, 'stale', 'unknown entry: ghost'],
	['ready: not yours', { op: 'turn.ready', id: 'held', ready: true }, 'not_yours', 'only the singer can change this entry'],
	['ready: invalid ready', { op: 'turn.ready', id: 'ana1', ready: 'yes' }, 'bad_request', 'invalid ready: yes'],
	['ready: not waiting', { op: 'turn.ready', id: 'live', ready: true }, 'stale', 'that song is not waiting', { actor: 'maya' }],
	['step out: on stage', { op: 'line.step-out', singerId: '', at: 0 }, 'forbidden', 'your song is on stage', { actor: 'maya', detail: { reason: 'on-stage' } }],
	['step out: nothing in line', { op: 'line.step-out', singerId: '', at: 0 }, 'stale', 'nothing to step out or in', { actor: 'jo' }],
	['step in: nothing out', { op: 'line.step-in', singerId: '' }, 'stale', 'nothing to step out or in']
];

const commandOf = (op: unknown): ClientCommand =>
	(op === undefined
		? undefined
		: op === 'no-id'
			? {}
			: op === 'no-op'
				? { clientOpId: 'c' }
				: { clientOpId: 'c', op }) as ClientCommand;

test.each(ROWS)('%s → %s', (_name, op, code, reason, setup = {}) => {
	const actor = setup.actor === null ? undefined : (setup.actor ?? 'ana');
	const refused = commandRefusal(commandOf(op), room(actor, setup.over, setup.extra));
	expect(refused).toEqual({
		code,
		reason: expect.stringContaining(reason),
		...(setup.detail ? { detail: setup.detail } : {})
	});
});

test('a refusal past validation carries its code too: the songs-per-guest limit, and a song that cannot be made', () => {
	const limit = { getSettings: () => ({ room: { songsPerGuest: 2 } }) } as unknown as Partial<HubDeps>;
	const over = runQueueCommand({ clientOpId: 'c', op: add() }, room('ana', limit));
	expect(over).toEqual({ refused: { code: 'pick_limit', reason: expect.any(String) } });
	const playing = runQueueCommand(
		{ clientOpId: 'c', op: add() },
		room('ana', { prepareAdd: () => ({ error: 'it is playing' }) })
	);
	expect(playing).toEqual({ refused: { code: 'bad_request', reason: 'it is playing' } });
	// #4743: the singer's cap says so to the phone, in `detail.reason`.
	const cap = { error: 'you already have 2 songs processing', reason: 'over-limit' };
	const capped = runQueueCommand({ clientOpId: 'c', op: add() }, room('ana', { prepareAdd: () => cap }));
	expect(capped).toEqual({
		refused: { code: 'bad_request', reason: cap.error, detail: { reason: 'over-limit' } }
	});
});

test('a refused player command returns its code: stale, the singer`s own, locked', () => {
	expect(handlePlayerCommand({ cmd: 'skip', entryId: 'held' }, room('ana'))).toBe('stale');
	expect(handlePlayerCommand({ cmd: 'skip', entryId: 'live' }, room('ana', whoCanSkip))).toBe('not_yours');
	expect(handlePlayerCommand({ cmd: 'pause' }, room('ana', locked))).toBe('locked');
	expect(handlePlayerCommand({ cmd: 'key', entryId: 'live', semitones: 1 }, room('ana', locked))).toBe('locked');
	expect(handlePlayerCommand({ cmd: 'pause' }, room('maya', locked))).toBeNull();
});

test('a refusal cannot be written without its code', () => {
	// @ts-expect-error `code` is required: a refusal with only a reason must not compile.
	const bare: Refusal = { reason: 'that song is not waiting' };
	expect(bare.reason).toBeDefined();
});
