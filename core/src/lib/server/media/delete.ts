// A hard delete that reclaims the bytes. A song queued by someone else loses their turn with it; a song
// playing now is SKIPPED rather than refused. THE ORDER BELOW IS LOAD-BEARING: meta/<id>.json is the
// AUTHORITATIVE record and SQLite only indexes it, so a boot rescan restores any media whose sidecar
// still exists — the sidecar MUST be unlinked FIRST or a crash mid-delete resurrects the song.

import type { QueueEntry, ServerEvent, Media } from '../../contract';
import type { HubDeps } from '../realtime/hub';
import { cancelJobsForMedia, type CancelJobsDeps } from '../jobs/cancel';
import { reconcileOnReady, emitNowPlaying, publishQueue } from '../realtime/player';
import type { MediaRepository } from './repository';
import { derivedRefsOf, editRefsOnDisk } from './retention';
import type { MediaStore } from './store';
import { thumbFileOf, thumbRef } from './thumbs';
import { queueSidecarTask } from './sidecar';
import {
	classOf,
	metaKey,
	candidateAudioRefs,
	instrumentalKey,
	vocalsKey,
	guideMixKey,
	lyricsKey,
	rawCaptionKey,
	legacyVocalsRefs,
	KNOWN_VOCALS_EXTS,
	KNOWN_STEM_EXTS,
	KNOWN_CAPTION_EXTS,
	CAPTION_KINDS,
	isTaggedStemOf,
	lyricsTagOf
} from './paths';
import { containedMediaPath } from './local-files';
import { rmSync } from 'node:fs';

/** `cancel` is the cancelJobsForMedia bag MINUS the fields this module supplies itself. `store` holds the song's
 *  audio and derived files (a bucket when MEDIA_STORE=object, #3976); the sidecar and the thumb cache are core's own
 *  and go off its disk. `deleteFile` is injected so a test can assert the ORDER of unlinks without touching either. */
export interface DeleteMediaDeps {
	hub: HubDeps;
	media: MediaRepository;
	cancel: Omit<CancelJobsDeps, 'remainingEntries' | 'mediaById' | 'broadcast'>;
	store: Pick<MediaStore, 'list' | 'delete'>;
	deleteFile?: (ref: string) => void | Promise<void>;
}

export interface DeleteMediaResult {
	/** false when the media id was not in the catalog — the route answers 404. */
	deleted: boolean;
	/** Whether the deleted song was the one playing, so the caller can report a skip happened. */
	wasPlaying: boolean;
	/** How many queue entries were removed (across all singers). */
	removedEntries: number;
	/** IN ORDER — the mutation proof reads this to pin sidecar-first. The files only the store's listing finds join it
	 *  once `files` settles. */
	unlinked: string[];
	/** Settles when every file is deleted, best effort: the song is gone from the catalog before, and a file that
	 *  will not go is left, not thrown. */
	files: Promise<void>;
}

/** Never throws on a missing file. Only a path inside the ref's class root, and never the root itself: a ref that
 *  leaves it, or names the whole class (`meta`), deletes nothing. */
export function deleteLocal(ref: string): void {
	const contained = containedMediaPath(ref);
	if (!contained || contained.path === contained.base) return;
	rmSync(contained.path, { force: true, recursive: true });
}

/** The sidecar and the thumb cache off core's disk, synchronously, so the sidecar is gone before anything else;
 *  everything else through the store. */
const fileDeleter =
	(store: DeleteMediaDeps['store']) =>
	(ref: string): void | Promise<void> => {
		const thumb = thumbFileOf(ref);
		if (thumb) return rmSync(thumb, { force: true });
		if (classOf(ref) === 'meta') return deleteLocal(ref);
		return store.delete(ref);
	};

/**
 * DELEGATES to `retention.ts`'s `derivedRefsOf` rather than re-listing, so the two cannot drift. Adds only
 * what retention has no reason to name: id-derived keys for a legacy scheme that stored no ref. A missing
 * file is a no-op for the unlink, so a superset is free. The files named nowhere come from `listedRefsFor`.
 */
function derivedRefsFor(mediaId: string, m: Media | undefined): string[] {
	const refs = new Set<string>(m ? derivedRefsOf(m) : []);
	// EVERY known stem ext, not just today's default. The publish format is configurable, so a library
	// holds rows written under whatever it was at the time; assuming one ext leaves those files on disk
	// forever, unreferenced and therefore invisible to retention as well.
	for (const ext of KNOWN_STEM_EXTS) {
		refs.add(instrumentalKey(mediaId, ext));
		refs.add(vocalsKey(mediaId, ext));
		refs.add(guideMixKey(mediaId, ext));
	}
	for (const ext of KNOWN_VOCALS_EXTS) refs.add(vocalsKey(mediaId, ext));
	refs.add(lyricsKey(mediaId));
	for (const kind of CAPTION_KINDS) for (const ext of KNOWN_CAPTION_EXTS) refs.add(rawCaptionKey(mediaId, kind, ext));
	if (m?.instrumentalRef) {
		for (const r of legacyVocalsRefs(m.instrumentalRef)) refs.add(r);
	}
	return [...refs];
}

/** The song's files that only a listing of the store finds, named nowhere: every fix document by id (one Undo or
 *  Back to automatic replaced, or one an eviction kept), a lyrics remake's `<id>-<tag>-….json` and a re-separation's
 *  `<id>-<tag>-instrumental.flac`, … that crashed before their swap. None for a folder that is absent. */
async function listedRefsFor(mediaId: string, store: DeleteMediaDeps['store']): Promise<string[]> {
	const [edits, lyrics, stems] = await Promise.all([
		editRefsOnDisk(mediaId, store),
		store.list('derived/lyrics'),
		store.list('derived/stems')
	]);
	return [
		...edits,
		...lyrics.filter((name) => lyricsTagOf(mediaId, name) !== null).map((name) => `derived/lyrics/${name}`),
		...stems.filter((name) => isTaggedStemOf(mediaId, name)).map((name) => `derived/stems/${name}`)
	];
}

/** In the load-bearing order documented above. Idempotent for a media absent from the runtime catalog,
 *  and the file unlinks are ENOENT-tolerant. */
export function deleteMediaEntirely(mediaId: string, deps: DeleteMediaDeps): DeleteMediaResult {
	const { hub, media } = deps;
	const del = deps.deleteFile ?? fileDeleter(deps.store);
	const m = hub.mediaById.get(mediaId);

	if (!m) {
		return { deleted: false, wasPlaying: false, removedEntries: 0, unlinked: [], files: Promise.resolve() };
	}

	// Empty remainingEntries → cancel unconditionally, since every referencing entry is about to go.
	const cancelDeps: CancelJobsDeps = { ...deps.cancel, remainingEntries: [], songGone: true };
	cancelJobsForMedia(mediaId, cancelDeps);

	// The live queue is in memory, so its entries go here: the row delete cascades only their flushed copies. If the
	// PLAYING entry is among them, currentEntryId goes DANGLING and reconcileOnReady skips to the next playable singer.
	const doomed = hub.state.entries.filter((e: QueueEntry) => e.mediaId === mediaId);
	const wasPlaying = doomed.some((e: QueueEntry) => e.id === hub.state.playback.currentEntryId);
	for (const e of doomed) hub.state.applyQueueOp({ op: 'line.remove', id: e.id });
	if (wasPlaying) reconcileOnReady(hub);
	// applyQueueOp publishes nothing on its own. Queue FIRST, since nowplaying:changed names an entry the
	// client should already hold.
	else {
		if (doomed.length > 0) publishQueue(hub);
		emitNowPlaying(hub);
	}

	// SIDECAR FIRST (see header), then audio, then derived.
	const unlinked: string[] = [];
	const pending: Promise<void>[] = [];
	// The store's deletes are started in this order and not awaited: a file that will not go is left behind.
	const unlink = (ref: string) => {
		const done = del(ref);
		if (done) pending.push(done.catch(() => {}));
		unlinked.push(ref);
	};
	unlink(metaKey(mediaId));
	// A sidecar write already queued would re-create the record after this, so unlink again behind it.
	void queueSidecarTask(mediaId, async () => del(metaKey(mediaId)));
	// The raw audio's real extension is recorded NOWHERE, so every candidate is unlinked rather than one
	// guessed key. This is the one unrecoverable class if missed.
	for (const ref of candidateAudioRefs(mediaId)) unlink(ref);
	// A cover image another song still shows (the same upload's URL) stays for it.
	const sharedThumb =
		m.thumbnail && [...hub.mediaById.values()].some((o) => o.id !== mediaId && o.thumbnail === m.thumbnail)
			? thumbRef(m.thumbnail)
			: null;
	const named = derivedRefsFor(mediaId, m);
	for (const ref of named) if (ref !== sharedThumb) unlink(ref);
	const files = listedRefsFor(mediaId, deps.store)
		.then((listed) => {
			for (const ref of listed) if (!named.includes(ref)) unlink(ref);
		})
		.catch(() => {})
		.then(async () => void (await Promise.all(pending)));

	// Index row, tags and the runtime catalog, so no surface resolves the song after this returns.
	media.remove(mediaId);
	hub.mediaById.delete(mediaId);

	// `canceled` because there is no 'deleted' member: it tells any surface keyed on the live-status
	// map that the song is gone.
	const event: ServerEvent = { type: 'media:status', mediaId, status: 'canceled', pct: 0 };
	hub.publish(event);

	return { deleted: true, wasPlaying, removedEntries: doomed.length, unlinked, files };
}
