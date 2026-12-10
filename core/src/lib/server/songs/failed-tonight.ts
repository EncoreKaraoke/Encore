// D-11: a song that failed tonight is `cant` for the rest of the night, for everyone (#5324). Making it failed (the
// jobs' rule), or it failed to play on the TV.
import { FAILED_TONIGHT_MS } from '../jobs/repository';
import type { EncoreApp } from '../app';

export function failedTonight(app: Pick<EncoreApp, 'jobs' | 'now' | 'playFailures'>, mediaId: string): boolean {
	const at = app.playFailures?.get(mediaId);
	return (at !== undefined && app.now() - at < FAILED_TONIGHT_MS) || app.jobs.songFailed(mediaId, app.now());
}
