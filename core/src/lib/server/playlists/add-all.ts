// Add all (03 D-08, G-16): a playlist's songs into the caller's picks, up to the pick limit; fair order still decides
// when each plays. The preview counts beforehand; the add counts again when it runs. See docs/SERVER.md#playlists.
import {
	PROCESSES_UNCAPPED,
	inLine,
	isWaiting,
	ulid,
	type AddAllReport,
	type Media,
	type ServerEvent
} from '../../contract';
import type { EncoreApp } from '../app';
import { countInFlightProcesses, maxProcessesPerSinger, processState } from '../jobs/process';
import { handleQueueCommand } from '../realtime/hub';
import { bansOf } from '../banned';
import type { PlaylistRow } from './repository';
import { libraryFor, origin } from './service';
import { makeMinOf } from '../songs/catalog';
import type { PlaylistsDeps } from './deps';

/** The playlist's songs, the room's pick limit and ban list, and the line's own gate (`serverHub`). */
type AddAllDeps = PlaylistsDeps & Pick<EncoreApp, 'activeRoomId' | 'bans' | 'serverHub' | 'settings'>;
/** Adding or taking out turns goes through the line's gate, as a phone's own op does. */
type LineDeps = Pick<EncoreApp, 'now' | 'serverHub' | 'state'>;

interface Plan {
	report: AddAllReport;
	/** The songs that fit, in list order. */
	fits: string[];
}

/** Each item sorted into the five counts. Every song that fits takes one of the room's songs per guest (D-43, as the
 *  line add counts them); past that it is `dontFit`. A song already being made, or held (D-12), takes no process; one
 *  needing a new process also takes a slot of the singer's cap (`max_processes_per_singer`). A song not ready whose
 *  making failed tonight is `cantMake` (D-11). */
function plan(app: AddAllDeps, row: PlaylistRow, singerId: string): Plan {
	// Another singer's waiting Surprise counts as gone, as the list shows it (#4569).
	const lib = libraryFor(app, singerId);
	const waiting = app.state.entries.filter((e) => e.singerId === singerId && isWaiting(e));
	const mine = new Set(waiting.map((e) => e.mediaId));
	const limit = app.settings.getEffective(app.activeRoomId).room.songsPerGuest;
	let picks = limit == null ? Infinity : Math.max(0, limit - waiting.length);
	const deps = {
		mediaById: app.mediaById,
		state: app.state,
		jobs: app.jobs,
		getSettings: () => app.settings.getJobSettings()
	};
	const cap = maxProcessesPerSinger(deps);
	let slots = cap === PROCESSES_UNCAPPED ? Infinity : Math.max(0, cap - countInFlightProcesses(singerId, deps));
	const report: AddAllReport = { ready: 0, needPrep: 0, cantMake: 0, already: 0, dontFit: 0 };
	const fits: string[] = [];
	const held = !app.workerHub.canMake();
	const seen = new Set<string>();
	let prepMin: number | null = 0;
	for (const item of app.playlists.itemsOf([row.id])) {
		const media: Media | undefined = lib.get(origin(item.mediaRefSource, item.mediaRef));
		// A song that left the library, or a banned one (D-49): the line would refuse it, so it is counted, not tried.
		if (!media || bansOf(app).shameOf(media)) {
			report.cantMake++;
			continue;
		}
		if (mine.has(media.id) || seen.has(media.id)) {
			report.already++;
			continue;
		}
		const state = processState(media.id, deps);
		// D-11: one whose making failed tonight can't be made either, as the list itself tags it (service.ts).
		const failed = state !== 'ready' && state !== 'playing' && app.jobs.songFailed(media.id, app.now());
		if (state === 'unknown' || state === 'not-processable' || failed) {
			report.cantMake++;
			continue;
		}
		seen.add(media.id);
		// D-12: with no maker in the room a song still to be made is held, and waits in its place like a ready one.
		const noProcess = state === 'ready' || state === 'playing' || held;
		if (noProcess) report.ready++;
		else {
			report.needPrep++;
			// #5160: the longest make among them, or none once any can't be told.
			const min = makeMinOf(app, media);
			prepMin = min === null || prepMin === null ? null : Math.max(prepMin, min);
		}
		const newProcess = !noProcess && state !== 'processing';
		if (picks > 0 && (!newProcess || slots > 0)) {
			picks--;
			if (newProcess) slots--;
			fits.push(media.id);
		} else report.dontFit++;
	}
	if (report.needPrep && prepMin) report.prepMin = prepMin;
	return { report, fits };
}

export const addAllPreview = (app: AddAllDeps, row: PlaylistRow, singerId: string): AddAllReport =>
	plan(app, row, singerId).report;

/** One song into `singerId`'s picks through the line's own gate (hub.ts), broadcast as line deltas: the new turn's id,
 *  or null when the line refused it. */
export function addTurn(app: LineDeps, singerId: string, mediaId: string): string | null {
	const id = ulid(app.now());
	let refused = false;
	const onReject = (e: ServerEvent) => void (refused ||= e.type === 'op:reject');
	const entry = { id, mediaId, singerId, status: 'queued' as const, addedAt: app.now(), rotationSeq: 0 };
	handleQueueCommand({ clientOpId: ulid(app.now()), op: { op: 'line.add', entry } }, app.serverHub(singerId), onReject);
	return refused ? null : id;
}

/** Counts again and adds what fits now; a song the line refuses at that moment counts as `dontFit`, so `added` may be
 *  smaller than the preview. */
export function addAll(
	app: AddAllDeps,
	row: PlaylistRow,
	singerId: string,
	add: (mediaId: string) => string | null = (m) => addTurn(app, singerId, m)
): AddAllReport {
	const { report, fits } = plan(app, row, singerId);
	const added: string[] = [];
	for (const mediaId of fits) {
		const turnId = add(mediaId);
		if (turnId) added.push(turnId);
		else report.dontFit++;
	}
	return { ...report, added, place: placeOf(app, singerId) };
}

/** D-25's place of the singer's first turn in the line, as the room's snapshot numbers it (room-snapshot.ts), so the
 *  toast can name it without waiting for the line's deltas (#5456). shortcut: a duet partner's turn isn't counted. */
function placeOf(app: Pick<EncoreApp, 'state'>, singerId: string): number | null {
	const line = app.state.entries.filter((e) => isWaiting(e) && inLine(e)).sort((a, b) => a.rotationSeq - b.rotationSeq);
	const i = line.findIndex((e) => e.singerId === singerId);
	return i < 0 ? null : i + 1;
}

/** G-16's Undo (#5456): the batch out of the line in one step, all or nothing. A turn gone, on stage or sung stays as it
 *  is (#5298); a turn that isn't the singer's refuses the whole batch, so nothing is taken out. */
export function undoAddAll(app: LineDeps, singerId: string, turnIds: string[]): boolean {
	const onStage = app.state.playback.currentEntryId;
	const take: string[] = [];
	for (const id of turnIds) {
		const e = app.state.entries.find((x) => x.id === id);
		if (!e || id === onStage || !isWaiting(e)) continue;
		if (e.singerId !== singerId) return false;
		take.push(id);
	}
	// Each is the singer's own waiting turn, which no lock or hold refuses (hub.ts `entryOpRefusal`). One transaction
	// (#5428 slice 5): the line is written to disk once, at its end, and a throw part-way leaves it as it was.
	const hub = app.serverHub(singerId);
	app.state.atomically(() => {
		for (const id of take) handleQueueCommand({ clientOpId: ulid(app.now()), op: { op: 'line.remove', id } }, hub);
	});
	return true;
}
