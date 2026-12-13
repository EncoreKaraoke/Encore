/*
 * A-12's lyrics saves (D-46): Save the lyrics (the pick, the nudge and the changed lines in one PUT) and its Undo,
 * over the admin lyrics routes (docs/SERVER.md#lyrics-fixes).
 * Every save RESOLVES TRUE ONLY WHEN IT LANDED: the page re-reads itself after a landed write and releases its own
 * pending flag after anything else, so a refusal must be told apart from a success. A refusal's sentence goes to
 * `onRefusal`, with D-46's reason, so a stale one can offer Reload (A-12 §7).
 */
import { clampLyricsOffsetMs, type LibraryDetail, type LyricsSaveAnswer, type LyricsSource } from '$lib/contract';
import { t } from '$lib/copy/en-admin';
import { SEP } from '$lib/copy/sep';
import { api } from '$lib/party/api';

// D-46's refusals carry `detail.reason`; these are the sentences the song page says for them.
const REFUSAL: Record<string, string> = {
	stale: t.admin.songFix.stale,
	'not-processed': 'that song is not processed yet — there is nothing to re-time',
	'no-lyrics': 'that song has no timed lyrics to move yet',
	'unknown-candidate': 'that lyrics option is no longer available',
	'no-text': 'type some lyrics first',
	'bad-lines': 'up to 400 lines, each up to 300 characters'
};

/** The sentence for a refusal's reason, else `fallback`: never the server's `message` (ADM-SH-20). */
function refusalOf(reply: { detail?: { reason?: unknown } }, fallback: string): string {
	const reason = reasonOf(reply);
	return (reason ? REFUSAL[reason] : undefined) ?? fallback;
}
const reasonOf = (reply: { detail?: { reason?: unknown } }) =>
	typeof reply.detail?.reason === 'string' ? reply.detail.reason : undefined;

const lyricsUrl = (mediaId: string) => `/api/admin/library/${encodeURIComponent(mediaId)}/lyrics`;

export class LyricsSaves {
	/** The last landed save's undo token per song, kept for D-46's window. */
	#undo = new Map<string, { token: string; at: number; ms: number }>();

	constructor(
		private readonly onRefusal: (message: string, reason?: string) => void = () => {},
		/** ADM-SH-13: the admin session is gone (as `adminRequest` tells it); the page leaves for A-04. */
		private readonly onExpired: () => void = () => {}
	) {}

	/** A-12's Save the lyrics: the pick, the nudge and the changed lines, in one PUT. */
	save(mediaId: string, edit: LyricsEdit): Promise<boolean> {
		const body = { ...edit, ...(edit.offsetMs !== undefined ? { offsetMs: clampLyricsOffsetMs(edit.offsetMs) } : {}) };
		return this.#save(mediaId, body, `Couldn't save${SEP}Try again`);
	}

	/** Puts back what the last save replaced, while its window is open. A refusal resolves false and says nothing: the
	 *  page's toast says "Couldn't undo" (ADM-SH-23); a lost session leaves for A-04 (ADM-SH-13). */
	async undo(mediaId: string): Promise<boolean> {
		const undo = this.#undo.get(mediaId);
		this.#undo.delete(mediaId);
		if (!undo) return false;
		const res = await api.post(`${lyricsUrl(mediaId)}/undo`, { undo: undo.token });
		if (res.ok) return true;
		if (res.code === 'not_joined' || res.code === 'admin_only') this.onExpired();
		return false;
	}

	/** Whether this song's last save can still be undone, inside the window the server answered. */
	canUndo(mediaId: string): boolean {
		return this.undoMs(mediaId) > 0;
	}

	/** How long this song's last save stays undoable from now; 0 once it can't be. */
	undoMs(mediaId: string): number {
		const undo = this.#undo.get(mediaId);
		return undo ? Math.max(0, undo.at + undo.ms - Date.now()) : 0;
	}

	async #save(mediaId: string, body: LyricsEdit, fallback: string): Promise<boolean> {
		const res = await api.put<Partial<LyricsSaveAnswer>>(lyricsUrl(mediaId), body);
		if (!res.ok) {
			if (res.code === 'not_joined' || res.code === 'admin_only') this.onExpired();
			else if (res.code === 'network') this.onRefusal(`${fallback} — check your connection`);
			else this.onRefusal(refusalOf(res, fallback), reasonOf(res));
			return false;
		}
		const { undo: token, undoMs: ms } = res.data ?? {};
		if (typeof token === 'string' && typeof ms === 'number') this.#undo.set(mediaId, { token, at: Date.now(), ms });
		return true;
	}
}

/** What A-12's draft changed: only the parts that differ from the saved lyrics go (D-46). */
export interface LyricsEdit {
	rev: number;
	source?: LyricsSource;
	offsetMs?: number;
	lines?: { index: number; text: string }[];
}

/** The draft against the saved lyrics: what Save sends, or null when nothing changed. A new source sends no lines:
 *  the server refuses the two together. A song with no lines takes a paste: each line is added in order (#3544). */
export function lyricsEdit(
	saved: Pick<LibraryDetail['lyrics'], 'source' | 'offsetMs' | 'lines' | 'rev'>,
	draft: { source: LyricsSource | null; offsetMs: number; lines: string[] }
): LyricsEdit | null {
	const source = draft.source && draft.source !== saved.source ? draft.source : undefined;
	const lines = source
		? []
		: !saved.lines.length
			? draft.lines.map((text, index) => ({ index, text }))
			: draft.lines.flatMap((text, i) =>
					saved.lines[i] && text !== saved.lines[i]!.text ? [{ index: saved.lines[i]!.index, text }] : []
				);
	const edit: LyricsEdit = {
		rev: saved.rev,
		...(source ? { source } : {}),
		...(draft.offsetMs !== saved.offsetMs ? { offsetMs: draft.offsetMs } : {}),
		...(lines.length ? { lines } : {})
	};
	return Object.keys(edit).length > 1 ? edit : null;
}
