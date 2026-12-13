// Crates as the wire sees them (03 D-09): CrateSummary and Crate, built from the rows and the library, plus who may
// see which and the Undo tokens. See docs/SERVER.md#crates.
import type { CratesDeps } from './deps';
import type { Crate, CrateItem, CrateItemsOp, CrateSummary, PersonRef, Phase, Song } from '../../contract';
import { MAX_ADD_MANY } from '../../contract/crates';
import { songOf } from '../realtime/room-snapshot';
import { secretMediaFor } from '../realtime/surprise';
import { heldWithoutMaker } from '../songs/held';
import { perApp } from '../per-app';
import type { CrateItemRow, CrateRow } from './repository';
// featured.ts reads this module's lists too; both sides only call each other's functions, never at load.
import { setFeaturedSlot, unfeatureIf } from './featured';
import { failedTonight } from '../songs/failed-tonight';

/** D-09: a guest's Discover shows a crate only with this many songs it can play. */
const MIN_READY = 3;
/** D-42: Delete crate, then Undo while the toast is up; the item ops' tokens live as long. */
export const UNDO_MS = 10_000;
const RESTORE_USE = 'crate.restore';
const ITEMS_UNDO_USE = 'crate.items.undo';

/** With no host every guest may make crates, so creation alone is capped: per singer, and per room. Edits are not. */
const CREATES_PER_MINUTE = 60;
export const ROOM_CRATE_CEILING = 200;
const createsOf = perApp('crates.recentCreates', () => new Map<string, number[]>());

/** Why this singer may not make a crate now, or null when they may. Counts the create when it is allowed. */
export function createRefusal(app: CratesDeps, singerId: string): 'rate_limited' | 'ceiling' | null {
	const now = app.now();
	const recentCreates = createsOf(app);
	const recent = (recentCreates.get(singerId) ?? []).filter((t) => now - t < 60_000);
	if (recent.length) recentCreates.set(singerId, recent);
	else recentCreates.delete(singerId);
	if (recent.length >= CREATES_PER_MINUTE) return 'rate_limited';
	// Deleted crates count until the daily sweep, so create-then-delete cannot grow the table past it either.
	if (app.crates.countAll(app.activeRoomId) >= ROOM_CRATE_CEILING) return 'ceiling';
	recentCreates.set(singerId, [...recent, now]);
	return null;
}

const PHASES: readonly Phase[] = ['warmup', 'peak', 'late'];
export const isPhase = (p: unknown): p is Phase => PHASES.includes(p as Phase);

export function byOf(app: CratesDeps, singerId: string | null): PersonRef | undefined {
	const s = singerId ? app.singers.byId(singerId) : null;
	if (!s) return undefined;
	return s.personId ? { singerId: s.id, personId: s.personId } : { singerId: s.id };
}

/** Whether `viewer` sees this song in a crate: in the library, not being deleted, and not another singer's Surprise
 *  (#4084, #4544). No viewer (the TV, the room's own picks) sees no one's. */
function shownTo(app: CratesDeps, viewer: string | undefined): (mediaId: string) => boolean {
	const secret = secretMediaFor(app.state.entries, viewer);
	return (id) => playable(app, id) && !secret.has(id);
}

/** An item whose song left the library, or that `viewer` may not see, drops out of the crate's reads. */
function build(app: CratesDeps, row: CrateRow, order: number, rows: CrateItemRow[], shown: (id: string) => boolean) {
	const songs: Song[] = [];
	const items: CrateItem[] = [];
	for (const it of rows) {
		const media = app.mediaById.get(it.mediaId);
		if (!media || !shown(media.id)) continue;
		// A song whose making failed can't be made tonight (D-11), and one nothing can make is held (D-12), as Search and
		// the song sheet say.
		const song = heldWithoutMaker(
			songOf(media, () => failedTonight(app, media.id)),
			app.workerHub.canMake()
		);
		songs.push(song);
		items.push({ id: it.id, songId: song.id, position: items.length });
	}
	const by = byOf(app, row.createdBy);
	const summary: CrateSummary = {
		id: row.id,
		name: row.name,
		phase: row.phase,
		hidden: row.hidden,
		order,
		count: items.length,
		readyCount: songs.filter((s) => s.state !== 'cant').length,
		readyNow: songs.filter((s) => s.state === 'ready').length,
		featured: app.rooms.featured(app.activeRoomId).crateId === row.id,
		...(by && { by })
	};
	return { summary, items, songs };
}

/** Every live crate of the room, in its order, as `viewer` sees them. */
export function roomCrates(app: CratesDeps, viewer: string | undefined): CrateSummary[] {
	const rows = app.crates.list(app.activeRoomId);
	const all = app.crates.itemsOf(rows.map((r) => r.id));
	const shown = shownTo(app, viewer);
	return rows.map(
		(row, i) =>
			build(
				app,
				row,
				i,
				all.filter((it) => it.crateId === row.id),
				shown
			).summary
	);
}

/** What one crate's page shows `viewer`. */
export function crateOf(app: CratesDeps, row: CrateRow, viewer: string | undefined): Crate {
	const order = app.crates.list(app.activeRoomId).findIndex((c) => c.id === row.id);
	const { summary, items, songs } = build(app, row, order, app.crates.itemsOf([row.id]), shownTo(app, viewer));
	return { ...summary, items, songs };
}

/** G-08's page: its songs with `sung`, as Search's carry it (C2's "Sung 6× here"), from one read of the play log. */
export function withSung(app: CratesDeps, crate: Crate): Crate {
	const plays = new Map(app.playLog.topSongs(Number.MAX_SAFE_INTEGER).map((p) => [p.mediaId, p.plays]));
	const songs = crate.songs.map((s) => {
		const sung = plays.get(s.id);
		return sung ? { ...s, sung } : s;
	});
	return { ...crate, songs };
}

export const summaryOf = (app: CratesDeps, id: string, viewer: string | undefined) =>
	roomCrates(app, viewer).find((c) => c.id === id)!;

/** D-09: Discover's list, for everyone who may not edit crates and for `?for=browse`. */
export const browsable = (c: CrateSummary) => !c.hidden && featurable(c);

/** D-09: a crate is featured by hand only with 3 ready songs (H-10). */
export const featurable = (c: CrateSummary) => c.readyCount >= MIN_READY;

/** H-10's sheet (`?for=feature`): every non-hidden crate, for an actor who may edit crates; else the browse list.
 *  The featured crate comes first on both. */
export function cratesFor(all: CrateSummary[], mode: 'browse' | 'feature', canEdit: boolean): CrateSummary[] {
	return allCrates(mode === 'feature' && canEdit ? all.filter((c) => !c.hidden) : all.filter(browsable));
}

/** What a restore token carries: the crate, and when it was the featured one, who featured it and what took the slot. */
interface Restore {
	id: string;
	featured?: { by: string | null; next: string | null };
}

/** D-42 C-12: every crate, featured first, then the room's order. */
export const allCrates = (all: CrateSummary[]): CrateSummary[] => [
	...all.filter((c) => c.featured),
	...all.filter((c) => !c.featured)
];

/** Soft-delete the room's crate and stop featuring it; the token brings it back within UNDO_MS. Null when there is no
 *  such crate. */
export function deleteCrate(app: CratesDeps, id: string): { undo: string; row: CrateRow } | null {
	const room = app.activeRoomId;
	const was = app.rooms.featured(room);
	const row = app.crates.remove(room, id, app.now());
	if (!row) return null;
	unfeatureIf(app, id);
	const data: Restore =
		was.crateId === id ? { id, featured: { by: was.by, next: app.rooms.featured(room).crateId } } : { id };
	return { undo: app.signer.sign(RESTORE_USE, data, UNDO_MS), row };
}

/** Undo a delete: the crate, its items and, D-42, its featured state, when nothing else has been featured since. Null
 *  for an expired, used, forged or another crate's token. */
export function restoreCrate(app: CratesDeps, id: string, token: unknown): CrateRow | null {
	const data = app.signer.take<Restore>(token, RESTORE_USE, (t) => t.id === id);
	if (!data) return null;
	const row = app.crates.restore(app.activeRoomId, id, app.now());
	const f = data.featured;
	if (row && f && app.rooms.featured(app.activeRoomId).crateId === f.next) setFeaturedSlot(app, id, f.by);
	return row;
}

/** The op's result, with the token for its inverse (ids and indexes only: tokens are signed, not encrypted). The
 *  inverse is spent by D-42's `{ op: 'undo' }`. */
export type ItemsResult =
	| { ok: true; items: CrateItem[]; undo: string }
	| { ok: false; status: 400 | 404 | 409 | 410; code: 'bad_request' | 'not_found' | 'duplicate' | 'undo_expired' };

/** What an Undo does, signed into its token: take these items out, put this song back at its index, or move back. */
type Inverse =
	| { op: 'remove'; itemIds: string[] }
	| { op: 'add'; songId: string; toIndex: number }
	| { op: 'move'; itemId: string; toIndex: number };

const playable = (app: CratesDeps, id: string) => app.mediaById.has(id) && !app.pendingDeletes.has(id);

export function applyItemsOp(
	app: CratesDeps,
	row: CrateRow,
	op: CrateItemsOp,
	viewer: string | undefined
): ItemsResult {
	const now = app.now();
	// Another singer's Surprise is a song this phone has not got, as song detail says (#4569).
	const sees = shownTo(app, viewer);
	let inverse: Inverse;
	if (op.op === 'add') {
		if (!sees(op.songId)) return { ok: false, status: 404, code: 'not_found' };
		const item = app.crates.addItem(row.id, op.songId, now);
		if (!item) return { ok: false, status: 409, code: 'duplicate' };
		inverse = { op: 'remove', itemIds: [item.id] };
	} else if (op.op === 'add-many') {
		// In the given order at the end; a song already in the crate or not in the library is skipped, not an error:
		// the response's `items` is the truth.
		const added = op.songIds.flatMap((id) => (sees(id) ? [app.crates.addItem(row.id, id, now)] : []));
		inverse = { op: 'remove', itemIds: added.flatMap((it) => (it ? [it.id] : [])) };
	} else if (op.op === 'remove') {
		const gone = app.crates.removeItem(row.id, op.itemId, now);
		if (!gone) return { ok: false, status: 404, code: 'not_found' };
		inverse = { op: 'add', songId: gone.item.mediaId, toIndex: gone.index };
	} else if (op.op === 'move') {
		// `toIndex` is a place in the crate as this phone sees it (`build`): the item goes where the shown one at that
		// place is in the stored list (#3892).
		const stored = app.crates.itemsOf([row.id]);
		const shown = stored.filter((it) => sees(it.mediaId));
		const at = Number.isInteger(op.toIndex) ? shown[op.toIndex] : undefined;
		if (!at) return { ok: false, status: 400, code: 'bad_request' };
		const from = app.crates.moveItem(
			row.id,
			op.itemId,
			stored.findIndex((it) => it.id === at.id),
			now
		);
		if (from === 'not_found') return { ok: false, status: 404, code: 'not_found' };
		if (from === 'bad_index') return { ok: false, status: 400, code: 'bad_request' };
		inverse = { op: 'move', itemId: op.itemId, toIndex: from };
	} else {
		const spent = app.signer.take<{ crateId: string; inverse: Inverse }>(
			op.undo,
			ITEMS_UNDO_USE,
			(t) => t.crateId === row.id
		);
		if (!spent) return { ok: false, status: 410, code: 'undo_expired' };
		inverse = undoInverse(app, row.id, spent.inverse, now);
	}
	const undo = app.signer.sign(ITEMS_UNDO_USE, { crateId: row.id, inverse }, UNDO_MS);
	return { ok: true, items: crateOf(app, row, viewer).items, undo };
}

/** Applies an Undo against the crate as it is now, as D-04 does for the line: an item already gone stays gone, a
 *  song comes back at its index or the end, a move goes back to its index or the nearest one. Returns the inverse of
 *  what it did, so the answer's token is a redo. */
function undoInverse(app: CratesDeps, crateId: string, inv: Inverse, now: number): Inverse {
	const length = () => app.crates.itemsOf([crateId]).length;
	if (inv.op === 'remove') {
		const gone = inv.itemIds.flatMap((id) => {
			const r = app.crates.removeItem(crateId, id, now);
			return r ? [r] : [];
		});
		// The redo puts one song back where it was. shortcut: undoing an add-many offers no redo (an empty token).
		return gone.length === 1
			? { op: 'add', songId: gone[0]!.item.mediaId, toIndex: gone[0]!.index }
			: { op: 'remove', itemIds: [] };
	}
	if (inv.op === 'add') {
		const item = playable(app, inv.songId) ? app.crates.addItem(crateId, inv.songId, now) : null;
		if (!item) return { op: 'remove', itemIds: [] };
		app.crates.moveItem(crateId, item.id, Math.min(inv.toIndex, length() - 1), now);
		return { op: 'remove', itemIds: [item.id] };
	}
	const from = app.crates.moveItem(crateId, inv.itemId, Math.max(0, Math.min(inv.toIndex, length() - 1)), now);
	return typeof from === 'number' ? { op: 'move', itemId: inv.itemId, toIndex: from } : { op: 'remove', itemIds: [] };
}

/** A body's op, or null when it is not one D-09 or D-42 serves. */
export function parseItemsOp(body: Record<string, unknown>): CrateItemsOp | null {
	const str = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 64;
	if (body.op === 'add' && str(body.songId)) return { op: 'add', songId: body.songId as string };
	if (body.op === 'add-many') {
		const ids = body.songIds;
		if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_ADD_MANY || !ids.every(str)) return null;
		return { op: 'add-many', songIds: ids as string[] };
	}
	if (body.op === 'remove' && str(body.itemId)) return { op: 'remove', itemId: body.itemId as string };
	if (body.op === 'move' && str(body.itemId) && typeof body.toIndex === 'number')
		return { op: 'move', itemId: body.itemId as string, toIndex: body.toIndex };
	// Tokens are longer than an id; bounded so a body cannot hand the signer a huge string.
	if (body.op === 'undo' && typeof body.undo === 'string' && body.undo.length > 0 && body.undo.length <= 2048)
		return { op: 'undo', undo: body.undo };
	return null;
}
