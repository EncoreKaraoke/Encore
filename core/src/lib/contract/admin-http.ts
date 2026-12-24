// The admin HTTP shapes (03 D-46), split by surface. Types only. Each admin API item adds its own here.
import type { PersonRef } from './roles';
import type { JobKind, JobType, Slot, Song } from './state';
import type { ModelOverrides, ModelProfile } from './core/model-profile';
import type { ModelInfo, ProfileSetting, WorkerCatalogue } from './core/events';
import type { LyricsNote } from './core/types';

/** How a remake runs (D-15 B9): the profile's, the best model a worker reported, only one worker, or one stems pair.
 *  @knipignore The request's contract shape: the server reads `using` as unknown (jobs/remake-using.ts), and the
 *  admin library screen that sends it is the first importer. */
export type RemakeUsing = 'default' | 'best' | { workerId: string } | { engine: string; model: string };

/** A song as A-11 tags it: the phones' state (AR-12), with a song in the queue split by why it isn't ready yet. */
export type SongAdminState = 'ready' | 'prep' | 'cant' | 'making' | 'waiting' | 'held';

/** What made a song: the newest stems and lyrics attempts that finished. */
export interface MadeWith {
	stemsModel?: string;
	stemsWorker?: string;
	alignWorker?: string;
	asrModel?: string;
	aligner?: string;
}

/** One row of `GET /api/admin/library` (A-11). `madeWith` is null for a song made before the job log. */
export interface LibraryRow {
	song: Song;
	sizeMb: number;
	kept: boolean;
	state: SongAdminState;
	madeWith: MadeWith | null;
	openReports: number;
	/** Ready with no lyrics: it plays, but is listed under Needs a fix with a "No lyrics" tag (#5202). */
	noLyrics: boolean;
}

/** `GET /api/admin/library?q=&show=&cursor=`: 50 rows a page, `total` over the whole filter, `all` over the whole
 *  library whatever the filter (A-11's "{n} songs"). */
export interface LibraryPage {
	items: LibraryRow[];
	total: number;
	all: number;
	next?: string;
}

/** Where a song's words came from (A-12 "Which lyrics"). */
export type LyricsSource = 'lrclib' | 'captions' | 'asr';

/** `GET /api/admin/library/{mediaId}` (A-12): the song, its lyrics as shown now, its open reports and the remakes
 *  it can ask for. `lyrics.lines` is the first 200; `?lines=all` for the rest. */
export interface LibraryDetail {
	song: Song;
	state: SongAdminState;
	sizeMb: number;
	kept: boolean;
	madeWith: MadeWith | null;
	sung: number;
	lyrics: {
		/** null for the admin's own words, or no lyrics. */
		source: LyricsSource | null;
		candidates: LyricsSource[];
		offsetMs: number;
		lineCount: number;
		lines: { index: number; text: string; startMs: number; endMs: number }[];
		/** shortcut: not in D-46; the save names it so a second admin's save is `409 stale`. */
		rev: number;
		/** Why there are none, when the latest align said (#3544); null otherwise. */
		note: LyricsNote | null;
	};
	reports: LyricsReportRow[];
	/** Online workers only. */
	remakeOptions: { id: string; label: string }[];
}

/** `PUT /api/admin/library/{mediaId}/lyrics`'s answer: the `undo` for `…/lyrics/undo` while `undoMs` is open, the
 *  lines now, the new rev. */
export interface LyricsSaveAnswer {
	undo: string;
	lineCount: number;
	rev?: number;
	undoMs: number;
}

/** `POST /api/admin/needs-you/{id}/seen`: its `DELETE` undoes it while `undoMs` is open. */
export interface NeedsYouSeenAnswer {
	undoMs: number;
}

/** `DELETE /api/admin/library/{mediaId}`: the song is out now and its files go when `undoMs` closes. */
export interface LibraryDeleteAnswer {
	undo: string;
	undoMs: number;
}

/** `GET /api/admin/library/remake-bulk/preview`: the songs made with one older stems model. */
export interface RemakeGroup {
	oldModel: ModelInfo;
	count: number;
}

/** `POST /api/admin/library/remake-bulk`'s answer: one batch, `queued` remakes behind the songs people picked. */
export interface RemakeBulkAnswer {
	batchId: string;
	queued: number;
}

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

/** `GET /api/admin/storage` (A-13, D-46). Sizes in GB; `clearPreview.bytes` is what `POST /storage/clear` expects. */
export interface StorageInfo {
	capGb: number | null;
	usedGb: number;
	freeGb: number;
	songsRoom: number;
	diskFreeGb: number;
	stopGb: number;
	low: boolean;
	/** Each part's size in bytes, so a small one reads "30 MB" rather than a GB figure rounded to 0.0 (#5202). */
	parts: { id: 'audio' | 'derived' | 'meta' | 'thumbs'; bytes: number; clearableGb?: number; keep: boolean }[];
	clearPreview: { gb: number; songs: number; bytes: number };
}

/** `GET /api/admin/network` (A-14, D-46): the join address, the ones on offer, and the box's last check of it. */
export interface NetworkInfo {
	joinOrigin: string;
	/** `here` (#5280): the address this admin's browser used, offered only, never saved by itself. */
	options: { origin: string; kind: 'proxy' | 'lan' | 'env' | 'here' }[];
	https: boolean;
	/** `serverOk`: the box reached its own join address (A-14's split-DNS line). */
	lastCheck?: { ok: boolean; at: string; error?: string; serverOk?: boolean };
}

/** `GET /api/admin/sources` (A-15, D-46): where songs and lyrics come from, and the settings each worker runs with. */
export interface SourcesInfo {
	audio: { id: 'ytdlp'; label: string }[];
	checks: {
		youtube: { ok: boolean; by: string[]; lastRefusalAt?: string; warning?: { worker: string; line: string } };
		lyrics: { ok: boolean; providers: string[] };
	};
	env: {
		key: 'ENCORE_ANNOTATE' | 'ENCORE_OFFLINE' | 'ENCORE_LRCMUX_URL' | 'ENCORE_LRCLIB_URL';
		perWorker: Record<string, string | null>;
	}[];
}

/** `GET /api/admin/rules` (A-16, D-46). */
export interface Rules {
	/** `max_processes_per_singer`: 0 = no limit, else 1–20. */
	perSinger: number;
	/** NG-071 (5): the room's numeric Songs in queue, the least a non-zero `perSinger` may be; null with No limit. */
	floor: number | null;
	/** The room cap (D-18): 0 = no limit, else 4–40 (R7). */
	maxPhones: number;
	/** `ENCORE_MAX_PHONES` is set: the row is read-only. */
	maxPhonesFromEnv: boolean;
	/** = `ModelProfile.stems.autoUpgrade`, one field shared with A-09. */
	upgrade: boolean;
	upgradeModel: ModelInfo;
}

/** `GET /api/admin/workers/{id}/settings` (A-08): what it runs, what it changes, the job types it does (B3) and what
 *  it reported it can run (B4; null while it is offline or before its catalogue lands), for the pickers. */
export interface WorkerSettings {
	effective: ModelProfile;
	overrides: ModelOverrides;
	does: Record<JobType, boolean>;
	catalogue: WorkerCatalogue | null;
}

/** D-15 B8: one step per job type the worker has on, in the order they ran. */
export interface TestResult {
	steps: { job: JobType; ms: number; ok: boolean; error?: string }[];
}

/** `GET /api/admin/workers/{id}/test/{testId}`: the steps so far, and the one running (null once it is over). */
export interface WorkerTest {
	testId: string;
	running: JobType | null;
	result: TestResult;
}

/** One job attempt as the admin reads it (D-46, A-23's failures, A-24's log). Times are ISO. `aligner` is null on an
 *  align attempt from before the column (A-23 "Not recorded") and absent on any other step. */
export interface AttemptRow {
	id: string;
	jobId: string;
	processingId: string;
	mediaId: string;
	title: string;
	jobType: JobType;
	kind: JobKind;
	attempt: number;
	workerId: string | null;
	workerName: string;
	device: 'gpu' | 'cpu';
	threads: number | null;
	model?: string;
	modelLabel?: string;
	aligner?: string | null;
	asrModel?: string | null;
	syncMode?: 'word' | 'line' | null;
	enqueuedAt: string;
	assignedAt?: string;
	startedAt?: string;
	finishedAt?: string;
	waitedSec: number | null;
	tookSec: number | null;
	outcome: 'ready' | 'failed' | 'retried';
	error?: string;
	reason?: 'out-of-memory' | 'hung' | 'worker-lost' | 'rate-limited' | 'removed' | 'silent' | 'other';
	stages?: { name: string; ms: number }[];
	/** The worker's boot settings this step used (`WorkerProfile`); each absent when the worker did not say. */
	settings?: AttemptSettings;
	/** Which `PROFILE_SETTINGS` were set by hand; absent when the worker did not say, `[]` when all were picked. */
	handSet?: ProfileSetting[];
}

/** `AttemptRow.settings`: jobs at once on every step and the boot warm-up on every model step (a fetch has none),
 *  demucs's on stems, whisper's and voice detection's on lyrics. */
export interface AttemptSettings {
	concurrency?: number;
	warmup?: boolean;
	demucsJobs?: number;
	warmSeparator?: boolean;
	vadThreads?: number;
	asrCompute?: string;
	asrThreads?: number;
	asrBatch?: number;
}

/** Where one song's pick-to-ready went, in seconds: waiting (queue, gaps, failed tries), download, stems, lyrics. */
export interface StageSplit {
	waitSec: number;
	downloadSec: number;
	stemsSec: number;
	lyricsSec: number;
}

/** One worker's rows in the filter (A-23 "By worker"): mean seconds per step, stems speed as a multiple of the song. */
export interface WorkerStat {
	workerId: string;
	name: string;
	device: 'gpu' | 'cpu';
	jobs: number;
	downloadSec: number | null;
	stemsSec: number | null;
	lyricsSec: number | null;
	stemsSpeed: number | null;
	failed: number;
}

/** One stems model, or one speech model and aligner (`byAsr`; `aligner` null = run before B5, "Not recorded"). */
export interface ModelStat {
	model: string;
	label: string;
	aligner?: string | null;
	runs: number;
	avgSec: number | null;
	speed: number | null;
	on: string[];
}

/** `GET /api/admin/metrics` (D-16, A-23). `n` counts the attempts in the filter; `tooFew` = under 10 songs made;
 *  `fresh` = the job log holds no attempt at all, whatever the filter (A-23's "No songs made yet"). */
export interface Metrics {
	range: { from: string; to: string };
	n: number;
	fresh: boolean;
	tooFew: boolean;
	overview: {
		madeToday: number;
		madeWeek: number;
		p50ReadySec: number;
		p90ReadySec: number;
		okPct: number;
		failedPct: number;
		/** The songs in the filter that reached ready, of all the songs it holds (A-23 "{a} of {b} songs"). */
		made: number;
		songs: number;
		/** The attempts in the filter that failed or were retried, as the Failures list has them: no cancel, and no
		 *  waiting surprise's. */
		failedAttempts: number;
	};
	/** `inside`: each step's parts as workers report them (A-23 "Inside each step"), over the ready attempts. */
	timeSplit: {
		typical: StageSplit;
		last8: (StageSplit & { mediaId: string; title: string })[];
		inside: { jobType: JobKind; part: string; runs: number; avgSec: number }[];
	};
	byWorker: WorkerStat[];
	byModel: ModelStat[];
	byAsr: ModelStat[];
	/** Mean stems speed (seconds of work per second of song) on GPU and on CPU workers; 0 when none ran there. */
	gpuVsCpu: { gpu: number; cpu: number };
	daily: { date: string; made: number; failed: number; p50ReadySec: number | null }[];
	failuresByCause: { cause: string; count: number; newestError: string }[];
}

/** `GET /api/admin/metrics/failures`: failed and retried attempts, newest first, 50 a page. A song's newest attempt,
 *  when it failed, carries what `fail.admin` names (A-23 §5). */
export interface FailurePage {
	items: (AttemptRow & { failure?: SongFailure })[];
	next?: string;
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
	// `slot`: the reporter's colour (D-27), absent only when their singer row is gone.
	by: PersonRef & { name: string; slot?: Slot };
	at: string;
}

/** D-16 `GET /api/admin/metrics/songs/{mediaId}` (A-24): one song's log, newest attempt first. `failure`, when its newest
 *  attempt failed, is what A-24's fail line names from that attempt. */
export interface SongLog {
	media: Song;
	sung: number;
	attempts: AttemptRow[];
	failure?: SongFailure;
}

/** What the fail line names for a song whose newest attempt failed, from that attempt (A-06, A-23, A-24). */
export interface SongFailure {
	job: JobType;
	worker: string;
	reason: string;
	by?: PersonRef & { name: string };
}

/** D-46 `GET /api/admin/accounts` (A-17): one kept person. `lastSeen` is their newest phone's, else when they were
 *  kept. */
export interface AccountRow {
	personId: string;
	name: string;
	slot: Slot;
	phones: number;
	hasPassword: boolean;
	nightsKept: number;
	lastSeen: string;
	admin: boolean;
	isHostNow: boolean;
}

/** D-46 `GET /api/admin/accounts?cursor=` (A-17): 50 rows a page, `total` over every kept person. */
export interface AccountPage {
	items: AccountRow[];
	total: number;
	next?: string;
}

/** D-46 `GET /api/admin/accounts/{personId}` (A-18). `lastAdminLogin`: theirs is the box's only admin login. */
export interface AccountDetail extends AccountRow {
	username?: string;
	isMe: boolean;
	lastAdminLogin: boolean;
	/** A merge or delete of it waits out its Undo window, so a write is `409 stale` (DL-BLD-309). */
	pending: boolean;
}
