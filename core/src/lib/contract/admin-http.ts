// The admin HTTP shapes (03 D-46), split by surface. Types only. Each admin API item adds its own here.
import type { PersonRef } from './roles';
import type { JobType, Slot } from './state';
import type { ModelOverrides, ModelProfile } from './core/model-profile';
import type { WorkerCatalogue } from './core/events';

/** How a remake runs (D-15 B9): the profile's, the best model a worker reported, only one worker, or one stems pair.
 *  @knipignore The request's contract shape: the server reads `using` as unknown (jobs/remake-using.ts), and the
 *  admin library screen that sends it is the first importer. */
export type RemakeUsing = 'default' | 'best' | { workerId: string } | { engine: string; model: string };

/** `POST /api/admin/library/{mediaId}/remake`'s answer; `held` = no connected worker can take it yet. */
export interface RemakeAnswer {
	jobId: string;
	held: boolean;
}

/** One profile field across the saved workers (D-15 B2): `changed` of `of` override it, `using` run the profile's. */
export interface ProfileUsage {
	using: number;
	of: number;
	changed: number;
}

/** `GET /api/admin/profile` (A-09). `usage` is keyed by field path, `stems.model`. */
export interface ProfileView {
	profile: ModelProfile;
	usage: Record<string, ProfileUsage>;
}

/** `GET /api/admin/workers/{id}/settings` (A-08): what it runs, what it changes, the job types it does (B3) and what
 *  it reported it can run (B4; null while it is offline or before its catalogue lands), for the pickers. */
export interface WorkerSettings {
	effective: ModelProfile;
	overrides: ModelOverrides;
	does: Record<JobType, boolean>;
	catalogue: WorkerCatalogue | null;
}

/** What a guest says is wrong with a song's lyrics (D-29). */
export type LyricsReportKind = 'timing' | 'words' | 'wrong-song' | 'other';

/** One open report in A-11's inbox (D-29, D-46). */
export interface LyricsReportRow {
	id: string;
	mediaId: string;
	title: string;
	kind: LyricsReportKind;
	line?: string;
	note?: string;
	// shortcut: `slot` arrives with the singer colour-slot mapping (OD-04); until then a row carries the name only.
	by: PersonRef & { name: string; slot?: Slot };
	at: string;
}
