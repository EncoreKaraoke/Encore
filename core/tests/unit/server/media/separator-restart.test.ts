// #3884: `Media.separator` (the stems engine and model a song was made with) is kept in the media row, so a restart
// remembers it: the D-46 bulk remake still finds "older model" songs, and the upgrade guard in markMediaReady still
// has the published separation to compare against.
import { test, expect } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { MediaRepository, hydrateMediaCatalog } from '$lib/server/media/repository';
import { markMediaReady } from '$lib/server/jobs/process';
import { olderModelGroups } from '$lib/server/media/remake-bulk';
import type { Media } from '$lib/contract';

const song = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: id,
	title: id,
	durationSec: 200,
	stemStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	lyricsStatus: 'ready',
	separator: { engine: 'demucs', model: 'htdemucs' }
});

/** What a core restart does: a fresh catalog hydrated from the media rows. */
function restart(repo: MediaRepository): Map<string, Media> {
	const byId = new Map<string, Media>();
	hydrateMediaCatalog(repo.all(), byId);
	return byId;
}

test('the separator a song was made with survives a restart', () => {
	const repo = new MediaRepository(migratedDb());
	repo.upsert(song('a1'));
	expect(restart(repo).get('a1')?.separator).toEqual({ engine: 'demucs', model: 'htdemucs' });
});

test('a row with only the engine set comes back with no separator, never half of one', () => {
	const repo = new MediaRepository(migratedDb());
	repo.upsert({ ...song('a1'), separator: { engine: 'demucs', model: '' } });
	expect(restart(repo).get('a1')?.separator).toBeUndefined();
});

test('after a restart the bulk remake still finds songs made with an older model', () => {
	const repo = new MediaRepository(migratedDb());
	repo.upsert(song('a1'));
	repo.upsert(song('a2'));
	const groups = olderModelGroups(
		restart(repo).values(),
		{ engine: 'roformer', model: 'bs-roformer-1297' },
		{ pending: () => false, downloaded: () => true }
	);
	expect(groups.map((g) => [g.oldModel.id, g.count])).toEqual([['htdemucs', 2]]);
});

test('after a restart a stems-upgrade that ranks below the published stems is still refused', () => {
	const repo = new MediaRepository(migratedDb());
	repo.upsert({ ...song('a1'), separator: { engine: 'roformer', model: 'bs-roformer-1297' } });
	const byId = restart(repo);
	const accepted = markMediaReady('a1', byId, 'derived/stems/a1-worse-instrumental.flac', {
		engine: 'demucs',
		model: 'htdemucs'
	});
	expect(accepted).toBe(false);
	expect(byId.get('a1')?.instrumentalRef).toBe('derived/stems/a1-instrumental.flac');
});
