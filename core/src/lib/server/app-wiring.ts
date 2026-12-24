// What the app's parts are wired with: the roster, the room-wide sync and the hub's hooks. `compose.ts` builds the app
// with these, and `app.ts` re-exports them, so neither of those two files is imported here.

import type { EncoreApp } from './app-type';
import type { SingerRepository } from './singers/repository';
import type { RoomRepository } from './rooms/repository';
import type { PresenceTracker } from './realtime/presence';
import { hostNow, roomGate } from './rooms/room-gate';
import { cancelJobsForMedia } from './jobs/cancel';
import { reprioritizeProcessForMedia } from './jobs/reprioritize-process';
import { prepareTurn } from './jobs/start-process';
import { failedTonight } from './songs/failed-tonight';
import { recordTurn } from './nights/service';
import { endedView, onStaged, partyStarted, settleEndAfter, stageHeld } from './nights/night-end';
import { syncEvent, type HubDeps, type Publish } from './realtime/hub';
import { deleteMediaEntirely, type DeleteMediaResult } from './media/delete';
import { isPlayable, type ServerEvent, type QueueEntry } from '../contract';
import { perApp } from './per-app';
import type { NightEndDeps } from './nights/deps';
import type { RecordDeps } from './nights/service';
import type { JobsDeps } from './jobs/deps';
import type { RoomGateDeps } from './rooms/room-gate';

/** What the live roster reads. */
type RosterDeps = Pick<EncoreApp, 'activeRoomId' | 'presence' | 'rooms' | 'singers' | 'state'>;

/** What the hub's hooks read of the app (#5430): the room's services, not the HTTP or admin side. */
export type HubApp = RosterDeps &
	NightEndDeps &
	JobsDeps &
	RecordDeps &
	RoomGateDeps &
	Pick<
		EncoreApp,
		| 'bans'
		| 'failedSwaps'
		| 'pendingDeletes'
		| 'playFailures'
		| 'plays'
		| 'popularity'
		| 'stemsConverting'
		| 'upForGrabs'
	>;

/** The live roster (#3954): tonight's joiners, plus anyone a turn or presence still names, so past parties stay out. */
export function tonightSingers(app: RosterDeps): ReturnType<SingerRepository['listTonight']> {
	return rosterOf(app.singers, app.rooms, app.activeRoomId, app.state.entries, app.presence);
}

/** {@link tonightSingers} from its parts: the room's ordering reads it before `app` exists. */
export function rosterOf(
	singers: SingerRepository,
	rooms: RoomRepository,
	roomId: string,
	entries: readonly QueueEntry[],
	presence: PresenceTracker
): ReturnType<SingerRepository['listTonight']> {
	return singers.listTonight(roomId, rooms.startedAt(roomId), [...singerIdsOf(entries), ...presence.known()]);
}

/** Every singer a turn names, its duet partner included. */
const singerIdsOf = (entries: readonly QueueEntry[]): string[] =>
	entries.flatMap((e) => (e.partnerId ? [e.singerId, e.partnerId] : [e.singerId]));

/** Puts `map`'s entry for `key` back as it is now if the running command throws (`state.onRollback`, #5740). */
function keepOnRollback<V>(app: Pick<EncoreApp, 'state'>, map: Map<string, V> | undefined, key: string): void {
	if (!map) return;
	const had = map.has(key);
	const was = map.get(key);
	app.state.onRollback(() => (had ? map.set(key, was as V) : map.delete(key)));
}

/** A room-wide `queue:sync`, for the hub's own re-sends (a song turned ready, the maker verdict moved, a rename).
 *  `emptied`: the queue just went empty, so Up for grabs picks its songs again. */
export function roomSyncOf(
	app: RosterDeps & Pick<EncoreApp, 'mediaById' | 'settings' | 'upForGrabs' | 'workerHub'>,
	{ emptied = false }: { emptied?: boolean } = {}
): Extract<ServerEvent, { type: 'queue:sync' }> {
	return syncEvent(app.state, {
		mediaById: app.mediaById,
		listSingers: () => tonightSingers(app),
		listOnline: () => app.presence.online(),
		getSettings: () => app.settings.getEffective(app.activeRoomId),
		canMake: () => app.workerHub.canMake(),
		canFetch: () => app.workerHub.canFetch(),
		canShift: () => app.workerHub.canShift(),
		upForGrabs: () => app.upForGrabs?.(emptied)
	});
}

const serverRoomOf = perApp('hub.serverRoom', (): { hooks?: HubDeps } => ({}));

/** For a server-side change that drives applyQueueOp directly, not handleQueueCommand, so a no-op idempotency
 *  ledger is correct. */
export function serverHub(app: HubApp, actorSingerId?: string): HubDeps {
	// The room's hooks are built once per app, as a socket builds its own (#5430); only the sender is per call. Rebuilt
	// when the two objects the bag holds by value are replaced (a harness swapping in its own state).
	const slot = serverRoomOf(app);
	let room = slot.hooks;
	if (!room || room.state !== app.state || room.mediaById !== app.mediaById) {
		room = slot.hooks = roomHooks(app, {
			broadcast: (e) => app.publish(e),
			actorSingerId: undefined,
			listOnline: () => app.presence.online(),
			listAway: () => [],
			seenOp: () => false,
			hasOp: () => false
		});
	}
	return forActor(app, room, { actorSingerId, seenOp: () => false, hasOp: () => false });
}

export function deleteSongNow(app: EncoreApp, mediaId: string, actorSingerId?: string): DeleteMediaResult {
	const out = deleteMediaEntirely(mediaId, {
		hub: serverHub(app, actorSingerId),
		media: app.media,
		cancel: { jobs: app.jobs, now: app.now },
		store: app.mediaStore
	});
	// D-46: a deleted song's open lyrics reports close with it, a merge's dropped song included (#3908).
	if (out.deleted) app.lyricsReports.closeForMedia(mediaId, 'fixed', 'admin:delete', app.now());
	return out;
}

/** The genuinely per-socket inputs to a HubDeps bag. Everything else is read off `app` by {@link buildHubDeps}. */
export interface HubDepsPerFrame {
	/** Broadcast to the whole room: `app.publish`, the one sink setPublish wraps at boot, for HTTP and socket alike. */
	broadcast: Publish;
	actorSingerId: string | undefined;
	listOnline: () => string[];
	/** Singer ids in the room but unreachable (locked phone, pocket). */
	listAway: () => string[];
	/** Idempotency ledger, RECORD-ON-CHECK — true if already applied, else records it. */
	seenOp: (clientOpId: string) => boolean;
	/** NON-RECORDING peek at the same ledger (validation-failure re-ack path). */
	hasOp: (clientOpId: string) => boolean;
	/** Is a TV connected to this room? The socket path's own answer; without one, buildHubDeps asks the TV channel
	 *  (`app.screens.connected`). See HubDeps.tvConnected. */
	tvConnected?: () => boolean;
}

/** The inputs that name a frame's sender; the rest of a HubDeps bag is the room's and can be built once. */
export type HubDepsActor = Pick<HubDepsPerFrame, 'actorSingerId' | 'seenOp' | 'hasOp'>;

/** `deps` with its sender swapped for `actor`: the room's hooks are kept, only the sender's own keys are new. */
export function forActor(app: RoomGateDeps, deps: HubDeps, actor: HubDepsActor): HubDeps {
	const { actorSingerId, seenOp, hasOp } = actor;
	return {
		...deps,
		actorSingerId,
		// Read per call from the room's stored host (D-02), so a host who stopped is a guest from the next frame.
		roomGate: (control) => roomGate(app, actorSingerId, control),
		isHost: () => !!actorSingerId && hostNow(app)?.by.singerId === actorSingerId,
		seenOp,
		hasOp
	};
}

/**
 * The single place the hub's optional hooks are wired to live services — a new hook goes HERE, not at
 * every composition site. The sender's own keys are added by {@link forActor}, so a socket builds the rest once.
 */
export function buildHubDeps(app: HubApp, perFrame: HubDepsPerFrame): HubDeps {
	return forActor(app, roomHooks(app, perFrame), perFrame);
}

function roomHooks(app: HubApp, perFrame: HubDepsPerFrame): HubDeps {
	return {
		state: app.state,
		publish: perFrame.broadcast,
		mediaById: app.mediaById,
		listSingers: () => tonightSingers(app),
		listOnline: perFrame.listOnline,
		listAway: perFrame.listAway,
		// Boot's resumeWait and every HTTP path build no socket, so they ask the TV channel itself: without it, a held
		// song read "unknown" as "a TV is here" and started with no TV (#4137). No TV channel (a test's app): as before.
		tvConnected: perFrame.tvConnected ?? (() => app.screens?.connected?.() ?? true),
		tvCanKey: () => app.screens?.canKey?.(),
		// Held before Start the party (D-39), from End the night until its Undo or close (D-23), and after One more song.
		stageHeld: () => stageHeld(app),
		cardsDue: () => app.outbox.tvCardsDue(),
		stemsBusy: (mediaId) => app.stemsConverting?.has(mediaId) ?? false,
		endCards: () => app.outbox.tvCardEnd(),
		songEnded: () => app.outbox.songEnded(),
		nightEnding: () => endedView(app) !== null,
		partyStarted: () => partyStarted(app),
		showsStart: (ids) => app.outbox.showsStart(ids),
		tvShowsIntro: () => app.outbox.tvShowsIntro(),
		singerAway: (id) => app.presence.awaySinceOf(id, app.now()) !== undefined,
		getSettings: () => app.settings.getEffective(app.activeRoomId),
		canMake: () => app.workerHub.canMake(),
		canFetch: () => app.workerHub.canFetch(),
		canShift: () => app.workerHub.canShift(),
		upForGrabs: () => app.upForGrabs?.(),
		onNowPlaying: (e) => {
			app.plays.onNowPlaying(e);
			onStaged(app, e?.id ?? null);
		},
		onSang: (singerId) => app.singers.markSang(singerId, app.now()),
		recordAdd: (mediaId) => app.popularity.recordAdd(mediaId, app.now()),
		// Stops the process, settles the media back to un-processed, tells the room. No-ops when a shared process is still needed by another entry.
		onEntryRemoved: (mediaId: string, remainingEntries: QueueEntry[]) =>
			cancelJobsForMedia(mediaId, {
				jobs: app.jobs,
				remainingEntries,
				now: app.now,
				mediaById: app.mediaById,
				broadcast: perFrame.broadcast
			}),
		// A turn is never booked for a song nothing will make (#1162): the add makes it, as Sing does.
		prepareAdd: (mediaId, singerId) => prepareTurn(app, mediaId, singerId),
		failedTonight: (mediaId) => failedTonight(app, mediaId),
		songReady: (mediaId) => {
			const m = app.mediaById.get(mediaId);
			return !!m && isPlayable(m);
		},
		// `?.`: some tests hand in a partial app with no play log.
		wasStaged: (turnId) => (app.playLog?.startedAt(turnId) ?? null) !== null,
		turnIdElsewhere: (turnId) => app.rooms.turnHeldElsewhere(app.activeRoomId, turnId),
		// The add-side mirror: a process filed at NO_QUEUE_PRIORITY is pulled to the turn's rotation position and dispatch kicked. No-ops with no process in flight.
		onEntryAdded: (mediaId: string, entries: QueueEntry[]) =>
			reprioritizeProcessForMedia(mediaId, {
				jobs: app.jobs,
				entries,
				now: app.now,
				dispatch: () => app.workerHub.dispatch()
			}),
		onSwapped: (turnId, from, to) => {
			const job = app.jobs.lastChainJob(from);
			if (!job || !app.jobs.songFailed(from, app.now())) return;
			keepOnRollback(app, app.failedSwaps, from);
			app.failedSwaps?.set(from, { jobId: job.id, turnId, mediaId: to });
		},
		onKeyChanged: (entryId) => app.nights.keyChanged(entryId),
		onTurnEnded: (entry, end, endedWith) => {
			const cheers = recordTurn(app, entry, end, endedWith);
			// The hand-off's memory goes back with a command that throws, as its rows do (#5740).
			const lastSong = app.lastSong;
			app.state.onRollback(() => (app.lastSong = lastSong));
			keepOnRollback(app, app.playFailures, entry.mediaId);
			if (end === 'failed') app.playFailures?.set(entry.mediaId, app.now());
			else if (end === 'finished') app.playFailures?.delete(entry.mediaId);
			const partnerId = entry.duet?.state === 'joined' ? entry.partnerId : undefined;
			// A song that couldn't play is no last song: the ticker never names it, and the one before stays.
			if (end !== 'failed')
				app.lastSong = {
					turnId: entry.id,
					songId: entry.mediaId,
					singer: { singerId: entry.singerId },
					...(partnerId && { partner: { singerId: partnerId } }),
					// R4C-11: only a song sung to its end says "Nice one".
					skipped: end !== 'finished',
					endedAt: new Date(app.now()).toISOString(),
					// NEW-08 (AT-CH-03): the song's cheer total reaches the TV with the turn's end, for Between's burst.
					...(cheers > 0 && { cheers })
				};
			if (end === 'failed') app.outbox.songFailed({ singerId: entry.singerId });
			// D-39: One more song's turn just ended, so the night ends now.
			settleEndAfter(app);
		},
		isDeleting: (mediaId) => app.pendingDeletes.has(mediaId),
		bannedShame: (mediaId) => {
			const m = app.mediaById.get(mediaId);
			return m ? (app.bans?.shameOf(m) ?? null) : null;
		},
		// Still present (here or away) or in a turn, a duet partner's included: narrower than `listTonight` on purpose,
		// whose since-Start arm keeps a singer who left (#4602).
		inRoom: (singerId) => app.presence.known().includes(singerId) || singerIdsOf(app.state.entries).includes(singerId),
		// The actor's kept person rides along, as on every PersonRef, and the room's clock stamps it.
		notice: (n) => {
			const personId = app.singers?.byId(n.by.singerId)?.personId;
			app.outbox.roomChanged({
				...n,
				by: personId ? { ...n.by, personId } : n.by,
				at: new Date(app.now()).toISOString()
			});
		},
		// One person's phones only (D-07's "said not this time" goes to the inviter alone), once the command commits: one
		// that throws took the decline back, so it says nothing (#5774).
		noticeTo: (singerId, n) =>
			app.state.afterCommit(() => app.outbox.toSinger(singerId, { t: 'event', e: { kind: 'notice', notice: n } })),
		now: () => app.now()
	};
}
