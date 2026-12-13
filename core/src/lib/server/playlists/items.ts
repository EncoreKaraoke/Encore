// A playlist's items (03 D-08): add, remove, move and Undo, each replayed per `Idempotency-Key` for 10 min, so a
// queued edit sent again after a reconnect is applied once (01 AR-23c). See docs/SERVER.md#playlists.
import type { PlaylistsDeps } from './deps';
import { perApp } from '../per-app';
import type { ErrorCode, PlaylistItem, PlaylistItemOp } from '../../contract';
import { ulid } from '../../contract';
import type { HistoryOwner } from '../nights/repository';
import type { PlaylistItemRow, PlaylistRow } from './repository';
import { playlistOf } from './service';
import { secretMediaFor } from '../realtime/surprise';

/** An item op's reply, and the Undo token, live this long (D-08). */
export const ITEMS_TTL_MS = 10 * 60_000;
const UNDO_USE = 'playlist.items.undo';

type Inverse =
	| { kind: 'remove'; itemId: string }
	| { kind: 'put'; item: PlaylistItemRow; index: number }
	| { kind: 'move'; itemId: string; toIndex: number };

export type ItemsReply =
	{ ok: true; items: PlaylistItem[]; undo?: string } | { ok: false; status: number; code: ErrorCode };

const replies = perApp('playlist-items.replies', () => new Map<string, { reply: ItemsReply; until: number }>());
function replayed(app: PlaylistsDeps) {
	const map = replies(app);
	const now = app.now();
	for (const [k, r] of map) if (r.until <= now) map.delete(k);
	return map;
}

type Fail = Extract<ItemsReply, { ok: false }>;
const fail = (status: number, code: ErrorCode): Fail => ({ ok: false, status, code });

/** One op on the caller's own list, keyed `opId`: a repeat within ITEMS_TTL_MS gets the first reply back. */
export function itemOp(
	app: PlaylistsDeps,
	owner: HistoryOwner,
	row: PlaylistRow,
	op: PlaylistItemOp,
	opId: string
): ItemsReply {
	const key = `${row.id}\u0000${opId}`;
	const seen = replayed(app).get(key);
	if (seen) return seen.reply;
	const reply = apply(app, owner, row, op);
	replayed(app).set(key, { reply, until: app.now() + ITEMS_TTL_MS });
	return reply;
}

function apply(app: PlaylistsDeps, owner: HistoryOwner, row: PlaylistRow, op: PlaylistItemOp): ItemsReply {
	if (op.op === 'undo') {
		const t = app.signer.take<{ id: string; inverse: Inverse }>(op.undo, UNDO_USE, (d) => d.id === row.id);
		if (!t) return fail(410, 'undo_expired');
		const done = edit(app, row, t.inverse);
		return done.ok ? { ok: true, items: itemsOf(app, row, owner.singerId) } : done;
	}
	if (op.op === 'add') {
		const media = app.mediaById.get(op.songId);
		// Another singer's Surprise is a song this phone has not got, as song detail says (#4569).
		const secret = secretMediaFor(app.state.entries, owner.singerId);
		if (!media || app.pendingDeletes.has(media.id) || secret.has(media.id)) return fail(404, 'not_found');
		let inverse = null as Inverse | null;
		app.playlists.editItems(row.id, app.now(), (items) => {
			if (items.some((i) => i.mediaRefSource === media.source && i.mediaRef === media.sourceRef)) return false;
			const item: PlaylistItemRow = {
				id: ulid(app.now()),
				playlistId: row.id,
				mediaRefSource: media.source as PlaylistItemRow['mediaRefSource'],
				mediaRef: media.sourceRef,
				title: media.title,
				artist: media.artist ?? null,
				position: items.length,
				addedAt: app.now()
			};
			inverse = { kind: 'remove', itemId: item.id };
			return [...items, item];
		});
		if (!inverse) return fail(409, 'duplicate');
		return { ok: true, items: itemsOf(app, row, owner.singerId), undo: undoFor(app, row, inverse) };
	}
	const inverse = forward(app, row, op);
	// A remove of an item already gone leaves the list as asked: `ok` with no Undo, not `not_found`. Its replay after a
	// restart, whose first reply the memo lost, would otherwise read "Couldn't save" (#5277), as the line's does (#4603).
	if (!inverse.ok && op.op === 'remove' && inverse.code === 'not_found')
		return { ok: true, items: itemsOf(app, row, owner.singerId) };
	if (!inverse.ok) return inverse;
	return { ok: true, items: itemsOf(app, row, owner.singerId), undo: undoFor(app, row, inverse.inverse) };
}

/** A remove or a move, and the inverse that undoes it; `not_found` for an item that is not in this list. */
function forward(
	app: PlaylistsDeps,
	row: PlaylistRow,
	op: Extract<PlaylistItemOp, { op: 'remove' | 'move' }>
): { ok: true; inverse: Inverse } | Extract<ItemsReply, { ok: false }> {
	let inverse = null as Inverse | null;
	app.playlists.editItems(row.id, app.now(), (items) => {
		const at = items.findIndex((i) => i.id === op.itemId);
		if (at < 0) return false;
		const rest = items.filter((_, i) => i !== at);
		if (op.op === 'remove') {
			inverse = { kind: 'put', item: items[at]!, index: at };
			return rest;
		}
		inverse = { kind: 'move', itemId: op.itemId, toIndex: at };
		return insertAt(rest, items[at]!, op.toIndex);
	});
	return inverse ? { ok: true, inverse } : fail(404, 'not_found');
}

/** An inverse against the list as it is now: a removed item goes back at its old index, clamped to the length. */
function edit(app: PlaylistsDeps, row: PlaylistRow, inv: Inverse): { ok: true } | Extract<ItemsReply, { ok: false }> {
	if (inv.kind === 'remove') return okOr(forward(app, row, { op: 'remove', itemId: inv.itemId }));
	if (inv.kind === 'move') return okOr(forward(app, row, { op: 'move', itemId: inv.itemId, toIndex: inv.toIndex }));
	let put = false as boolean;
	app.playlists.editItems(row.id, app.now(), (items) => {
		// The same song added again meanwhile: the list already has it, so there is nothing to put back.
		if (items.some((i) => i.mediaRefSource === inv.item.mediaRefSource && i.mediaRef === inv.item.mediaRef))
			return false;
		put = true;
		return insertAt(items, inv.item, inv.index);
	});
	return put ? { ok: true } : fail(409, 'duplicate');
}

const okOr = (r: { ok: true } | Extract<ItemsReply, { ok: false }>) => (r.ok ? { ok: true as const } : r);

function insertAt(items: PlaylistItemRow[], item: PlaylistItemRow, index: number): PlaylistItemRow[] {
	const at = Math.max(0, Math.min(items.length, Math.trunc(index)));
	return [...items.slice(0, at), item, ...items.slice(at)];
}

const undoFor = (app: PlaylistsDeps, row: PlaylistRow, inverse: Inverse) =>
	app.signer.sign(UNDO_USE, { id: row.id, inverse }, ITEMS_TTL_MS);

const itemsOf = (app: PlaylistsDeps, row: PlaylistRow, viewer: string) => playlistOf(app, row, viewer).items;

/** The op in a request body, or null when it is not one (API-02). */
export function parseItemOp(v: Record<string, unknown>): PlaylistItemOp | null {
	const str = (x: unknown) => typeof x === 'string' && x.length > 0 && x.length <= 128;
	switch (v.op) {
		case 'add':
			return str(v.songId) ? { op: 'add', songId: v.songId as string } : null;
		case 'remove':
			return str(v.itemId) ? { op: 'remove', itemId: v.itemId as string } : null;
		case 'move':
			return str(v.itemId) && Number.isInteger(v.toIndex) && (v.toIndex as number) >= 0
				? { op: 'move', itemId: v.itemId as string, toIndex: v.toIndex as number }
				: null;
		case 'undo':
			return typeof v.undo === 'string' && v.undo.length > 0 ? { op: 'undo', undo: v.undo } : null;
		default:
			return null;
	}
}
