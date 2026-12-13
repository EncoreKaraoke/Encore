// Re-arch D (#5430): what the jobs module reads of the app, so its signatures say so and a test can hand it
// just these.
import type { EncoreApp } from '../app';

export type JobsDeps = Pick<
	EncoreApp,
	'jobs' | 'media' | 'mediaById' | 'mediaStore' | 'now' | 'publish' | 'settings' | 'state' | 'workerHub'
>;
