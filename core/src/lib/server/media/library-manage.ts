// The host's library actions: rename, Keep, sizes and the delete Undo window. See docs/SERVER.md#managing-the-library.

import { DELETE_UNDO_MS, readinessOf, type LibrarySizes, type Media, type QueueEntry } from '../../contract';
import { errorLine } from '../../error-report';
import type { MediaStore } from './store';
import { candidateAudioRefs } from './paths';
import { derivedRefsOf } from './retention';
import { slicer } from '../slice';
import type { MediaLibrary } from './repository';

export const NAME_MAX = 200;

/** A song the host can manage: in Library (ready) and not waiting out a delete. */
export function librarySong(
	app: { mediaById: Map<string, Media>; pendingDeletes: Pick<PendingDeletes, 'has'> },
	mediaId: string
): Media | undefined {
	const m = app.mediaById.get(mediaId);
	return m && readinessOf(m) === 'ready' && !app.pendingDeletes.has(mediaId) ? m : undefined;
}

/** Playing or still to come tonight: deleting it would cut a singer off, so the host waits for its turn. */
export function inTonightsQueue(entries: readonly QueueEntry[], mediaId: string): boolean {
	return entries.some((e) => e.mediaId === mediaId && e.status !== 'done');
}

/** The host's delete. Keep, the queue check and the start of the window run with no await between them, so neither
 *  a Keep nor an add can land in that gap. */
export function requestDelete(
	app: {
		mediaById: Map<string, Media>;
		pendingDeletes: Pick<PendingDeletes, 'has' | 'schedule'>;
		state: { entries: readonly QueueEntry[] };
		media: { isKept: (mediaId: string) => boolean };
	},
	mediaId: string
): { refused: 'unknown' | 'kept' | 'queued' } | { media: Media } {
	const m = librarySong(app, mediaId);
	if (!m) return { refused: 'unknown' };
	if (inTonightsQueue(app.state.entries, mediaId)) return { refused: 'queued' };
	if (app.media.isKept(mediaId)) return { refused: 'kept' };
	app.pendingDeletes.schedule(mediaId);
	return { media: m };
}

/** The host's rename: a `manual` annotation, which the row's names keep from then on (names.ts). */
export function renameSong(m: Media, name: { title: string; artist: string | null }, upsert: (m: Media) => void): void {
	m.title = name.title;
	m.titleCanonical = name.title;
	m.artistCanonical = name.artist ?? undefined;
	m.artistCredit = name.artist ?? undefined;
	m.annotation = { source: 'manual', confidence: 'high' };
	upsert(m);
}

type SizingStore = Pick<MediaStore, 'size'> & Partial<Pick<MediaStore, 'list' | 'sizes'>>;

/** Every file a delete would free, sized by the store, so an object store reports its own bytes. `sizeOf`, when
 *  given, sizes a ref from its folder's listing. */
export async function songBytes(
	m: Media,
	store: Pick<MediaStore, 'size'>,
	sizeOf: (ref: string) => Promise<number | null> = async (ref) => (await store.size?.(ref)) ?? null
): Promise<number> {
	const refs = new Set([...derivedRefsOf(m), ...candidateAudioRefs(m.id)]);
	const sizes = await Promise.all([...refs].map(sizeOf));
	return sizes.reduce<number>((n, s) => n + (s ?? 0), 0);
}

/** A ref's bytes from one listing per folder however many songs ask (#4246). Most of a song's candidate refs are
 *  never written, and a `size` each is a stat behind the safe-path checks. `sizes` answers the bytes with the
 *  listing; `list` only which files are there, and those are sized one by one. A ref with no folder, a store with
 *  neither, or a listing that fails, is sized by itself. */
function folderSizer(store: SizingStore): (ref: string) => Promise<number | null> {
	const folders = new Map<string, Promise<Map<string, number | null> | null>>();
	const listing = async (dir: string): Promise<Map<string, number | null> | null> => {
		if (store.sizes) return store.sizes(dir);
		if (store.list) return new Map((await store.list(dir)).map((name) => [name, null]));
		return null;
	};
	const one = async (ref: string) => (await store.size?.(ref)) ?? null;
	return async (ref) => {
		const cut = ref.lastIndexOf('/');
		if (cut <= 0) return one(ref);
		const dir = ref.slice(0, cut);
		let names = folders.get(dir);
		if (!names) folders.set(dir, (names = listing(dir).catch(() => null)));
		const files = await names;
		const name = ref.slice(cut + 1);
		if (!files) return one(ref);
		if (!files.has(name)) return null;
		return files.get(name) ?? one(ref);
	};
}

export async function librarySizes(
	ready: Media[],
	store: SizingStore,
	capBytes: number | null,
	libraryOf: (id: string) => MediaLibrary | undefined
): Promise<LibrarySizes> {
	const out: LibrarySizes = { songs: {}, totalBytes: 0, keptBytes: 0, capBytes };
	const sizeOf = folderSizer(store);
	// A song at a time, giving the event loop back every slice: `size` is a stat per file, and the whole library at
	// once (about 40 files a song) held it for 40 s on 3,000 songs, under the setup checks' 15 s refresh.
	const letIn = slicer();
	for (const m of ready) {
		const bytes = await songBytes(m, store, sizeOf);
		const lib = libraryOf(m.id);
		const kept = lib?.kept === true;
		out.songs[m.id] = { bytes, plays: lib?.playCount ?? 0, kept };
		out.totalBytes += bytes;
		if (kept) out.keptBytes += bytes;
		await letIn();
	}
	return out;
}

// A little past the phone's toast, so an Undo tapped as the toast closes still lands.
const UNDO_GRACE_MS = 2_000;

/** The delete at the end of the Undo window. Keep is read again, because a Keep tapped inside the window keeps the
 *  song. */
export function finishDelete(
	mediaId: string,
	deps: { remove: (mediaId: string) => void; restore: (mediaId: string) => void; isKept: (mediaId: string) => boolean }
): void {
	if (deps.isKept(mediaId)) deps.restore(mediaId);
	else deps.remove(mediaId);
}

/** Deletes wait out the Undo window here; `flush` runs them at shutdown. */
export class PendingDeletes {
	#timers = new Map<string, ReturnType<typeof setTimeout>>();
	// Fired but not done: the song still reads as pending until its delete settles.
	#finishing = new Map<string, Promise<void>>();
	#run: (mediaId: string) => unknown;
	#ms: number;
	#what: string;

	/** `run` may return a promise; `flush` waits for it. `what` names it in the log line of one that failed. */
	constructor(run: (mediaId: string) => unknown, ms = DELETE_UNDO_MS + UNDO_GRACE_MS, what = 'library: delete') {
		this.#run = run;
		this.#ms = ms;
		this.#what = what;
	}

	/** How long a delete waits for its Undo, grace included: the life of its `undo` token. */
	get windowMs(): number {
		return this.#ms;
	}

	has(mediaId: string): boolean {
		return this.#timers.has(mediaId) || this.#finishing.has(mediaId);
	}

	schedule(mediaId: string): void {
		if (this.has(mediaId)) return;
		this.#timers.set(
			mediaId,
			setTimeout(() => this.#fire(mediaId), this.#ms)
		);
	}

	/** False when the window has already closed. */
	undo(mediaId: string): boolean {
		const timer = this.#timers.get(mediaId);
		if (!timer) return false;
		clearTimeout(timer);
		this.#timers.delete(mediaId);
		return true;
	}

	/** Runs every waiting delete and waits for those and any already running, up to `limitMs`.
	 *  Resolves with the ids still unfinished then, so shutdown can log them. */
	async flush(limitMs = Infinity): Promise<string[]> {
		for (const [mediaId, timer] of [...this.#timers]) {
			clearTimeout(timer);
			void this.#fire(mediaId);
		}
		const all = Promise.all(this.#finishing.values());
		let limit: ReturnType<typeof setTimeout> | undefined;
		await (Number.isFinite(limitMs) ? Promise.race([all, new Promise((r) => (limit = setTimeout(r, limitMs)))]) : all);
		clearTimeout(limit);
		return [...this.#finishing.keys()];
	}

	#fire(mediaId: string): Promise<void> {
		this.#timers.delete(mediaId);
		const done = (async () => {
			try {
				await this.#run(mediaId);
			} catch (err) {
				// One line: a failed write's drizzle error carries its params, a person's name among them (#4631).
				console.warn(`[core] ${this.#what} of ${mediaId} failed: ${errorLine(err)}`);
			}
		})().finally(() => this.#finishing.delete(mediaId));
		// Set before `finally` can run: it is always a later microtask.
		this.#finishing.set(mediaId, done);
		return done;
	}
}
