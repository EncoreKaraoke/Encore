/*
 * A-12's lyrics saves (D-46): re-pick, paste, back to automatic, Undo and the whole-song nudge, over the admin
 * lyrics routes (docs/SERVER.md#lyrics-fixes). Moved off the old phone store, which the A-12 seed reached through.
 * Every save RESOLVES TRUE ONLY WHEN IT LANDED: the page re-reads itself after a landed write and releases its own
 * pending flag after anything else, so a refusal must be told apart from a success. A refusal's sentence goes to
 * `onRefusal`.
 */
import { DELETE_UNDO_MS, clampLyricsOffsetMs, type LibraryDetail } from '$lib/contract';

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

	constructor(private readonly onRefusal: (message: string) => void = () => {}) {}

	/** Re-pick by where the words came from, or paste new words (timed to the song). */
	reselect(mediaId: string, choice: { source?: string; text?: string; rev?: number }): Promise<boolean> {
		const { rev, source, text } = choice;
		return this.#save(
			mediaId,
			async () => ({
				rev,
				...(text !== undefined ? { lines: await this.#wholeText(mediaId, text.split('\n')) } : { source })
			}),
			'Could not re-time the lyrics'
		);
	}

	/** Back to automatic lyrics. */
	auto(mediaId: string, rev: number): Promise<boolean> {
		return this.#save(mediaId, async () => ({ rev, source: null }), 'Could not change the lyrics');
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

	/** The whole-song nudge in ms (negative is earlier): the nudge as stored, or null when it did not land. */
	async nudge(mediaId: string, offsetMs: number): Promise<number | null> {
		const stored = clampLyricsOffsetMs(offsetMs);
		const ok = await this.#save(mediaId, async () => ({ offsetMs: stored }), 'Could not move the words', false);
		return ok ? stored : null;
	}

	async #save(
		mediaId: string,
		body: () => Promise<Record<string, unknown>>,
		fallback: string,
		keepUndo = true
	): Promise<boolean> {
		try {
			const res = await fetch(lyricsUrl(mediaId), {
				method: 'PUT',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(await body())
			});
			const reply = await res.json().catch(() => ({}));
			if (!res.ok) {
				this.onRefusal(refusalOf(reply, fallback));
				return false;
			}
			if (keepUndo && typeof reply.data?.undo === 'string')
				this.#undo.set(mediaId, { token: reply.data.undo, at: Date.now() });
			return true;
		} catch {
			this.onRefusal(`${fallback} — check your connection`);
			return false;
		}
	}

	/** Pasted text as D-46's line edits: every line by index, and the rest of the shown ones emptied. */
	async #wholeText(mediaId: string, lines: string[]): Promise<{ index: number; text: string }[]> {
		const res = await fetch(`/api/admin/library/${encodeURIComponent(mediaId)}?lines=all`);
		const shown = res.ok ? (((await res.json()) as { data?: LibraryDetail }).data?.lyrics.lineCount ?? 0) : 0;
		const edits = lines.map((text, index) => ({ index, text }));
		for (let index = lines.length; index < shown; index++) edits.push({ index, text: '' });
		return edits;
	}
}
