// G-15 (D-08): which of your lists hold the song, as `GET /api/me/playlists?songId=` answers it (`containsItemId`), and
// a tick's change, shown at once (AR-22). Pure, so it is unit-tested apart from the sheet.
import type { PlaylistItem, PlaylistItemOp, PlaylistSummary } from '$lib/contract';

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

/** The song's item in a list the server just answered with, if it is there. */
export const itemFor = (items: PlaylistItem[], songId: string): string | null =>
	items.find((i) => i.songId === songId)?.id ?? null;
