// D-46 (A-12): a song's lyrics as the admin fixes them. What is shown now, one save that picks a source, edits lines
// or moves the words, and its stored-inverse Undo inside 10 s. See docs/SERVER.md#lyrics-fixes.
import type { LyricsSource, Media } from '../../contract';
import { clampLyricsOffsetMs } from '../../contract';
import { parseLyricsDoc } from '../../tv/lyrics';
import {
	LYRICS_EDIT_MAX_LINE_CHARS,
	LYRICS_EDIT_MAX_LINES,
	parseEditLines,
	requestLyricsAuto,
	requestLyricsEdit,
	requestLyricsOffset,
	snapshotOf,
	type LyricsEditRefusal,
	type LyricsEditResult
} from '../jobs/lyrics-edit';
import { requestLyricsReselect, type ProcessDeps, type ReselectRefusal } from '../jobs/process';

export const LYRICS_SOURCES: readonly LyricsSource[] = ['lrclib', 'captions', 'asr'];
/** D-46 kind (b): the save's Undo is taken only this long after it. */
export const LYRICS_UNDO_MS = 10_000;
export const LYRICS_UNDO_USE = 'lyrics-undo';
export const LYRICS_OFFSET_LIMIT_MS = 5_000;
/** What `GET …/{mediaId}` shows without `?lines=all`. */
export const DETAIL_LINES = 200;

export interface ShownLine {
	index: number;
	text: string;
	startMs: number;
	endMs: number;
}

/** Reads a stored file as JSON; null when it is gone. */
export type ReadRef = (ref: string) => Promise<unknown>;

const isSource = (s: unknown): s is LyricsSource => LYRICS_SOURCES.some((x) => x === s);

/** Where the shown words came from: null for the admin's own words or none. */
export function sourceOf(m: Media): LyricsSource | null {
	if (m.lyricsOverrideText) return null;
	const shown = (m.lyricsCandidates ?? []).find((c) => c.ref === m.lyricsRef)?.textSource;
	return isSource(shown) ? shown : null;
}

/** The sources this song has words from, once each. */
export function candidatesOf(m: Media): LyricsSource[] {
	const have = new Set((m.lyricsCandidates ?? []).map((c) => c.textSource));
	return LYRICS_SOURCES.filter((s) => have.has(s));
}

/** The lines shown now. Words still being timed are the admin's text, untimed, until the re-time lands. */
export async function shownLines(m: Media, read: ReadRef): Promise<ShownLine[]> {
	const pending = m.lyricsOverrideText && m.lyricsRef !== m.lyricsOverrideRef;
	if (pending) return m.lyricsOverrideText!.split('\n').map((text, index) => ({ index, text, startMs: 0, endMs: 0 }));
	const doc = m.lyricsRef ? parseLyricsDoc(await read(m.lyricsRef)) : null;
	const ms = (sec: number | null) => (sec === null ? 0 : Math.max(0, Math.round(sec * 1000)));
	return (doc?.lines ?? []).map((l, index) => ({ index, text: l.text, startMs: ms(l.start), endMs: ms(l.end) }));
}

/** A save as asked, or the field it got wrong. */
export interface LyricsSave {
	/** null: back to the automatic pick (shortcut: not in D-46; the old song page's "Back to automatic"). */
	source?: LyricsSource | null;
	offsetMs?: number;
	lines?: { index: number; text: string }[];
	rev?: number;
}

export function parseSave(body: Record<string, unknown>): LyricsSave | null {
	const out: LyricsSave = {};
	if (body.source !== undefined) {
		if (body.source !== null && !isSource(body.source)) return null;
		out.source = body.source;
	}
	if (body.offsetMs !== undefined) {
		const ms = body.offsetMs;
		if (typeof ms !== 'number' || !Number.isFinite(ms) || Math.abs(ms) > LYRICS_OFFSET_LIMIT_MS) return null;
		out.offsetMs = ms;
	}
	if (body.lines !== undefined) {
		if (!Array.isArray(body.lines) || !body.lines.length || body.lines.length > LYRICS_EDIT_MAX_LINES) return null;
		const lines: { index: number; text: string }[] = [];
		for (const l of body.lines) {
			const { index, text } = (l && typeof l === 'object' ? l : {}) as { index?: unknown; text?: unknown };
			if (!Number.isInteger(index) || (index as number) < 0 || (index as number) >= LYRICS_EDIT_MAX_LINES) return null;
			if (typeof text !== 'string' || text.length > LYRICS_EDIT_MAX_LINE_CHARS) return null;
			lines.push({ index: index as number, text });
		}
		out.lines = lines;
	}
	if (body.rev !== undefined) {
		if (!Number.isInteger(body.rev)) return null;
		out.rev = body.rev as number;
	}
	// shortcut: a source and line edits together are refused until A-12 shows a candidate's lines to edit.
	if (out.source !== undefined && out.lines) return null;
	if (out.source === undefined && out.offsetMs === undefined && !out.lines) return null;
	return out;
}

/** `edits` over the shown lines: an index one past the end adds a line, an empty text drops one. */
export function applyEdits(
	shown: readonly string[],
	edits: readonly { index: number; text: string }[]
): string[] | null {
	const lines = [...shown];
	for (const e of [...edits].sort((a, b) => a.index - b.index)) {
		if (e.index > lines.length) return null;
		lines[e.index] = e.text;
	}
	return lines;
}

export type SaveRefusal =
	| { status: 400 | 404; reason?: string }
	| { status: 409; reason: 'stale' | 'unknown-candidate' | 'not-processed' | 'no-lyrics' };

const REFUSED: Partial<Record<LyricsEditRefusal | ReselectRefusal, SaveRefusal>> = {
	'unknown-media': { status: 404 },
	stale: { status: 409, reason: 'stale' },
	'not-processed': { status: 409, reason: 'not-processed' },
	'no-lyrics': { status: 409, reason: 'no-lyrics' },
	'unknown-candidate': { status: 409, reason: 'unknown-candidate' },
	'no-text': { status: 400, reason: 'no-text' },
	'bad-lines': { status: 400, reason: 'bad-lines' }
};
const refused = (r: LyricsEditRefusal | ReselectRefusal): SaveRefusal => REFUSED[r] ?? { status: 400 };

export interface SaveDone {
	/** The words changed: persist, keep `replaced`, start `job`, close the song's reports. */
	words?: LyricsEditResult;
	/** What the undo puts back. */
	inverse: { rev: number; words: boolean; offsetMs?: number };
}

/** Apply one save to `m` in place. Nothing is changed on a refusal. */
export async function applySave(
	m: Media,
	save: LyricsSave,
	deps: Pick<ProcessDeps, 'jobs' | 'mediaById' | 'state' | 'now'>,
	read: ReadRef,
	singerId?: string
): Promise<SaveDone | SaveRefusal> {
	const rev = m.lyricsEditRev ?? 0;
	if (save.rev !== undefined && save.rev !== rev) return { status: 409, reason: 'stale' };
	if (save.offsetMs !== undefined && !m.lyricsRef) return { status: 409, reason: 'no-lyrics' };
	const offsetBefore = m.lyricsOffsetMs ?? 0;

	let words: LyricsEditResult | undefined;
	if (save.lines) {
		const edited = applyEdits(
			(await shownLines(m, read)).map((l) => l.text),
			save.lines
		);
		if (!edited) return { status: 400, reason: 'bad-lines' };
		const lines = parseEditLines(edited.map((text) => ({ text })));
		if (typeof lines === 'string') return refused(lines);
		const r = requestLyricsEdit(m.id, { rev, lines }, deps, singerId);
		if (typeof r === 'string') return refused(r);
		words = r;
	} else if (save.source === null) {
		const r = requestLyricsAuto(m.id, rev, deps, singerId);
		if (typeof r === 'string') return refused(r);
		words = r;
	} else if (save.source) {
		// The re-time runs over the vocals stem: with none, no pick can be timed, whatever is stored.
		if (!m.vocalsRef) return { status: 409, reason: 'not-processed' };
		const pick = (m.lyricsCandidates ?? []).find((c) => c.textSource === save.source);
		if (!pick) return { status: 409, reason: 'unknown-candidate' };
		const replaced = snapshotOf(m, deps.now());
		const r = requestLyricsReselect(m.id, { ref: pick.ref }, deps, singerId);
		if (typeof r === 'string') return refused(r);
		words = { rev: m.lyricsEditRev ?? rev, job: r.job, replaced };
	}
	if (save.offsetMs !== undefined) requestLyricsOffset(m.id, save.offsetMs, deps);
	const movedWords = save.offsetMs !== undefined && clampLyricsOffsetMs(save.offsetMs) !== offsetBefore;
	return {
		...(words ? { words } : {}),
		inverse: {
			rev: m.lyricsEditRev ?? 0,
			words: !!words?.replaced,
			...(movedWords ? { offsetMs: offsetBefore } : {})
		}
	};
}

/** How many lines the song shows after a save. */
export async function lineCountOf(m: Media, read: ReadRef): Promise<number> {
	if (m.lyricsOverrideText && m.lyricsRef !== m.lyricsOverrideRef) return m.lyricsOverrideText.split('\n').length;
	if (m.lyricsOverrideRef && m.lyricsOverrideRef !== m.lyricsRef) {
		// A picked source being re-timed: its stored words.
		const doc = parseLyricsDoc(await read(m.lyricsOverrideRef));
		if (doc) return doc.lines.length;
	}
	return (await shownLines(m, read)).length;
}
