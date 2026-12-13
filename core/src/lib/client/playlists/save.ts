// G-15 (D-08): which of your lists hold the song, as `GET /api/me/playlists?songId=` answers it (`containsItemId`), and
// a tick's change, shown at once (AR-22). Pure, so it is unit-tested apart from the sheet.
import type { PlaylistItem, PlaylistItemOp, PlaylistSummary } from '$lib/contract';
import { t } from '$lib/copy';

/** The lists with `id` ticked (holding item `itemId`) or not (`null`), its count moved by one when that changes. */
export function ticked(lists: PlaylistSummary[], id: string, itemId: string | null): PlaylistSummary[] {
	return lists.map((p) => {
		if (p.id !== id) return p;
		const was = !!p.containsItemId;
		const { containsItemId: _drop, ...rest } = p;
		const count = p.count + (itemId && !was ? 1 : !itemId && was ? -1 : 0);
		return itemId ? { ...rest, count, containsItemId: itemId } : { ...rest, count };
	});
}

/** A remove's Undo: the server's token puts the item back. With none (another phone took it out first, so the server
 *  answered `ok` with nothing to undo) there is no Undo, and so no toast, as the playlist page does. */
export const removeUndo = (undo: string | undefined): PlaylistItemOp | null => (undo ? { op: 'undo', undo } : null);

/** A tick that is still on its way holds this, not a real item: an untick of it reads the lists again instead. */
export const PENDING_ITEM = 'pending';

/** A list's items path, as the own-edit queue keys its writes. */
export const itemsPath = (listId: string): string => `/api/me/playlists/${encodeURIComponent(listId)}/items`;

/** The lists with the ticks still waiting on this phone (AR-23c) shown over the server's: a waiting add of the song
 *  ticks its list, a waiting remove of its item unticks it. */
export function withWaiting(
	lists: PlaylistSummary[],
	songId: string,
	waiting: (path: string) => unknown[]
): PlaylistSummary[] {
	let out = lists;
	for (const pl of lists)
		for (const op of waiting(itemsPath(pl.id)) as PlaylistItemOp[]) {
			const has = out.find((p) => p.id === pl.id)?.containsItemId;
			if (op.op === 'add' && op.songId === songId && !has) out = ticked(out, pl.id, PENDING_ITEM);
			else if (op.op === 'remove' && has && op.itemId === has) out = ticked(out, pl.id, null);
		}
	return out;
}

/** A read while the sheet is open keeps the rows where they were (§11); a list new to it goes first, as the server
 *  puts the most recently changed first. */
export function keepOrder(prev: PlaylistSummary[] | null, next: PlaylistSummary[]): PlaylistSummary[] {
	if (!prev) return next;
	const at = new Map(prev.map((p, i) => [p.id, i]));
	return [...next].sort((a, b) => (at.get(a.id) ?? -1) - (at.get(b.id) ?? -1));
}

type Refusal = { text: string; info?: true };

/** What a refused tick says (§11): too many writes say so, as G-14 and G-16 do; anything else could not save. */
export function refusalOf(code: string): Refusal {
	return code === 'rate_limited' ? { text: t.errors.rate_limited } : { text: t.state.couldntSave };
}

/** What a refused Undo says: as a tick's, except a token that ran out is too late, a plain toast as G-13's (`info`). */
export function undoRefusalOf(code: string): Refusal {
	if (code === 'undo_expired') return { text: t.toast.tooLate(t.toast.why.ranOut), info: true };
	return refusalOf(code);
}

/** The song sheet under G-15 reads its "Saved" again when a song's lists change after G-15 closed (an Undo, §7). */
export const SAVED_CHANGED = 'enc:playlist-saved';
export function savedChanged(songId: string): void {
	if (typeof dispatchEvent === 'function') dispatchEvent(new CustomEvent(SAVED_CHANGED, { detail: songId }));
}

/** The song's item in a list the server just answered with, if it is there. */
export const itemFor = (items: PlaylistItem[], songId: string): string | null =>
	items.find((i) => i.songId === songId)?.id ?? null;
