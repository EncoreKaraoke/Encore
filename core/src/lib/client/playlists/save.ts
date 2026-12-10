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

/** What a refused tick or Undo says (§11): too many writes say so, as G-14 and G-16 do; an Undo whose token ran out is
 *  too late, as G-13's; anything else could not save. `info` is a plain toast, not a failure. */
export function refusalOf(code: string, undo = false): { text: string; info?: true } {
	if (code === 'rate_limited') return { text: t.errors.rate_limited };
	if (undo && code === 'undo_expired') return { text: t.toast.tooLate(t.toast.why.ranOut), info: true };
	return { text: t.state.couldntSave };
}

/** The song sheet under G-15 reads its "Saved" again when a song's lists change after G-15 closed (an Undo, §7). */
export const SAVED_CHANGED = 'enc:playlist-saved';
export function savedChanged(songId: string): void {
	if (typeof dispatchEvent === 'function') dispatchEvent(new CustomEvent(SAVED_CHANGED, { detail: songId }));
}

/** The song's item in a list the server just answered with, if it is there. */
export const itemFor = (items: PlaylistItem[], songId: string): string | null =>
	items.find((i) => i.songId === songId)?.id ?? null;
