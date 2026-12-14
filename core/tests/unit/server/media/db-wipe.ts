// A song through `db:reset`: its row exported as a meta/ file, the database thrown away, and the file imported into a
// fresh one. Read through JSON as the file is, so the import's checks run.
import type { Media } from '$lib/contract';
import { migratedDb } from '$lib/server/db/test-db';
import { MediaRepository, type MediaExport } from '$lib/server/media/repository';
import { exportFromFile, SIDECAR_SCHEMA, type SidecarV7 } from '$lib/server/media/sidecar';

/** The file schema 7 wrote for `m`, before the row was the truth. */
export const v7File = (m: Media, at = 1): SidecarV7 => ({
	id: m.id,
	schema: 7,
	origin: { source: m.source, sourceRef: m.sourceRef, fetchedAt: at },
	canonical: {
		mbid: m.mbid ?? null,
		artist: m.artistCanonical ?? null,
		title: m.titleCanonical ?? m.title,
		album: null,
		year: null,
		genre: [],
		language: null,
		durationSec: m.durationSec
	},
	provenance: {},
	artifacts: {
		audio: null,
		instrumental: m.instrumentalRef ?? null,
		vocals: m.vocalsRef ?? null,
		guideMix: m.guideMixRef ?? null,
		lyrics: m.lyricsRef ?? null,
		lyricsCandidates: m.lyricsCandidates,
		lyricsOverrideRef: m.lyricsOverrideRef
	},
	library: { tags: [], addedAt: at, playCount: 0, lastPlayedAt: null },
	raw: { uploader: m.artist ?? null, rawTitle: m.title, thumbnail: m.thumbnail ?? null }
});

/** The file the export writes for `x`, as the import reads it. */
export const throughFile = (x: MediaExport): MediaExport | null =>
	exportFromFile(x.media.id, JSON.parse(JSON.stringify({ id: x.media.id, schema: SIDECAR_SCHEMA, ...x })));

/** The song as a fresh database holds it after the wipe. `before` runs against the old repository first. */
export function afterWipe(m: Media, before?: (repo: MediaRepository) => void): Media | undefined {
	const old = new MediaRepository(migratedDb());
	old.upsert(m);
	before?.(old);
	const x = throughFile(old.exportOf(m.id)!);
	const fresh = new MediaRepository(migratedDb());
	if (x) fresh.importSong(x);
	return fresh.byId(m.id);
}
