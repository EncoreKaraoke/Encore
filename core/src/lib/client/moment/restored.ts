// S-08 (D-24, #2471): what one `GET /api/me` answer says on `/removed`. Only the removed singer back in the room is
// the remover's Undo; a joined session for someone else (a rejoin in another tab, or Join again) is not.

import { REMOVE_UNDO_MS } from '$lib/contract';

export type RestoreCheck = 'restored' | 'someone-else' | 'not-yet';

/** How long the remover's Undo can bring you back (D-24): the toast's 10 s and the server's 2 s grace. */
export const RESTORE_WINDOW_MS = REMOVE_UNDO_MS + 2_000;
/** Who was removed and until when, in `sessionStorage`, so a reload of `/removed` inside the window still knows. */
export const REMOVED_KEY = 'enc.removed';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export interface Removed {
	singerId: string;
	/** Epoch ms: past this, no Undo can bring them back. */
	until: number;
}

/** Kept at the removal itself, so the window runs from then. */
export function keepRemoved(store: Store | null, singerId: string, now: number): void {
	store?.setItem(REMOVED_KEY, JSON.stringify({ singerId, until: now + RESTORE_WINDOW_MS } satisfies Removed));
}

/** The removal still inside its window, or null (none, past it, or unreadable). */
export function removedWaiting(store: Store | null, now: number): Removed | null {
	try {
		const r = JSON.parse(store?.getItem(REMOVED_KEY) ?? 'null') as Partial<Removed> | null;
		return r && typeof r.singerId === 'string' && typeof r.until === 'number' && r.until > now
			? { singerId: r.singerId, until: r.until }
			: null;
	} catch {
		return null;
	}
}

export const forgetRemoved = (store: Store | null): void => store?.removeItem(REMOVED_KEY);

export function restoreCheck(status: number | null, body: unknown, removedId: string | undefined): RestoreCheck {
	if (status !== 200) return 'not-yet';
	const id = (body as { singer?: { id?: unknown } } | null)?.singer?.id;
	return removedId && id === removedId ? 'restored' : 'someone-else';
}
