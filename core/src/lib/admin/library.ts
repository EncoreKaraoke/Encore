// A song's state tag, shared by A-11's rows and A-12's head (A-11 §5), A-12's "made with" line, and its catalog row.
import type { Media } from '$lib/contract';
import type { LibraryRow, SongAdminState } from '$lib/contract/admin-http';
import { SEPARATOR_ENGINES } from '$lib/contract/lyrics/separators';
import { t } from '$lib/copy/en-admin';
import { request } from '$lib/party/api';

/** Fired on `window` when an A-12 delete's Undo puts the song back, so A-11 reads its list again (A-11 §11). */
export const LIBRARY_CHANGED = 'enc:library-changed';

/** A-12's catalog row from `GET /api/audit/:id`, through the typed client (#4011): null for an unknown song (its
 *  404, or a song known only by its history), 'failed' for anything else that isn't an answer. Never throws. */
export async function auditMedia(mediaId: string, fetchFn: typeof fetch = fetch): Promise<Media | null | 'failed'> {
	const res = await request<{ media?: Media | null }>(`/api/audit/${encodeURIComponent(mediaId)}`, {}, fetchFn);
	if (res.ok) return res.data?.media ?? null;
	return res.code === 'not_found' ? null : 'failed';
}

/** The phones' state (AR-12), with a song in the queue split by why it isn't ready. */
export const STATE_TAG: Record<SongAdminState, 'ok' | 'warn' | 'no' | 'info'> = {
	ready: 'ok',
	prep: 'warn',
	cant: 'no',
	making: 'info',
	waiting: 'info',
	held: 'no'
};

const stemsLabel = (id: string) => SEPARATOR_ENGINES.flatMap((e) => e.models).find((m) => m.id === id)?.label ?? id;

/** Empty for a song made when picked or that couldn't be made: its state tag already says so. */
export function madeWithLine({ state, madeWith: m }: Pick<LibraryRow, 'state' | 'madeWith'>): string {
	const w = t.admin.songFix.madeWith;
	if (m?.stemsModel && m.stemsWorker)
		return w.done(stemsLabel(m.stemsModel), m.stemsWorker) + (m.alignWorker ? w.align(m.alignWorker) : '');
	return state === 'prep' || state === 'cant' ? '' : w.unknown;
}
