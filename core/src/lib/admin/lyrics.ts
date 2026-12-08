/*
 * A-12's lyrics saves (D-46): Save the lyrics (the pick, the nudge and the changed lines in one PUT) and its Undo,
 * over the admin lyrics routes (docs/SERVER.md#lyrics-fixes).
 * Every save RESOLVES TRUE ONLY WHEN IT LANDED: the page re-reads itself after a landed write and releases its own
 * pending flag after anything else, so a refusal must be told apart from a success. A refusal's sentence goes to
 * `onRefusal`.
 */
import { DELETE_UNDO_MS, clampLyricsOffsetMs, type LibraryDetail, type LyricsSource } from '$lib/contract';
import { SEP } from '$lib/copy/sep';

// D-46's refusals carry `detail.reason`; these are the sentences the song page says for them.
const REFUSAL: Record<string, string> = {
	stale: 'these lyrics changed since you opened them — reload to see the newer version',
	'not-processed': 'that song is not processed yet — there is nothing to re-time',
	'no-lyrics': 'that song has no timed lyrics to move yet',
	'unknown-candidate': 'that lyrics option is no longer available',
	'no-text': 'type some lyrics first',
	'bad-lines': 'up to 400 lines, each up to 300 characters'
};

function refusalOf(reply: { detail?: { reason?: unknown; message?: unknown } }, fallback: string): string {
	const reason = reply?.detail?.reason;
	const said = typeof reason === 'string' ? REFUSAL[reason] : undefined;
	return said ?? (typeof reply?.detail?.message === 'string' ? reply.detail.message : fallback);
}

const lyricsUrl = (mediaId: string) => `/api/admin/library/${encodeURIComponent(mediaId)}/lyrics`;

export class LyricsSaves {
	/** The last landed save's undo token per song, kept for D-46's window. */
	#undo = new Map<string, { token: string; at: number }>();

	constructor(
		private readonly onRefusal: (message: string) => void = () => {},
		/** ADM-SH-13: the admin session is gone (as `adminRequest` tells it); the page leaves for A-04. */
		private readonly onExpired: () => void = () => {}
	) {}

	/** A-12's Save the lyrics: the pick, the nudge and the changed lines, in one PUT. */
	save(mediaId: string, edit: LyricsEdit): Promise<boolean> {
		const body = { ...edit, ...(edit.offsetMs !== undefined ? { offsetMs: clampLyricsOffsetMs(edit.offsetMs) } : {}) };
		return this.#save(mediaId, body, `Couldn't save${SEP}Try again`);
	}

	/** Puts back what the last save replaced, while its window is open. */
	async undo(mediaId: string): Promise<boolean> {
		const undo = this.#undo.get(mediaId);
		this.#undo.delete(mediaId);
		if (!undo) {
			this.onRefusal('The time to undo has passed');
			return false;
		}
		try {
			const res = await fetch(`${lyricsUrl(mediaId)}/undo`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ undo: undo.token })
			});
			if (res.ok) return true;
			const reply = await res.json().catch(() => ({}));
			this.onRefusal(
				res.status === 410 ? 'The time to undo has passed' : refusalOf(reply, 'Could not change the lyrics')
			);
			return false;
		} catch {
			this.onRefusal('Could not change the lyrics — check your connection');
			return false;
		}
	}

	/** Whether this song's last save can still be undone (D-46: the same 10 s window as a delete's). */
	canUndo(mediaId: string): boolean {
		const undo = this.#undo.get(mediaId);
		return !!undo && Date.now() - undo.at < DELETE_UNDO_MS;
	}

	async #save(mediaId: string, body: LyricsEdit, fallback: string): Promise<boolean> {
		try {
			const res = await fetch(lyricsUrl(mediaId), {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(body)
			});
			const reply = await res.json().catch(() => ({}));
			if (!res.ok) {
				if (reply?.code === 'not_joined' || reply?.code === 'admin_only') this.onExpired();
				else this.onRefusal(refusalOf(reply, fallback));
				return false;
			}
			if (typeof reply.data?.undo === 'string') this.#undo.set(mediaId, { token: reply.data.undo, at: Date.now() });
			return true;
		} catch {
			this.onRefusal(`${fallback} — check your connection`);
			return false;
		}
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
