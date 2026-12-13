// D-46 (A-11): the admin's library list. Every song on the box: ready, being made, failed, or a library file not
// made yet, with its A-11 state, what made it, its size, Keep and open reports. See docs/SERVER.md#managing-the-library.
import {
	LYRICS_NOTES,
	type Job,
	type JobAttempt,
	type LibraryPage,
	type LibraryRow,
	type LyricsNote,
	type MadeWith,
	type Media,
	type SongAdminState
} from '../../contract';
import { songOf } from '../realtime/room-snapshot';
import { matchesQuery, readinessOf } from './readiness';

export const LIBRARY_PAGE_SIZE = 50;
export const LIBRARY_TITLE_MAX = 120;
/** The signer's purpose for a library delete's `undo` (D-46 kind (a)). */
export const LIBRARY_RESTORE_USE = 'library-restore';
export const LIBRARY_SHOWS = ['all', 'problem', 'making', 'kept'] as const;
export type LibraryShow = (typeof LIBRARY_SHOWS)[number];

export interface AdminLibraryDeps {
	media: Iterable<Media>;
	/** Waiting out a delete: already gone from Library. */
	pending: (mediaId: string) => boolean;
	/** A waiting surprise, which no admin list names. */
	hidden: ReadonlySet<string>;
	/** Media with any fetch, stems or align job. */
	asked: ReadonlySet<string>;
	/** Media with a job that can still close a readiness gate. */
	outstanding: ReadonlySet<string>;
	outstandingJob: (mediaId: string) => Job | null;
	lastChainJob: (mediaId: string) => Job | null;
	/** No connected worker can take this queued job (D-15 B9). */
	held: (job: Job) => boolean;
	attempts: (mediaId: string) => JobAttempt[];
	workerName: (workerId: string) => string;
	openReports: ReadonlyMap<string, number>;
	kept: (mediaId: string) => Promise<boolean>;
	bytes: (m: Media) => Promise<number>;
}

const STEMS_KINDS = new Set(['stems', 'stems-upgrade', 'stems-remake']);
const ALIGN_KINDS = new Set(['align', 'align-remake']);

/** The rough class a filter needs, without a query per song: a song in the queue is refined by `stateOf`. */
function classOf(m: Media, d: AdminLibraryDeps): 'ready' | 'queued' | 'cant' | 'prep' {
	if (readinessOf(m) === 'ready') return 'ready';
	if (d.outstanding.has(m.id)) return 'queued';
	return d.lastChainJob(m.id)?.status === 'failed' ? 'cant' : 'prep';
}

export function stateOf(m: Media, d: AdminLibraryDeps): SongAdminState {
	const c = classOf(m, d);
	if (c !== 'queued') return c;
	const job = d.outstandingJob(m.id);
	if (!job || job.status !== 'queued') return 'making';
	return d.held(job) ? 'held' : 'waiting';
}

/** Why the song has no lyrics, from its LATEST finished align attempt: an older note is stale once a later align ran.
 *  Only `LYRICS_NOTES` count (core drops anything else on the way in). A-12 and `/api/audit` both say it. */
export function latestLyricsNote(attempts: readonly JobAttempt[]): LyricsNote | null {
	const aligns = attempts.filter((a) => a.jobType === 'align' && a.finishedAt !== null);
	const last = aligns.reduce<JobAttempt | null>((acc, a) => (!acc || a.finishedAt! >= acc.finishedAt! ? a : acc), null);
	const note = last?.lyricsNote;
	return LYRICS_NOTES.find((n) => n === note) ?? null;
}

/** The newest finished stems and lyrics attempts; null when the job log has neither. */
export function madeWithOf(attempts: readonly JobAttempt[], workerName: (id: string) => string): MadeWith | null {
	const newest = (kinds: Set<string>) =>
		attempts
			.filter((a) => kinds.has(a.jobType) && a.outcome === 'ready')
			.sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0))[0];
	const stems = newest(STEMS_KINDS);
	const align = newest(ALIGN_KINDS);
	if (!stems && !align) return null;
	const out: MadeWith = {};
	if (stems?.model) out.stemsModel = stems.model;
	if (stems?.workerId) out.stemsWorker = workerName(stems.workerId);
	if (align?.workerId) out.alignWorker = workerName(align.workerId);
	if (align?.asrModel) out.asrModel = align.asrModel;
	if (align?.aligner) out.aligner = align.aligner;
	return out;
}

/** An opaque cursor is the next row's offset. shortcut: an offset, not a keyset, so a delete between pages can skip
 *  a row; a keyset on (title, id) if an admin with thousands of songs reports one. */
const cursorOf = (offset: number) => Buffer.from(`o${offset}`).toString('base64url');
export function offsetOf(cursor: string | null): number | null {
	if (!cursor) return 0;
	const m = /^o(\d{1,9})$/.exec(Buffer.from(cursor, 'base64url').toString('utf8'));
	return m ? Number(m[1]) : null;
}

const MB = 1024 * 1024;

/** A ready song with no words to show: it plays, but it can't be sung as karaoke, so it needs a fix (#5202). */
const noLyrics = (m: Media) => readinessOf(m) === 'ready' && !m.lyricsRef;

async function rowOf(m: Media, d: AdminLibraryDeps): Promise<LibraryRow> {
	const [bytes, kept] = await Promise.all([d.bytes(m), d.kept(m.id)]);
	return {
		song: songOf(m),
		sizeMb: Math.round((bytes / MB) * 10) / 10,
		kept,
		state: stateOf(m, d),
		madeWith: madeWithOf(d.attempts(m.id), d.workerName),
		openReports: d.openReports.get(m.id) ?? 0,
		noLyrics: noLyrics(m)
	};
}

/** One page of the library in title order. `offset` comes from `offsetOf`. */
export async function libraryPage(
	d: AdminLibraryDeps,
	q: { q: string; show: LibraryShow; offset: number }
): Promise<LibraryPage> {
	const query = q.q.trim();
	const library = [...d.media].filter(
		(m) =>
			!d.pending(m.id) &&
			!d.hidden.has(m.id) &&
			(readinessOf(m) !== 'unacquired' || m.source === 'local' || d.asked.has(m.id))
	);
	let songs = query ? library.filter((m) => matchesQuery(m, query)) : library;
	if (q.show === 'problem')
		songs = songs.filter((m) => (d.openReports.get(m.id) ?? 0) > 0 || classOf(m, d) === 'cant' || noLyrics(m));
	else if (q.show === 'making') songs = songs.filter((m) => classOf(m, d) === 'queued');
	else if (q.show === 'kept') {
		// shortcut: Keep lives in each song's sidecar, so this filter reads every one; a `kept` column if it is slow.
		const kept = await Promise.all(songs.map((m) => d.kept(m.id)));
		songs = songs.filter((_, i) => kept[i]);
	}
	songs.sort((a, b) => songOf(a).title.localeCompare(songOf(b).title) || a.id.localeCompare(b.id));
	const page = songs.slice(q.offset, q.offset + LIBRARY_PAGE_SIZE);
	const items = await Promise.all(page.map((m) => rowOf(m, d)));
	const end = q.offset + page.length;
	return { items, total: songs.length, all: library.length, ...(end < songs.length ? { next: cursorOf(end) } : {}) };
}
