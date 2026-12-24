// The room's TV screens, split out of `ws/room.ts` (#5460): each screen's D-21 TvSnapshot, T-08's window timer, and
// T-05's making facts with a failed step's hold. The socket handler owns the sockets and broadcasts; this owns what a
// TV is shown.
import type { RoomSnapshot, TvSnapshot } from '../../contract/state';
import type { EncoreApp } from '../app';
import { guarded } from '../guarded';
import { leadInEndsAt, waitingTurnOf } from '../realtime';
import { FIXTURE_STAGE_AUDIO, FIXTURE_STAGE_AUDIO_MADE, fixtureIdeasOf, type FixtureTvFacts } from '../fixture-tv';
import { liveJoinOrigin, typedOrigin } from '../public-origin';
import { tvExtrasOf } from '../tv-extras';
import { makingFactsOf, type MakingFacts } from '../tv/making';
import { buildTvSnapshot, previousCodeOf, stageMediaOf, tvIdeasOf } from '../tv/tv-snapshot';
import type { createTvNotices } from '../tv/tv-notices';
import type { Ws } from './socket-data';
import type { TvChannel } from './tv';

interface RoomTvDeps {
	app: EncoreApp;
	tv: TvChannel;
	tvNotices: ReturnType<typeof createTvNotices>;
	/** One room broadcast, as the socket handler sends it. */
	broadcast: () => void;
}

export function createRoomTv({ app, tv, tvNotices, broadcast }: RoomTvDeps) {
	const state = app.state;

	// T-08's window: one more broadcast when it closes, so the TV leaves the test on time (D-13). The between-songs
	// cards it also timed (T-09, T-10, T-11) are gone: Between shows the next singer and the QR, nothing else (#6052).
	let testTimer: ReturnType<typeof setTimeout> | undefined;
	const timedBroadcast = guarded('room:test-window', () => broadcast());
	/** After each broadcast: one more when T-08's window closes. */
	function armHold(): void {
		clearTimeout(testTimer);
		const end = app.checks.testEndsAt();
		if (end === null || end <= app.now()) return;
		testTimer = setTimeout(timedBroadcast, end - app.now() + 1);
		testTimer.unref?.();
	}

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
		const previousCode = fixture
			? fixture.previousCode
			: previousCodeOf(app.rooms.codeState(app.activeRoomId), app.now());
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
			// T-02's Up for grabs, the room's own pick; a fixture room's songs aren't the box's, so it offers its own
			// (#3855: every fixture lobby has ideas to review, as a live room does).
			ideas: fixture ? fixtureIdeasOf(room) : tvIdeasOf(app.upForGrabs?.(), (id) => app.mediaById.get(id)),
			// D-47: the T-07 scene mirrors a blocked sound on the room's TV only; a copy is muted anyway.
			scene: {
				audioBlocked: tv.seated(ws) && screen.audioBlocked,
				// T-08: the room's TV, while the test tone waits for its answer (D-13); a fixture room says so itself.
				testing: fixture ? !!fixture.testing : tv.seated(ws) && (app.checks.testEndsAt() ?? 0) > app.now(),
				...(fixture?.boxReady === false && { boxReady: false }),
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
			// T-12 names tonight's singers whose phone has gone (#5356); a fixture room's people are its own.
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

	return { armHold, liveSteps, tvSnapshotOf };
}
