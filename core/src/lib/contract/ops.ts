// The live room commands a socket `cmd` carries (03 D-04 to D-07, D-37, D-38) and their inbound guard (API-02).

export const REACTIONS = ['clap', 'love', 'fire', 'star', 'again'] as const;
export type ReactionKind = (typeof REACTIONS)[number];
/** NEW-01 (#5933): a cheer is a built-in or an emoji (stickers later); an emoji cheer carries its `emoji`. */
export type CheerKind = ReactionKind | 'emoji';
/** A cheer as a person last sent it: their recent row (NEW-01). */
export type SentCheer = { kind: ReactionKind } | { kind: 'emoji'; emoji: string };

// One RGI emoji, flags, keycaps and ZWJ sequences included. Built at run time: the `v` flag is newer than the TS target.
const RGI_EMOJI = new RegExp('^\\p{RGI_Emoji}$', 'v');
/** The longest emoji an op may carry, in UTF-16 units (the longest RGI ZWJ sequence is 35). */
const EMOJI_MAX = 40;
/** Exactly one emoji, nothing else: what an emoji cheer may carry. */
export const isCheerEmoji = (v: unknown): v is string =>
	typeof v === 'string' && v.length <= EMOJI_MAX && RGI_EMOJI.test(v);

export type DuetAsk = { kind: 'invite'; to: string } | { kind: 'open' };

export type PlaybackOp =
	| { op: 'play.pause' }
	| { op: 'play.resume' }
	| { op: 'play.restart' }
	/** `fromGap` (#5676, Skip a break): the skip of the outro, the gap after the last line (`fromGap` is the line
	 *  count). Refused `stale` unless the playhead is still in it. */
	| { op: 'play.skip'; turnId: string; fromGap?: number }
	| { op: 'play.end-mine'; turnId: string }
	/** `fromGap` (#5676, Skip a break): a skip of the intro or a solo, the gap before line `fromGap`. The server works
	 *  out where it lands (`lyric-gaps.ts skipLanding`), whatever `toSec` says, and refuses `stale` unless the playhead
	 *  is still in that gap. With `undo`, it is that skip's Undo: back to `toSec`, inside the same gap, while its next line
	 *  hasn't started, under the same lock as the skip. */
	| { op: 'play.seek'; turnId: string; toSec: number; fromGap?: number; undo?: boolean }
	| { op: 'play.key'; turnId: string; keyShift: number }
	| { op: 'play.guide'; turnId: string; level: number | null };

/** NEW-08: the most cheers one `react` op carries; a held stream batches into a few ops a second. */
export const CHEERS_PER_OP = 8;
/** `n` (NEW-08): cheers of one kind, 1 to `CHEERS_PER_OP`; absent is one tap. `emoji` (NEW-01): present exactly
 *  when `kind` is `emoji`. */
export type ReactOp = { op: 'react'; turnId: string; kind: CheerKind; emoji?: string; n?: number };

export type DuetOp =
	| { op: 'duet.invite'; turnId: string; to: string }
	/** #4515: ask to sing someone else's waiting turn with them; its singer answers with accept or decline. */
	| { op: 'duet.ask'; turnId: string }
	| { op: 'duet.open'; turnId: string }
	| { op: 'duet.accept'; turnId: string }
	| { op: 'duet.decline'; turnId: string }
	| { op: 'duet.leave'; turnId: string };

export const UNDO_KINDS = ['move', 'remove', 'play-next', 'step-out', 'move-mine', 'swap', 'skip'] as const;
export type UndoKind = (typeof UNDO_KINDS)[number];

export interface UndoToken {
	id: string;
	kind: UndoKind;
	turnId: string;
	/** Neighbours at the time, not a snapshot; for 'move-mine', the neighbours among your own turns. */
	before: { prevId: string | null; nextId: string | null };
	/** Kind 'swap' only. */
	prevSongId?: string;
	epochNowTurnId: string | null;
	/** Server-signed, so it can't be forged. */
	expiresAt: string;
}

export type RoomOp =
	| {
			op: 'line.add';
			turnId: string;
			songId: string;
			keyShift?: number;
			guideLevel?: number | null;
			partner?: DuetAsk;
			/** NEW-07: added from this playlist of the caller's, which then sorts first. */
			playlistId?: string;
	  }
	| { op: 'line.move'; turnId: string; toIndex: number }
	| { op: 'line.move-mine'; turnId: string; toMineIndex: number }
	| { op: 'line.remove'; turnId: string }
	| { op: 'line.play-next'; turnId: string }
	| { op: 'line.let-others-first'; turnId: string }
	// `dropTurnId`: G-25's "Sing {title} instead" takes the later turn that held the song out in the same op (#5439).
	| { op: 'line.swap'; turnId: string; songId: string; dropTurnId?: string }
	| { op: 'line.undo'; undo: UndoToken }
	| { op: 'turn.prefs'; turnId: string; keyShift: number; guideLevel: number | null }
	| { op: 'turn.retry'; turnId: string }
	| { op: 'turn.ready'; turnId: string; ready: boolean }
	| { op: 'line.step-out' }
	| { op: 'line.step-in' }
	| { op: 'turn.for-room'; turnId: string; on: boolean }
	| { op: 'turn.surprise'; turnId: string; on: boolean }
	| PlaybackOp
	| ReactOp
	| DuetOp;

type Parse = (v: unknown) => { ok: true; value: unknown } | { ok: false };
type Shape = Record<string, { parse: Parse; optional?: boolean }>;

const ok = (value: unknown) => ({ ok: true as const, value });
const BAD = { ok: false as const };
const is =
	(test: (v: unknown) => boolean): Parse =>
	(v) =>
		test(v) ? ok(v) : BAD;

/** An id is a UUID, a ULID or a short prefixed one; anything longer is not one, and nothing should hold it (#4664). */
const ID_MAX = 64;
/** An Undo's `id` is a signed token, longer than an id: the signer's own bound (`signed-token.ts`). */
const TOKEN_MAX = 4096;
const isId = (v: unknown, max = ID_MAX) => typeof v === 'string' && v.length > 0 && v.length <= max;
const id = is((v) => isId(v));
const token = is((v) => isId(v, TOKEN_MAX));
const idOrNull = is((v) => v === null || isId(v));
const bool = is((v) => typeof v === 'boolean');
const int = is((v) => Number.isInteger(v));
const index = is((v) => Number.isInteger(v) && (v as number) >= 0);
const seconds = is((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0);
const level = is((v) => v === null || (typeof v === 'number' && Number.isFinite(v)));
const oneOf = (set: readonly string[]) => is((v) => typeof v === 'string' && set.includes(v));
const cheerCount = is((v) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= CHEERS_PER_OP);

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Copies only the fields `shape` names, so unknown fields are dropped; any wrong type fails the whole object. */
function parseShape(v: unknown, shape: Shape): Record<string, unknown> | null {
	if (!isObject(v)) return null;
	const out: Record<string, unknown> = {};
	for (const [key, field] of Object.entries(shape)) {
		if (v[key] === undefined) {
			if (field.optional) continue;
			return null;
		}
		const r = field.parse(v[key]);
		if (!r.ok) return null;
		out[key] = r.value;
	}
	return out;
}

const nested =
	(shape: Shape): Parse =>
	(v) => {
		const r = parseShape(v, shape);
		return r ? ok(r) : BAD;
	};

const duetAsk: Parse = (v) => {
	if (!isObject(v)) return BAD;
	if (v.kind === 'open') return ok({ kind: 'open' });
	if (v.kind === 'invite') return nested({ kind: { parse: oneOf(['invite']) }, to: { parse: id } })(v);
	return BAD;
};

const undoToken = nested({
	id: { parse: token },
	kind: { parse: oneOf(UNDO_KINDS) },
	turnId: { parse: id },
	before: { parse: nested({ prevId: { parse: idOrNull }, nextId: { parse: idOrNull } }) },
	prevSongId: { parse: id, optional: true },
	epochNowTurnId: { parse: idOrNull },
	expiresAt: { parse: id }
});

const turn = { turnId: { parse: id } };

const OP_SHAPES: Record<RoomOp['op'], Shape> = {
	'line.add': {
		...turn,
		songId: { parse: id },
		keyShift: { parse: int, optional: true },
		guideLevel: { parse: level, optional: true },
		partner: { parse: duetAsk, optional: true },
		playlistId: { parse: id, optional: true }
	},
	'line.move': { ...turn, toIndex: { parse: index } },
	'line.move-mine': { ...turn, toMineIndex: { parse: index } },
	'line.remove': turn,
	'line.play-next': turn,
	'line.let-others-first': turn,
	'line.swap': { ...turn, songId: { parse: id }, dropTurnId: { parse: id, optional: true } },
	'line.undo': { undo: { parse: undoToken } },
	'turn.prefs': { ...turn, keyShift: { parse: int }, guideLevel: { parse: level } },
	'turn.retry': turn,
	'turn.ready': { ...turn, ready: { parse: bool } },
	'line.step-out': {},
	'line.step-in': {},
	'turn.for-room': { ...turn, on: { parse: bool } },
	'turn.surprise': { ...turn, on: { parse: bool } },
	'play.pause': {},
	'play.resume': {},
	'play.restart': {},
	'play.skip': { ...turn, fromGap: { parse: index, optional: true } },
	'play.end-mine': turn,
	'play.seek': {
		...turn,
		toSec: { parse: seconds },
		fromGap: { parse: index, optional: true },
		undo: { parse: bool, optional: true }
	},
	'play.key': { ...turn, keyShift: { parse: int } },
	'play.guide': { ...turn, level: { parse: level } },
	react: {
		...turn,
		kind: { parse: oneOf([...REACTIONS, 'emoji']) },
		emoji: { parse: is(isCheerEmoji), optional: true },
		n: { parse: cheerCount, optional: true }
	},
	'duet.invite': { ...turn, to: { parse: id } },
	'duet.ask': turn,
	'duet.open': turn,
	'duet.accept': turn,
	'duet.decline': turn,
	'duet.leave': turn
};

/** The inbound guard for a `cmd` frame's `op`: a clean `RoomOp`, or null for the caller's `bad_request`. */
export function parseRoomOp(v: unknown): RoomOp | null {
	if (!isObject(v) || typeof v.op !== 'string' || !Object.hasOwn(OP_SHAPES, v.op)) return null;
	const name = v.op as RoomOp['op'];
	const fields = parseShape(v, OP_SHAPES[name]);
	// An emoji cheer names its emoji, and a built-in names none.
	if (fields && name === 'react' && (fields.kind === 'emoji') !== (fields.emoji !== undefined)) return null;
	return fields ? ({ op: name, ...fields } as RoomOp) : null;
}
