// Playlists as the wire sees them (03 D-08): PlaylistSummary and Playlist, built from the rows and the library.
import type { PlaylistsDeps } from './deps';
import { perApp } from '../per-app';
import type { Media, Playlist, PlaylistItem, PlaylistSummary, Song } from '../../contract';
import { songOf } from '../realtime/room-snapshot';
import { secretMediaFor } from '../realtime/surprise';
import { heldWithoutMaker } from '../songs/held';
import { withArt } from '../songs/art';
import type { HistoryOwner } from '../nights/repository';
import type { Deleted, PlaylistItemRow, PlaylistRow } from './repository';
import { failedTonight } from '../songs/failed-tonight';

export const NAME_MAX = 24;
/** D-08: delete, then Undo while the toast is up. */
export const RESTORE_MS = 10_000;
export const RESTORE_USE = 'playlist.restore';

/** 1–24 UTF-16 code units after trimming, the count the input's `maxlength` applies; null when outside. */
export function playlistName(raw: unknown): string | null {
	if (typeof raw !== 'string') return null;
	const name = raw.trim();
	return name.length >= 1 && name.length <= NAME_MAX ? name : null;
}

export const origin = (source: string, ref: string) => `${source}\u0000${ref}`;

/** The library by origin, so an item finds its song again when it is made again under a new id. */
export function library(app: PlaylistsDeps): Map<string, Media> {
	const byOrigin = new Map<string, Media>();
	for (const m of app.mediaById.values())
		if (!app.pendingDeletes.has(m.id)) byOrigin.set(origin(m.source, m.sourceRef), m);
	return byOrigin;
}

/** The library as `viewer`'s playlists show it: another singer's Surprise song reads as gone, so its row names no id
 *  that would open S-03 (#4084, #4544). */
export function libraryFor(app: PlaylistsDeps, viewer: string): Map<string, Media> {
	const lib = library(app);
	const secret = secretMediaFor(app.state.entries, viewer);
	for (const [key, m] of lib) if (secret.has(m.id)) lib.delete(key);
	return lib;
}

function build(app: PlaylistsDeps, row: PlaylistRow, items: PlaylistItemRow[], lib: Map<string, Media>) {
	const songs: Song[] = [];
	const out: PlaylistItem[] = items.map((it) => {
		const media = lib.get(origin(it.mediaRefSource, it.mediaRef));
		if (!media)
			return {
				id: it.id,
				songId: '',
				addedAt: new Date(it.addedAt).toISOString(),
				state: 'cant',
				gone: { title: it.title, artist: it.artist ?? '' }
			};
		// A song whose making failed can't be made tonight (D-11), and one nothing can make is held (D-12), as Search and
		// the song sheet say.
		const song = withArt(
			media,
			heldWithoutMaker(
				songOf(media, () => failedTonight(app, media.id)),
				app.workerHub.canMake()
			)
		);
		songs.push(song);
		return { id: it.id, songId: song.id, addedAt: new Date(it.addedAt).toISOString(), state: song.state };
	});
	const summary: PlaylistSummary = {
		id: row.id,
		name: row.name,
		count: out.length,
		readyCount: out.filter((i) => !i.gone && i.state === 'ready').length,
		updatedAt: new Date(row.updatedAt).toISOString(),
		preview: songs.slice(0, 3)
	};
	return { summary, items: out, songs };
}

export function summaries(app: PlaylistsDeps, viewer: string, rows: PlaylistRow[], songId?: string): PlaylistSummary[] {
	const lib = libraryFor(app, viewer);
	const all = app.playlists.itemsOf(rows.map((r) => r.id));
	return rows.map((row) => {
		const items = all.filter((i) => i.playlistId === row.id);
		const { summary, items: built } = build(app, row, items, lib);
		if (songId === undefined) return summary;
		const hit = built.find((i) => i.songId === songId);
		return hit ? { ...summary, containsItemId: hit.id } : summary;
	});
}

/** Deleted playlists waiting out their Undo window, in this process only, like the signer's key. */
const deleted = perApp('playlists.deleted', () => new Map<string, { d: Deleted; until: number }>());

function pending(app: PlaylistsDeps) {
	const map = deleted(app);
	const now = app.now();
	for (const [id, p] of map) if (p.until <= now) map.delete(id);
	return map;
}

const owns = (owner: HistoryOwner, row: PlaylistRow) =>
	row.personId ? row.personId === owner.personId : row.singerId === owner.singerId;

/** Delete the caller's playlist; the token puts it back within RESTORE_MS. Null when it is not theirs. */
export function deletePlaylist(app: PlaylistsDeps, owner: HistoryOwner, id: string): string | null {
	const d = app.playlists.remove(owner, id);
	if (!d) return null;
	pending(app).set(id, { d, until: app.now() + RESTORE_MS });
	return app.signer.sign(RESTORE_USE, { id }, RESTORE_MS);
}

/** Put back the caller's own deleted playlist. Null for an expired, used, forged or someone else's token. */
export function restorePlaylist(
	app: PlaylistsDeps,
	owner: HistoryOwner,
	id: string,
	token: unknown
): PlaylistRow | null {
	const map = pending(app);
	const hit = app.signer.take<{ id: string }>(token, RESTORE_USE, (t) => {
		const p = map.get(t.id);
		return t.id === id && !!p && owns(owner, p.d.playlist);
	});
	if (!hit) return null;
	const { d } = map.get(id)!;
	map.delete(id);
	return app.playlists.restore(owner, d);
}

export function playlistOf(app: PlaylistsDeps, row: PlaylistRow, viewer: string): Playlist {
	const { summary, items, songs } = build(app, row, app.playlists.itemsOf([row.id]), libraryFor(app, viewer));
	return { ...summary, items, songs };
}
