// Re-arch D (#5430): what the playlists module reads of the app, so its signatures say so and a test can hand it
// just these.
import type { EncoreApp } from '../app';

export type PlaylistsDeps = Pick<
	EncoreApp,
	'jobs' | 'mediaById' | 'now' | 'pendingDeletes' | 'playFailures' | 'playlists' | 'signer' | 'state' | 'workerHub'
>;
