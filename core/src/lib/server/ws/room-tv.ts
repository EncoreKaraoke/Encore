// The room's TV screens, split out of `ws/room.ts` (#5460): each screen's D-21 TvSnapshot, the between-songs cards and
// their timer, and T-05's making facts with a failed step's hold. The socket handler owns the sockets and broadcasts;
// this owns what a TV is shown.
import type { RoomSnapshot, TvSnapshot } from '../../contract/state';
import type { EncoreApp } from '../app';
import type { RoomOutbox } from '../ports/room-outbox';
import { guarded } from '../guarded';
import { stageHeld } from '../nights/night-end';
import { leadInEndsAt } from '../realtime/player';
import { nextHoldWake, waitingTurnOf } from '../realtime/room-rules';
import { nextPlayable } from '../rotation';
import { FIXTURE_STAGE_AUDIO, FIXTURE_STAGE_AUDIO_MADE, fixtureIdeasOf, type FixtureTvFacts } from '../fixture-tv';
import { liveJoinOrigin, typedOrigin } from '../public-origin';
import { tvExtrasOf } from '../tv-extras';
import { tvFeaturedCrate } from '../tv/featured';
import { TvHolds } from '../tv/holds';
import { makingFactsOf, type MakingFacts } from '../tv/making';
import { buildTvSnapshot, previousCodeOf, stageMediaOf, TV_TIMINGS, tvIdeasOf } from '../tv/tv-snapshot';
import type { createTvNotices } from '../tv/tv-notices';
import type { Ws } from './socket-data';
import type { TvChannel } from './tv';

interface RoomTvDeps {
	app: EncoreApp;
	tv: TvChannel;
	tvNotices: ReturnType<typeof createTvNotices>;
	/** One room broadcast, as the socket handler sends it. */
	broadcast: () => void;
	/** Starts the turn a finished card held, through the hub. */
	reconcile: () => void;
}

export function createRoomTv({ app, tv, tvNotices, broadcast, reconcile }: RoomTvDeps) {
	const state = app.state;

	// D-21: the between-songs cards (T-09, T-10, T-11) and the one timer that ends each, so the TV leaves it on time.
	const holds = new TvHolds(TV_TIMINGS, (undo) => state.onRollback(undo));
	let holdTimer: ReturnType<typeof setTimeout> | undefined;
	// The last card's end starts the turn that waited for it (#5264); its publish broadcasts. Else one broadcast.
	const timedBroadcast = guarded('room:hold', () => (holds.due(app.now()) ? broadcast() : reconcile()));
	// The crate the featured card was asked for: another taking its slot (the phase's, after an unfeature) gets no card.
	let cardCrate: string | null = null;
	/** The card on show now: none over a song; a featured card ends with its crate (D-09, DL-BLD-96, #5265). */
	function holdNow(room: RoomSnapshot, featured: string | undefined) {
		if (featured !== cardCrate) holds.drop('featured');
		return holds.at(app.now(), room.now === null, turnWaits());
	}
	/** A turn would start now, as `nextToStart` reads it, so a gap gets one card (#5264). While the stage is held
	 *  (before Start the party, inside End the night's Undo) none would, so the cards run back to back. */
	const turnWaits = () => !stageHeld(app) && nextPlayable(state.entries, app.mediaById).next !== null;
	/** T-10 for the crate featured now. */
	function askFeatured(): void {
		// The card's ask goes back with a command that throws (`holds`), so its crate does too (#5740).
		const was = cardCrate;
		state.onRollback(() => (cardCrate = was));
		cardCrate = app.rooms.featured(app.activeRoomId).crateId;
		holds.ask({ kind: 'featured' });
	}
	/** After each broadcast: one more when the card on show ends, which shows the next or returns to the lobby, or
	 *  when T-08's window closes. */
	function armHold(): void {
		clearTimeout(holdTimer);
		const end = nextHoldWake(holds.endsAt(), app.checks.testEndsAt(), app.now());
		if (end === null) return;
		holdTimer = setTimeout(timedBroadcast, Math.max(0, end - app.now()) + 1);
		holdTimer.unref?.();
	}
	/** The cards' part of the room's outbox (`ports/room-outbox.ts`). */
	const tvCards: Pick<RoomOutbox, 'tvHold' | 'tvHoldsClear' | 'tvCardsDue' | 'tvCardEnd'> = {
		tvHold: (card) => (card.kind === 'featured' ? askFeatured() : holds.ask(card)),
		tvHoldsClear: () => holds.clear(),
		// Asked as a turn would start, on a clear stage: the gap's card shows from now, TV or none (#5264).
		tvCardsDue: () => (holds.at(app.now(), true, true), holds.due(app.now())),
		tvCardEnd: () => holds.end()
	};

	/** Each readiness step's live job for the song, undefined where none runs. */
	function liveSteps(songId: string) {
		return (['fetch', 'stems', 'align'] as const).map((job) => app.jobs.findLive(songId, job));
	}
	/** T-05's step rows from the song's jobs, the box's wait for it (#5160), and when the making failed. A failure still
	 *  inside T-05's hold schedules the one republish that moves the TVs on. */
	function makingFacts(songId: string): MakingFacts {
		const ready = app.workerHub.readyIn().get(songId);
		const { facts, holdEndsAt } = makingFactsOf(liveSteps(songId), app.jobs.lastChainJob(songId), ready);
		if (holdEndsAt !== null) holdEnds(holdEndsAt, songId);
		return facts;
	}
	/** One republish when a failed step's hold ends, so the TVs leave T-05 for the lobby with nothing else moving, and
	 *  T-02 shows Couldn't play for the turn's singer (T-05 §1, #5005), as a song failing on stage does (T-06). */
	const failedHolds = new Set<number>();
	function holdEnds(at: number, songId: string): void {
		const ms = at - app.now();
		if (ms <= 0 || failedHolds.has(at)) return;
		failedHolds.add(at);
		setTimeout(
			guarded('room:failed-hold', () => {
				failedHolds.delete(at);
				const turn = waitingTurnOf(state.entries, songId);
				if (turn) tvNotices.add({ key: 'fail.tv', by: { singerId: turn.singerId } });
				broadcast();
			}),
			ms + 50
		).unref?.();
	}
	/** `fixture`: a D-32 fixture room's own TV facts, which stand in for the box's (its code rotation, its start-up). */
	function tvSnapshotOf(ws: Ws, room: RoomSnapshot, fixture?: FixtureTvFacts): TvSnapshot {
		// A fixture room stands in for the box, so its screen is the room's TV: it plays, whoever holds the real seat.
		const own = fixture ? { ...tv.screenState(ws), copy: undefined } : tv.screenState(ws);
		const named = fixture?.role ? { ...own, role: fixture.role, name: 'Kitchen' } : own;
		const screen = fixture?.shutOut ? { ...named, ...fixture.shutOut } : named;
		const featuredCrate = fixture ? fixture.featuredCrate : tvFeaturedCrate(app);
		const previousCode = fixture
			? fixture.previousCode
			: previousCodeOf(app.rooms.codeState(app.activeRoomId), app.now());
		// A fixture room brings its own card and crate (T-09's and T-10's states); a real one asks the hub's.
		const hold = fixture ? (fixture.hold ?? null) : holdNow(room, featuredCrate?.id);
		// A fixture's song on stage plays on from when the fixture loaded (T-04). A `T-03/*` song's intro ends on its own
		// count, as the hub's does (D-37): from then it plays, so the stage takes it (#5352 holds a song still in its intro).
		const introOver =
			fixture?.introEndsAt !== undefined && room.now?.state === 'intro' && app.now() >= fixture.introEndsAt;
		const from = introOver ? fixture!.introEndsAt : fixture?.loadedAt;
		const staged =
			from && room.now
				? {
						...room,
						now: {
							...room.now,
							...(introOver && { state: 'playing' as const, startedAt: new Date(from).toISOString() }),
							positionAt: new Date(from).toISOString()
						}
					}
				: room;
		return buildTvSnapshot(staged, {
			now: app.now(),
			...(previousCode && { previousCode }),
			notices: fixture?.notices ?? tvNotices.live(),
			screen,
			// D-48: the box's extras for this screen; a fixture room's `?extras=` stands in for them (AR-49).
			extras: tvExtrasOf(app).effectiveFor(screen.id, fixture?.extras),
			...(featuredCrate && { featuredCrate }),
			// T-02's Up for grabs, the room's own pick; a fixture room's songs aren't the box's, so it offers its own
			// (#3855: every fixture lobby has ideas to review, as a live room does).
			ideas: fixture ? fixtureIdeasOf(room) : tvIdeasOf(app.upForGrabs?.(), (id) => app.mediaById.get(id)),
			// D-47: the T-07 scene mirrors a blocked sound on the room's TV only; a copy is muted anyway.
			scene: {
				audioBlocked: tv.seated(ws) && screen.audioBlocked,
				// T-08: the room's TV, while the test tone waits for its answer (D-13); a fixture room says so itself.
				testing: fixture ? !!fixture.testing : tv.seated(ws) && (app.checks.testEndsAt() ?? 0) > app.now(),
				...(fixture?.boxReady === false && { boxReady: false }),
				...(hold && { hold }),
				// T-03: the intro's countdown ends when the hub's does (D-37); a fixture room brings its own end.
				// DL-OWN-22: on the lead-in path the song already plays, and T-03 stays up until 2 s before its first line.
				introEndsAt: fixture ? (fixture.introEndsAt ?? null) : (state.playback.introUntil ?? leadInEndsAt({ state })),
				// #5355: a song left playing by End now keeps the stage up until it ends.
				...(!fixture && state.playback.isPlaying && { playing: true })
			},
			// T-02's last song (#5354): the hub's, or a fixture room's own.
			...(fixture
				? fixture.last && { payload: { last: fixture.last } }
				: app.lastSong && { payload: { last: app.lastSong } }),
			// T-11 and T-12 name tonight's singers whose phone has gone (#5356); a fixture room's people are its own.
			...(!fixture && { named: (id: string) => app.singers.byId(id) ?? undefined }),
			joinOrigin: liveJoinOrigin(app.settings, ws.data.joinOrigin ?? ''),
			typed: typedOrigin,
			// A fixture's songs aren't the box's media; the door serves their lyrics (`fixtureLyricDoc`).
			stage: fixture
				? () => ({
						stemsUrl: fixture.bakedKey ? FIXTURE_STAGE_AUDIO_MADE : FIXTURE_STAGE_AUDIO,
						...(fixture.bakedKey && { bakedKey: fixture.bakedKey }),
						lyricsUrl: fixture.lyrics === false ? '' : 'fixture'
					})
				: (songId) => stageMediaOf(app.mediaById.get(songId), state.playback.bakedKey ?? 0),
			// T-05 reads the box's own jobs; a fixture room brings its own steps (`?state=T-05`), and without them no T-05.
			...(fixture ? fixture.making && { making: () => fixture.making! } : { making: makingFacts })
		});
	}

	return { holds, timedBroadcast, turnWaits, askFeatured, armHold, liveSteps, tvSnapshotOf, tvCards };
}
