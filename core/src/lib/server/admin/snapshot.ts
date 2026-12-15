// D-45: the admin channel's `AdminSnapshot`, derived from live state on every read (nothing here is stored), and its
// Needs you list, computed from the same facts the room's checks use so Admin and the phones never disagree (AR-12).
// See docs/SERVER.md#the-admin-channel.
import type {
	AdminSnapshot,
	Check,
	Job,
	JobBrief,
	JobKind,
	NeedsYouItem,
	ProcessSettings,
	WaitingJob,
	Worker
} from '../../contract';
import { signColourOf } from '../../contract/sign-colour';
import type { EncoreApp } from '../app';
import { perApp } from '../per-app';
import { releaseVersion } from '../release-version';
import { ADMIN_SESSION_MS } from '../host-key';
import { dispatchSettings, requiredCapability } from '../jobs/dispatch';
import { classifyError } from '../jobs/metrics';
import { FAILED_TONIGHT_MS } from '../jobs/repository';
import { listWorkers } from '../jobs/saved-workers';
import { workerTokenTail } from '../jobs/worker-token';
import { secretMediaFor } from '../realtime/surprise';
import { roomMembership } from '../singers/join';
import type { SingersDeps } from '../singers/deps';
import { startupAddress } from '../public-origin';
import { retentionCapBytes } from '../media/retention';
import { TV_EXTRA_DEFS, tvExtrasOf, withScreens } from '../tv-extras';

/** Who this admin socket or request is, read at the door (D-03). */
export interface AdminSession {
	via: 'key' | 'login';
	/** The key session's end; a login session lasts as long as its kept phone, so it has none. */
	until: number | null;
}

/** Re-arch D (#5430): what the snapshot's parts read of the app. */
type SnapshotApp = Pick<
	EncoreApp,
	| 'attempts'
	| 'failedSwaps'
	| 'jobs'
	| 'media'
	| 'mediaById'
	| 'now'
	| 'savedWorkers'
	| 'settings'
	| 'singers'
	| 'state'
	| 'workerHub'
>;

/** The admin's job types (D-45's `JobType`, the three a song's making runs). */
type JobType = AdminSnapshot['blocked'][number];
const JOB_TYPES: JobType[] = ['fetch', 'stems', 'align'];
const iso = (ms: number) => new Date(ms).toISOString();

/** The settings dispatch routes by (`dispatchSettings`: the quality ceiling resolved into the stem pairing), from the
 *  app's profile. Every admin reader of a job's capability takes these. Undefined for a hand-built app with none. */
export const routedSettings = (app: Pick<EncoreApp, 'settings'>): ProcessSettings | undefined =>
	app.settings ? dispatchSettings({ profile: app.settings.getProfile() }) : undefined;

/** Job types no online worker takes (R4B-02), by the same capability dispatch routes by, and leaving out a worker the
 *  admin turned that type off for (D-15 B3), as routing does. With no worker online it is every type, which Needs you
 *  reports once as `no-worker`. */
export function blockedTypes(app: SnapshotApp): JobType[] {
	const online = app.workerHub.workers();
	const settings = routedSettings(app);
	const off = (id: string): readonly string[] => app.savedWorkers?.settings(id)?.off ?? [];
	return JOB_TYPES.filter(
		(t) => !online.some((w) => w.capabilities.includes(requiredCapability(t, settings)) && !off(w.workerId).includes(t))
	);
}

function startOf(app: SnapshotApp, job: Job): number {
	const open = app.attempts.openFor(job.id);
	return open?.startedAt ?? open?.assignedAt ?? job.updatedAt;
}

function briefOf(app: SnapshotApp, job: Job): JobBrief {
	const singer = job.singerId ? app.singers.byId(job.singerId) : null;
	return {
		jobId: job.id,
		mediaId: job.mediaId,
		title: app.mediaById.get(job.mediaId)?.title ?? '',
		signColour: signColourOf(job.mediaId),
		kind: job.jobType as JobKind,
		status: job.status === 'queued' ? 'queued' : 'running',
		workerId: job.workerId,
		stage: job.stage,
		pct: job.status === 'queued' ? null : job.progressPct,
		// A running job's start, not `updatedAt`, which each progress report moves: it read "started 0 s ago" (#5202).
		since: iso(job.status === 'queued' ? job.createdAt : startOf(app, job)),
		for: singer ? { singerId: singer.id } : null,
		...(singer ? { forName: singer.displayName } : {})
	};
}

/** A waiting surprise's songs, which no admin list names (#4568). */
const waitingSurprises = (app: SnapshotApp) => secretMediaFor(app.state?.entries ?? [], undefined);

/** What is running and what waits, and why it waits. shortcut: `model-missing` comes with D-15's catalogue checks. */
export function adminQueue(app: SnapshotApp): AdminSnapshot['queue'] {
	const hidden = waitingSurprises(app);
	const shown = (j: Job) => !hidden.has(j.mediaId);
	const running = app.jobs
		.listByStatus('assigned', 'running')
		.filter(shown)
		.map((j) => briefOf(app, j));
	const online = app.workerHub.workers().length > 0;
	const waiting = app.jobs
		.listByStatus('queued')
		.filter(shown)
		.map((j): WaitingJob => ({
			...briefOf(app, j),
			why: !online ? 'no-worker' : app.workerHub.held(j) ? 'held' : 'busy'
		}));
	return { running, waiting };
}

/** A song whose making failed tonight, as its Needs you row names it (A-06). */
export interface FailedSong {
	mediaId: string;
	song: string;
	job: string;
	worker: string;
	/** An `ErrorClass` A-06 has words for, else the worker's own error line. */
	reason: string;
	singer?: string;
	/** The song the waiting turn picked instead (`line.swap`), while that turn still holds it. */
	swap?: string;
	at: string;
}

/** D-46's failed-song source: each song whose last readiness step failed tonight with nothing queued since, the same
 *  rule as the phones' Can't make tonight (`songFailed`), with its step, worker, cause and who it was made for. */
export function failedSongs(app: SnapshotApp, workerName: (id: string) => string | undefined): FailedSong[] {
	const now = app.now();
	const hidden = waitingSurprises(app);
	return app.jobs.mediaFailedSince(now - FAILED_TONIGHT_MS).flatMap((id) => {
		const job = app.jobs.lastChainJob(id);
		if (!job || hidden.has(id) || !app.jobs.songFailed(id, now)) return [];
		const cause = classifyError(job.error);
		const singer = job.singerId ? app.singers.byId(job.singerId)?.displayName : undefined;
		// An Undo or a later swap took the pick back while the turn waits; a turn already sung keeps it. A pick made
		// after an earlier failure of the song is dropped: this failure is another job, and nobody picked for it.
		let picked = app.failedSwaps?.get(id);
		if (picked && picked.jobId !== job.id) {
			app.failedSwaps?.delete(id);
			picked = undefined;
		}
		const turn = picked && app.state.entries.find((e) => e.id === picked.turnId);
		const swap =
			picked && (!turn || turn.mediaId === picked.mediaId) ? app.media.byId(picked.mediaId)?.title : undefined;
		return [
			{
				mediaId: id,
				song: app.media.byId(id)?.title ?? id,
				job: job.jobType,
				worker: (job.workerId && workerName(job.workerId)) || job.workerId || '',
				reason: cause === 'other' && job.error ? job.error : cause,
				...(singer ? { singer } : {}),
				...(singer && swap ? { swap } : {}),
				at: iso(job.updatedAt)
			}
		];
	});
}

/** A-06's Failed today: the attempts that ended `failed` in the same window as `failedSongs` (D-46's ledger). */
export function failedAttempts(app: SnapshotApp): number {
	return app.attempts.failedSince(app.now() - FAILED_TONIGHT_MS);
}

/**
 * Needs you, in A-06's fixed order: no maker (or a blocked job type), offline workers (one item for three or more),
 * low storage, plain http, each song that failed tonight, the asks, then each TV extra a screen turned off (D-48, one
 * row per extra). shortcut: `model-missing` (D-15 catalogue) and `reports` (D-29) join as their sources land.
 * An item the admin marked seen (`needs_you_seen`, D-46) stays, with `seen` set.
 */
export function needsYouOf(
	f: {
		workers: Pick<Worker, 'id' | 'name' | 'status'>[];
		blocked: JobType[];
		online: number;
		checks: Pick<Check, 'id' | 'state' | 'askedAdmin'>[];
		https: boolean;
		seen?: ReadonlySet<string>;
		/** Each auto-off extra: its label copy key, the reporting screen's name and when (A-06's row). */
		extrasOff?: { key: string; label: string; screen: string; at: string }[];
		/** A person's display name, for an ask's "{name} asked about …" (A-06). */
		nameOf?: (singerId: string) => string | undefined;
		/** Each song whose making failed tonight (`failedSongs`), its row after plain http (D-46). */
		failed?: FailedSong[];
	},
	/** When a cause was first seen: stable while it lasts, so an unchanged list sends no delta. */
	since: (id: string) => string
): NeedsYouItem[] {
	const out: NeedsYouItem[] = [];
	const add = (i: Omit<NeedsYouItem, 'at'> & { at?: string }) =>
		out.push({ ...i, at: i.at ?? since(i.id), ...(f.seen?.has(i.id) ? { seen: true } : {}) });
	if (f.online === 0) add({ id: 'no-worker', level: 'no', kind: 'no-worker', checkId: 'make', params: {} });
	else if (f.blocked.length)
		add({ id: 'blocked', level: 'no', kind: 'blocked', params: { jobs: f.blocked.join(', ') } });
	const offline = f.workers.filter((w) => w.status === 'offline');
	if (offline.length >= 3)
		add({
			id: 'worker-offline-many',
			level: 'warn',
			kind: 'worker-offline-many',
			params: {
				n: offline.length,
				names: offline
					.slice(0, 3)
					.map((w) => w.name)
					.join(', '),
				more: offline.length - 3
			}
		});
	else
		for (const w of offline)
			add({ id: `worker-offline-${w.id}`, level: 'warn', kind: 'worker-offline', params: { name: w.name } });
	if (f.checks.some((c) => c.id === 'space' && c.state !== 'ready'))
		add({ id: 'storage-low', level: 'no', kind: 'storage-low', checkId: 'space', params: {} });
	if (!f.https) add({ id: 'plain-http', level: 'warn', kind: 'plain-http', checkId: 'join', params: {} });
	for (const s of f.failed ?? [])
		add({
			id: `failed-song-${s.mediaId}`,
			level: 'info',
			kind: 'failed-song',
			params: {
				song: s.song,
				mediaId: s.mediaId,
				job: s.job,
				worker: s.worker,
				reason: s.reason,
				...(s.singer ? { singer: s.singer } : {}),
				...(s.swap ? { swap: s.swap } : {})
			},
			at: s.at
		});
	for (const c of f.checks)
		if (c.askedAdmin && (c.id === 'make' || c.id === 'space' || c.id === 'join')) {
			const name = f.nameOf?.(c.askedAdmin.by.singerId);
			add({
				id: `ask-${c.id}`,
				level: 'info',
				kind: 'ask',
				checkId: c.id,
				params: name ? { name } : {},
				at: c.askedAdmin.at
			});
		}
	for (const x of f.extrasOff ?? [])
		add({
			id: `tv-extra-off-${x.key}`,
			level: 'warn',
			kind: 'tv-extra-off',
			params: { key: x.key, extra: x.label, screen: x.screen, time: x.at },
			at: x.at
		});
	return out;
}

/** Each cause's first-seen time, per app; a cause that clears is forgotten, so its next coming is new. */
const firstSeen = perApp('snapshot.firstSeen', () => new Map<string, string>());
function stamped(app: SnapshotApp, build: (since: (id: string) => string) => NeedsYouItem[]): NeedsYouItem[] {
	const seen = firstSeen(app);
	const now = iso(app.now());
	const items = build((id) => seen.get(id) ?? (seen.set(id, now), now));
	const live = new Set(items.map((i) => i.id));
	for (const id of seen.keys()) if (!live.has(id)) seen.delete(id);
	return items;
}

/** What the whole snapshot reads: its parts' reads, the room, the checks and the admin's own rows. */
export type AdminApp = SnapshotApp &
	SingersDeps &
	Pick<
		EncoreApp,
		'checks' | 'hostKey' | 'lyricsReports' | 'needsYouSeen' | 'people' | 'rooms' | 'screens' | 'tvExtras' | 'workers'
	>;

/** The whole snapshot for one admin session. */
export function adminSnapshot(app: AdminApp, session: AdminSession): AdminSnapshot {
	const now = app.now();
	const busy = new Set(app.jobs.listByStatus('assigned', 'running').map((j) => j.workerId ?? ''));
	// The same job settings blockedTypes reads, so a row's "off" and the banner never disagree (#2971).
	const workers = listWorkers(app.savedWorkers, app.workers, busy, routedSettings(app));
	const blocked = blockedTypes(app);
	const checks = app.checks.list();
	// Optional: test harnesses hand in a checks stub with only `list`.
	const space = app.checks.space?.() ?? null;
	const cap = retentionCapBytes();
	const join = startupAddress(app.settings);
	const https = join?.startsWith('https:') ?? false;
	const adminName = app.people.adminName();
	const roomId = app.activeRoomId;
	const room = app.rooms.byId(roomId);
	const host = room ? app.rooms.host(roomId) : null;
	const hostName = host ? app.singers.byId(host.by.singerId)?.displayName : undefined;
	// An app a test builds by hand has no settings, and reads as a box with every extra off.
	const screens = app.screens?.list() ?? [];
	const tvExtras = withScreens(
		app.settings ? tvExtrasOf(app).admin() : { defs: [...TV_EXTRA_DEFS], state: [] },
		screens,
		(id) => (app.settings ? tvExtrasOf(app).nameOf(id) : undefined)
	);
	const extrasOff = tvExtras.state.flatMap((s) => {
		if (!s.autoOff) return [];
		const label = tvExtras.defs.find((d) => d.key === s.key)?.label ?? s.key;
		const screen = tvExtras.screens.find((x) => x.id === s.autoOff!.screenId)?.name ?? '';
		return [{ key: s.key, label, screen, at: s.autoOff.at }];
	});
	return {
		session: {
			via: session.via,
			// shortcut: a login session has no end of its own, so it reads one session-length from now.
			until: iso(session.until ?? now + ADMIN_SESSION_MS),
			...(session.via === 'login' && adminName ? { name: adminName } : {})
		},
		box: {
			version: releaseVersion(),
			joinUrl: join ?? '',
			https,
			adminName: adminName ?? "the box's admin",
			workerTokenTail: workerTokenTail(),
			// shortcut: reads every Ready row per snapshot; an `exists` query if a big library makes it slow.
			songsMade: app.media.listReady().length > 0
		},
		workers,
		blocked,
		queue: adminQueue(app),
		needsYou: stamped(app, (since) =>
			needsYouOf(
				{
					workers,
					blocked,
					online: app.workerHub.workers().length,
					checks,
					https,
					seen: app.needsYouSeen.seenIds(),
					extrasOff,
					nameOf: (id) => app.singers.byId(id)?.displayName,
					failed: failedSongs(app, (id) => workers.find((w) => w.id === id)?.name)
				},
				since
			)
		),
		hidden: checks.flatMap((c) =>
			c.hiddenForRoom && (c.id === 'make' || c.id === 'space' || c.id === 'join')
				? [
						{
							checkId: c.id,
							by: c.hiddenForRoom.by,
							// An admin with no phone in the room hides as `singerId: ''` (the hide route): the box admin's name (#4992).
							byName:
								app.singers.byId(c.hiddenForRoom.by.singerId)?.displayName ??
								(c.hiddenForRoom.by.singerId === '' ? (adminName ?? "the box's admin") : ''),
							role: host?.by.singerId === c.hiddenForRoom.by.singerId ? ('host' as const) : ('admin' as const),
							at: c.hiddenForRoom.at
						}
					]
				: []
		),
		// The free space and songs it holds are the space check's (#4991), null until it is read; the cap is the env's.
		// shortcut: used and disk-free need a scan of the library, so they stay 0 here: A-13 reads them from
		// `GET /storage`, and nothing else shows them. Failed-today's `newest` stays empty (no client reads it yet).
		storage: {
			capGb: cap === null ? null : Math.round(cap / 1e8) / 10,
			usedGb: 0,
			freeGb: space ? Math.round(space.freeBytes / 1e8) / 10 : null,
			songsRoom: space?.songs ?? 0,
			diskFreeGb: 0,
			stopGb: 0,
			low: checks.some((c) => c.id === 'space' && c.state !== 'ready')
		},
		failedToday: { attempts: failedAttempts(app), newest: [] },
		openReports: app.lyricsReports.countOpen(),
		room: room
			? {
					id: room.id,
					code: room.code,
					// shortcut: rooms have no name yet, as the room snapshot says.
					name: '',
					here: roomMembership(app, roomId).here.length,
					cap: app.settings.getGlobal().maxPhones,
					host,
					...(hostName ? { hostName } : {})
				}
			: null,
		tvExtras
	};
}
