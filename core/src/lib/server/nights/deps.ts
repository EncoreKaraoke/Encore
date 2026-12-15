// Re-arch D (#5430): what the nights history and recap read of the app, so their signatures say so and a test
// can hand them just these.
import type { EncoreApp } from '../app';
import type { CratesDeps } from '../crates/deps';
import type { SingersDeps } from '../singers/deps';

export type NightsDeps = Pick<EncoreApp, 'activeRoomId' | 'mediaById' | 'nights' | 'now' | 'singers' | 'workerHub'>;

/** What End the night and its close read: the close features the warm-up crate and forgets tonight's removals. */
export type NightEndDeps = CratesDeps &
	SingersDeps &
	Pick<EncoreApp, 'lastSong' | 'nights' | 'outbox' | 'presence' | 'publish' | 'screens' | 'serverHub'>;
