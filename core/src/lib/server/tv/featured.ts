// D-47 `TvFeaturedCrate`: the featured crate as the TV shows it (T-10). The server filters, so the TV filters nothing:
// at most 3 songs, each ready and not sung tonight. `by` is who featured it, else the crate's maker, else absent.
import type { TvFeaturedCrate } from '../../contract/state';
import type { EncoreApp } from '../app';
import { byOf, crateOf } from '../crates/service';
import type { CratesDeps } from '../crates/deps';

/** T-10 shows this many. */
export const TV_CRATE_SONGS = 3;

export function tvFeaturedCrate(app: CratesDeps & Pick<EncoreApp, 'nights'>): TvFeaturedCrate | undefined {
	const room = app.activeRoomId;
	const featured = app.rooms.featured(room);
	const row = featured.crateId ? app.crates.get(room, featured.crateId) : null;
	if (!row) return undefined;
	const crate = crateOf(app, row, undefined);
	const night = app.nights.currentNight(room, app.now());
	const sung = new Set(night ? app.nights.nightSongs(night) : []);
	const songs = crate.songs.filter((s) => s.state === 'ready' && !sung.has(s.id)).slice(0, TV_CRATE_SONGS);
	// T-10 §5: nothing to grab, nothing to show, so its card never holds the scene.
	if (!songs.length) return undefined;
	const by = byOf(app, featured.by) ?? crate.by;
	return { id: crate.id, name: crate.name, songs, ...(by && { by }) };
}
