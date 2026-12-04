// Crates as the wire sees them (03 D-09): CrateSummary and Crate, built from the rows and the library, plus who may
// see which and the Undo tokens. See docs/SERVER.md#crates.
import type { EncoreApp } from '../app';
import type { Crate, CrateItem, CrateItemsOp, CrateSummary, PersonRef, Phase, Song } from '../../contract';
import { songOf } from '../realtime/room-snapshot';
import type { CrateItemRow, CrateRow } from './repository';

/** D-09: a guest's Discover shows a crate only with this many songs it can play. */
const MIN_READY = 3;
/** D-42: Delete crate, then Undo while the toast is up; the item ops' tokens live as long. */
const UNDO_MS = 10_000;
const RESTORE_USE = 'crate.restore';
const ITEMS_UNDO_USE = 'crate.items.undo';

/** With no host every guest may make crates, so creation alone is capped: per singer, and per room. Edits are not. */
const CREATES_PER_MINUTE = 60;
export const ROOM_CRATE_CEILING = 200;
const recentCreates = new Map<string, number[]>();

/** Why this singer may not make a crate now, or null when they may. Counts the create when it is allowed. */
export function createRefusal(app: EncoreApp, singerId: string): 'rate_limited' | 'ceiling' | null {
	const now = app.now();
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

export function byOf(app: EncoreApp, singerId: string | null): PersonRef | undefined {
	const s = singerId ? app.singers.byId(singerId) : null;
	if (!s) return undefined;
	return s.personId ? { singerId: s.id, personId: s.personId } : { singerId: s.id };
}

/** An item whose song left the library drops out of the crate's reads. */
function build(app: EncoreApp, row: CrateRow, order: number, rows: CrateItemRow[]) {
	const songs: Song[] = [];
	const items: CrateItem[] = [];
	for (const it of rows) {
		const media = app.mediaById.get(it.mediaId);
		if (!media || app.pendingDeletes.has(media.id)) continue;
		const song = songOf(media);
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
		featured: app.rooms.featured(app.activeRoomId).crateId === row.id,
		...(by && { by })
	};
	return { summary, items, songs };
}

/** Every live crate of the room, in its order. */
export function roomCrates(app: EncoreApp): CrateSummary[] {
	const rows = app.crates.list(app.activeRoomId);
	const all = app.crates.itemsOf(rows.map((r) => r.id));
	return rows.map(
		(row, i) =>
			build(
				app,
				row,
				i,
				all.filter((it) => it.crateId === row.id)
			).summary
	);
}

/** What one crate's page shows. */
export function crateOf(app: EncoreApp, row: CrateRow): Crate {
	const order = app.crates.list(app.activeRoomId).findIndex((c) => c.id === row.id);
	const { summary, items, songs } = build(app, row, order, app.crates.itemsOf([row.id]));
	return { ...summary, items, songs };
}

export const summaryOf = (app: EncoreApp, id: string) => roomCrates(app).find((c) => c.id === id)!;

/** D-09: Discover's list, for everyone who may not edit crates and for `?for=browse`. */
export const browsable = (c: CrateSummary) => !c.hidden && c.readyCount >= MIN_READY;

/** H-10's sheet (`?for=feature`): every non-hidden crate, for an actor who may edit crates; else the browse list.
 *  The featured crate comes first on both. */
export function cratesFor(all: CrateSummary[], mode: 'browse' | 'feature', canEdit: boolean): CrateSummary[] {
	const shown = mode === 'feature' && canEdit ? all.filter((c) => !c.hidden) : all.filter(browsable);
	return [...shown.filter((c) => c.featured), ...shown.filter((c) => !c.featured)];
}

/** Soft-delete the room's crate; the token brings it back within UNDO_MS. Null when there is no such crate. */
export function deleteCrate(app: EncoreApp, id: string): { undo: string; row: CrateRow } | null {
	const row = app.crates.remove(app.activeRoomId, id, app.now());
	return row ? { undo: app.signer.sign(RESTORE_USE, { id }, UNDO_MS), row } : null;
}

/** Undo a delete. Null for an expired, used, forged or another crate's token. */
export function restoreCrate(app: EncoreApp, id: string, token: unknown): CrateRow | null {
	if (!app.signer.take<{ id: string }>(token, RESTORE_USE, (t) => t.id === id)) return null;
	return app.crates.restore(app.activeRoomId, id, app.now());
}

/** The op's result, with the token for its inverse (ids and indexes only: tokens are signed, not encrypted). The
 *  inverse is spent by D-42's `{ op: 'undo' }` (ENC-API-142). */
export type ItemsResult =
	| { ok: true; items: CrateItem[]; undo: string }
	| { ok: false; status: 400 | 404 | 409; code: 'bad_request' | 'not_found' | 'duplicate' };

export function applyItemsOp(app: EncoreApp, row: CrateRow, op: CrateItemsOp): ItemsResult {
	const now = app.now();
	let inverse: unknown;
	if (op.op === 'add') {
		const media = app.mediaById.get(op.songId);
		if (!media || app.pendingDeletes.has(media.id)) return { ok: false, status: 404, code: 'not_found' };
		const item = app.crates.addItem(row.id, media.id, now);
		if (!item) return { ok: false, status: 409, code: 'duplicate' };
		inverse = { op: 'remove', itemId: item.id };
	} else if (op.op === 'remove') {
		const gone = app.crates.removeItem(row.id, op.itemId, now);
		if (!gone) return { ok: false, status: 404, code: 'not_found' };
		inverse = { op: 'add', songId: gone.item.mediaId, toIndex: gone.index };
	} else {
		const from = app.crates.moveItem(row.id, op.itemId, op.toIndex, now);
		if (from === 'not_found') return { ok: false, status: 404, code: 'not_found' };
		if (from === 'bad_index') return { ok: false, status: 400, code: 'bad_request' };
		inverse = { op: 'move', itemId: op.itemId, toIndex: from };
	}
	const undo = app.signer.sign(ITEMS_UNDO_USE, { crateId: row.id, inverse }, UNDO_MS);
	return { ok: true, items: crateOf(app, row).items, undo };
}

/** A body's op, or null when it is not one D-09 serves. */
export function parseItemsOp(body: Record<string, unknown>): CrateItemsOp | null {
	const str = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 64;
	if (body.op === 'add' && str(body.songId)) return { op: 'add', songId: body.songId as string };
	if (body.op === 'remove' && str(body.itemId)) return { op: 'remove', itemId: body.itemId as string };
	if (body.op === 'move' && str(body.itemId) && typeof body.toIndex === 'number')
		return { op: 'move', itemId: body.itemId as string, toIndex: body.toIndex };
	return null;
}
