// Re-arch D (#5430): what the crates module reads of the app, so its signatures say so and a test can hand it
// just these.
import type { EncoreApp } from '../app';

export type CratesDeps = Pick<
	EncoreApp,
	| 'activeRoomId'
	| 'crates'
	| 'jobs'
	| 'mediaById'
	| 'now'
	| 'pendingDeletes'
	| 'phases'
	| 'playFailures'
	| 'playLog'
	| 'rooms'
	| 'signer'
	| 'singers'
	| 'state'
	| 'workerHub'
>;
