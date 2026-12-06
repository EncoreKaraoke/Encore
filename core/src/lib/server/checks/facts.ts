// D-13: what the setup checks read, from live state only: the TV seat and its last `tv:audio`, the join address, the
// workers' notes and profiles, the speed page's own numbers, the media volume's free space and tonight's plays. Nothing
// here is stored. See docs/SERVER.md#setup-checks.
import { statfsSync } from 'node:fs';
import type { EncoreApp } from '../app';
import { readySongs, speed } from '../jobs/metrics';
import { librarySizes } from '../media/library-manage';
import { mediaRoot } from '../media/paths';
import { retentionCapBytes } from '../media/retention';
import { startupAddress, typedOrigin } from '../public-origin';
import { isUnreachableJoinOrigin } from '../loopback';
import { joinAddressLabel } from '../../tv/join-address';
import type { CheckFacts, SoundState } from './build';

/** A check that has not answered by then reads not ready, never ready. */
export const CHECK_TIMEOUT_MS = 2_000;
/** The speed page's window, so the two say the same pace. */
const SPEED_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
/** Fewer songs than this and a typical pace is a guess, so the check names none. */
const SPEED_MIN_SONGS = 3;
/** A song's size when the library has none to measure: a 4 min song with its stems, a little over. */
const DEFAULT_SONG_BYTES = 60e6;
/** How far back "tonight" reaches for the test check. */
const TONIGHT_MS = 12 * 60 * 60 * 1000;

/** Resolves to `fallback` when `work` takes longer than CHECK_TIMEOUT_MS, so no check can hang the list. */
async function bounded<T>(work: () => Promise<T>, fallback: T): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<T>((r) => (timer = setTimeout(() => r(fallback), CHECK_TIMEOUT_MS)));
	try {
		return await Promise.race([work().catch(() => fallback), late]);
	} finally {
		clearTimeout(timer);
	}
}

/** What is free (under the library cap, when one is set), and how many of the library's median song fit in it. */
export async function space(app: EncoreApp): Promise<CheckFacts['space']> {
	const cap = retentionCapBytes();
	const sizes = await librarySizes(app.media.listReady(), app.mediaStore, cap);
	const bytes = Object.values(sizes.songs)
		.map((s) => s.bytes)
		.filter((b) => b > 0)
		.sort((a, b) => a - b);
	const median = bytes.length ? bytes[Math.floor(bytes.length / 2)]! : DEFAULT_SONG_BYTES;
	const disk = statfsSync(mediaRoot());
	let free = disk.bavail * disk.bsize;
	if (cap !== null) free = Math.min(free, Math.max(0, cap - sizes.totalBytes));
	return { freeBytes: free, songs: Math.floor(free / median) };
}

/** Sizing a large library takes seconds even sliced, so the checks' 15 s refresh reuses the last count. */
const SPACE_EVERY_MS = 60_000;
const spaceCounts = new WeakMap<
	EncoreApp,
	{ at: number; value: CheckFacts['space']; running: Promise<CheckFacts['space']> | null }
>();

/** The space fact: one count at a time, a fresh one at most every SPACE_EVERY_MS, and until it lands the last one. */
function spaceNow(app: EncoreApp): Promise<CheckFacts['space']> {
	let c = spaceCounts.get(app);
	if (!c) spaceCounts.set(app, (c = { at: -Infinity, value: null, running: null }));
	const count = c;
	if (!count.running && app.now() - count.at >= SPACE_EVERY_MS)
		count.running = space(app)
			.then((v) => ((count.at = app.now()), (count.value = v)))
			.catch(() => count.value)
			.finally(() => (count.running = null));
	return count.running ? bounded(() => count.running!, count.value) : Promise.resolve(count.value);
}

/** D-16: a typical song's making time in minutes (p50), or null with too few songs; the make check and T-05 read it. */
export function typicalMinutes(app: EncoreApp): number | null {
	const since = app.now() - SPEED_WINDOW_MS;
	const s = speed(readySongs(app.attempts.finishedSince(since, 2_000), since).songs);
	if (s.n < SPEED_MIN_SONGS || s.p50Multiple === null || s.p50AudioSec === null) return null;
	return (s.p50Multiple * s.p50AudioSec) / 60;
}

/** shortcut: no short test song ships yet (D-37 plays one); until then the newest song with lyrics played tonight. */
function lastPlayed(app: EncoreApp): CheckFacts['lastPlayed'] {
	const plays = app.playLog.since(app.now() - TONIGHT_MS);
	for (let i = plays.length - 1; i >= 0; i--) {
		const m = app.mediaById.get(plays[i]!.mediaId);
		if (m?.lyricsStatus === 'ready') return { title: m.title };
	}
	return null;
}

/** "Phones can join"'s address, or null when there is none a phone can open: loopback or a single-label name reads
 *  not ready, since the TV's QR would name an address no phone reaches. */
export function joinFact(join: string | null): CheckFacts['joinAddress'] {
	return join && !isUnreachableJoinOrigin(join) ? joinAddressLabel(typedOrigin(join)) : null;
}

export async function gatherFacts(app: EncoreApp, sound: SoundState, recheckAt: number | null): Promise<CheckFacts> {
	const tv = app.screens?.list().find((s) => s.isTv);
	const join = startupAddress();
	return {
		now: app.now(),
		tvName: tv?.name ?? null,
		tvAudio: app.screens?.audio() ?? null,
		sound,
		joinAddress: joinFact(join),
		joinHttps: join?.startsWith('https:') ?? false,
		workers: app.workerHub.workers().map((w) => ({
			capabilities: w.capabilities,
			...(w.profile?.device ? { device: w.profile.device } : {}),
			notes: w.warnings ?? [],
			...(w.lyricsAt !== undefined ? { lyricsAt: w.lyricsAt } : {})
		})),
		canMake: app.workerHub.canMake(),
		typicalMinutes: typicalMinutes(app),
		recheckAt,
		space: await spaceNow(app),
		lastPlayed: lastPlayed(app),
		adminName: app.people.adminName()
	};
}
