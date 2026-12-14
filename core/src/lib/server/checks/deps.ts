// Re-arch D (#5430): what the checks module reads of the app, so its signatures say so and a test can hand it
// just these.
import type { EncoreApp } from '../app';

export type ChecksDeps = Pick<
	EncoreApp,
	| 'activeRoomId'
	| 'attempts'
	| 'checks'
	| 'media'
	| 'mediaById'
	| 'mediaStore'
	| 'now'
	| 'outbox'
	| 'people'
	| 'playLog'
	| 'screens'
	| 'workerHub'
> &
	// The saved join address, for "Phones can join"; a harness with no settings reads as none saved.
	Partial<Pick<EncoreApp, 'settings'>>;
