// What a viewer's room is: the facts every snapshot reads alike, read once per broadcast, and the room through the
// viewer's redaction. Who is sent it, and when, stays in `room.ts`. Split from room.ts (#5852).

import type { SentCheer } from '../../contract/ops';
import type { Cheers, PhoneRoom, RoomSnapshot } from '../../contract/state';
import type { EncoreApp } from '../app';
import type { RoomOutbox } from '../ports/room-outbox';
import {
	buildRoomSnapshot,
	leadInEndsAt,
	phoneRoomOf,
	redactFor,
	songOverdueOf,
	StageBeat,
	StageLyrics,
	upAfterOf,
	type Sync
} from '../realtime';
import { accountsOf } from '../singers/me';
import { visualKey } from '../media/paths';
import { phoneCap } from '../singers/join';
import { hostNow } from '../rooms/room-gate';
import { inviteViews } from '../rooms/handover';
import { boxWarnings, forGuest } from '../checks/build';
import { recapNow } from '../nights/recap';
import { endAfterView, endedView, partyStarted } from '../nights/night-end';
import { failedTonight } from '../songs/failed-tonight';
import type { createRoomPresence } from './room-presence';
import type { createRoomTv } from './room-tv';
import type { TvChannel } from './tv';
import type { Ws } from './socket-data';

/** What every viewer's snapshot reads alike, read once per broadcast and shared by its sockets (#2315). */
export type RoomFacts = Omit<Parameters<typeof buildRoomSnapshot>[2], 'viewer'>;

export interface RoomViewRoom {
	app: EncoreApp;
	tv: TvChannel;
	presence: Pick<ReturnType<typeof createRoomPresence>, 'membership' | 'calling' | 'sockets'>;
	/** The room's broadcast, read when it is called: the ring that makes it is built after this. */
	broadcast: () => void;
	cheersNow: () => Cheers;
	/** NEW-01: a singer's person's recent cheers, newest first. */
	sentCheers: (singerId: string) => SentCheer[];
	/** T-05's making facts per song (`room-tv.ts`), read when it is called. */
	liveSteps: ReturnType<typeof createRoomTv>['liveSteps'];
}

export function createRoomView({ app, tv, presence, broadcast, cheersNow, sentCheers, liveSteps }: RoomViewRoom) {
	const state = app.state;
	const roomSockets = presence.sockets;

	// D-26: the song on stage's beat, read once per song; it goes out with the next broadcast once it is in.
	const stageBeat = new StageBeat({
		read: async (id) => {
			const body = await app.mediaStore.get(visualKey(id));
			return body ? new Response(body).json() : null;
		},
		persist: (m) => app.media.upsert(m),
		ready: () => broadcast()
	});
	const stageLyrics = new StageLyrics(async (ref) => {
		const body = await app.mediaStore.get(ref);
		return body ? new Response(body).json() : null;
	});

	function roomFacts(): RoomFacts {
		const onStage = state.entries.find((e) => e.id === state.playback.currentEntryId);
		const onStageMedia = onStage ? app.mediaById.get(onStage.mediaId) : undefined;
		stageBeat.load(onStageMedia);
		stageLyrics.load(onStageMedia);
		// The totals and each phone's own songs (D-17). Away people are still in the room, so going away moves no recap
		// (one delta per here/away move, D-20).
		const { here, away } = presence.membership();
		const recap = recapNow(app, here.length + away.length);
		// Read once per song per broadcast: every socket's view asks the same question.
		const failed = new Map<string, boolean>();
		const songFailed = (id: string) => failed.get(id) ?? failed.set(id, failedTonight(app, id)).get(id)!;
		// #5160: the box's whole line read once, on the first turn that asks.
		let ready: ReturnType<EncoreApp['workerHub']['readyIn']> | undefined;
		const readyOf = (id: string) => (ready ??= app.workerHub.readyIn()).get(id);
		const late = new Map<string, boolean>();
		const songOverdue = (id: string) =>
			late.get(id) ?? late.set(id, songOverdueOf(liveSteps(id), readyOf(id))).get(id)!;
		const ended = endedView(app);
		const endAfter = endAfterView(app);
		return {
			songFailed,
			songOverdue,
			songReadySec: (id) => readyOf(id)?.sec ?? null,
			roomId: app.activeRoomId,
			nightId: app.nights.nightOf(app.activeRoomId, app.now()),
			code: app.rooms.byId(app.activeRoomId)?.code ?? '',
			tvStatus: tv.status(),
			screens: app.screens?.screens() ?? [],
			// Until the room's TV says (`tv:caps`), it can: today's TVs try, and fall back.
			canKey: tv.canKey() !== false,
			keyUnmade: (id, key) => app.workerHub.keyUnmade(id, key),
			leadIn: leadInEndsAt({ state }) !== null,
			calling: presence.calling(),
			now: app.now(),
			positionAt: state.positionAt,
			headRev: state.headRev,
			cheers: cheersNow(),
			awaySince: (id) => app.presence.awaySinceOf(id, app.now()),
			// A turn's row is written just after its handoff frame; recordTurn broadcasts again once it is.
			sungTonight: (id) => app.nights.finishedBy(id, () => app.singers.byId(id)?.personId ?? null),
			recap: recap.recap,
			tonight: recap.mine,
			sentCheers,
			cap: phoneCap(app),
			host: hostNow(app),
			phase: app.phases.view(),
			featuredCrateId: app.rooms.featured(app.activeRoomId).crateId,
			featuredShelf: app.rooms.featuredShelf(app.activeRoomId),
			cratesRev: app.cratesRev ?? 0,
			boxAdmin: app.people.adminName(),
			handover: inviteViews(app),
			beat: (id, positionSec) => stageBeat.of(id, positionSec),
			// shortcut: no socket is an admin's until the admin channel (D-45, ENC-API-092), so every socket gets the
			// guest copy; the admin reads the details from GET /api/room/checks.
			checks: forGuest(app.checks.list()),
			boxWarnings: boxWarnings(app.checks.list(), { canMake: app.workerHub.canMake() }),
			ended,
			account: accountsOf(app, () => [...roomSockets].flatMap((ws) => (ws.data.singerId ? [ws.data.singerId] : []))),
			started: partyStarted(app),
			endAfter,
			upAfter: upAfterOf(state.entries, state.playback, state.onDeckOf(state.entries), {
				lastTurnId: endAfter?.turnId ?? null,
				ending: ended !== null
			})
		};
	}

	/** The room as `viewer` may see it: today's state through the same redaction the old wire uses. A broadcast hands
	 *  every socket the same `facts`; a lone read (a hello, the TV page) reads its own. */
	function viewOf(viewer: string | undefined, sync: Sync, facts: RoomFacts = roomFacts()): RoomSnapshot {
		const seen = redactFor(sync, state.entries, viewer, app.mediaById)[0] as Sync;
		return buildRoomSnapshot(seen, state.playback, { ...facts, viewer });
	}
	/** Fixture builds only (#5184): singers whose phones don't hear the night end until their next API write, so a
	 *  probe can tap Leave on a phone that missed it. Only the fixture door (dev/fixture-route.ts, which only a fixture
	 *  build contains) fills it, so everywhere else it stays empty. */
	const endHeld = new Set<string>();
	const holdsEnd = (ws?: Ws) => !!ws?.data.singerId && endHeld.has(ws.data.singerId);
	/** The room a phone is sent (`phoneRoomOf`); a TV's keeps each burst's `by` for T-04's lane. With no socket (the
	 *  fixture door's room, fixture builds only) it is sent as to a joined phone. */
	const asPhone = (room: RoomSnapshot, ws?: Ws): PhoneRoom =>
		phoneRoomOf(room, { isAdmin: ws?.data.isAdmin, endHeld: holdsEnd(ws), joined: !ws || !!ws.data.singerId });
	const holdEnd: RoomOutbox['holdEnd'] = (singerId, held) => {
		if (held) endHeld.add(singerId);
		// Let through: the next broadcast's diff from the held view sends this phone what it missed.
		else if (endHeld.delete(singerId)) broadcast();
	};

	return { stageBeat, stageLyrics, roomFacts, viewOf, asPhone, holdsEnd, holdEnd };
}
