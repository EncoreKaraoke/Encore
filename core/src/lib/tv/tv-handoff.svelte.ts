// THE TV'S PLAYBACK AND HANDOFF (#1655): what the two player slots hold, the song on screen and the one warming,
// and the handoff between them: the intro card's hold, its led exit, and the "wouldn't play" notice. The page reads
// `stage` and wires the players' callbacks to these functions.
import { isPlayable, SKIP_NOTICE_MS, type Media, type QueueEntry } from '$lib/contract';
import type { EndStatus, GaplessController, Slot } from './gapless';
import { snapshot, type PlaybackSnapshot } from './catalog';
import { telemetryFrame } from './telemetry';
import type { tvRoom } from './tv-room.svelte';

type Room = Pick<ReturnType<typeof tvRoom>['room'], 'seatMine' | 'isPlaying' | 'seekSec'>;

/** How long a handoff card stays fully readable, at least, before a led exit. shortcut: a fixed beat, not a token
 *  (it is a reading time, not a motion); make it a setting if hosts ask for a different one. */
const READABLE_BEAT_MS = 600;

/** A `<time>` custom property of :root (`0.25s`, `250ms`) in ms; 0 when it is not set. */
export function cssTimeMs(name: string): number {
	const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
	const n = parseFloat(v);
	return Number.isFinite(n) ? (v.endsWith('ms') ? n : n * 1000) : 0;
}

/** The visible slot carries `current` and the hidden one pre-warms `upNext`, so ONE mapping serves both rows. */
function bySlot<T>(visibleSlot: Slot, onVisible: T, onHidden: T): { A: T; B: T } {
	return visibleSlot === 'A' ? { A: onVisible, B: onHidden } : { A: onHidden, B: onVisible };
}

export function tvHandoff(
	ctl: GaplessController,
	d: {
		room: Room;
		send: (e: ReturnType<typeof telemetryFrame>, opts: { quiet: boolean }) => void;
		mediaOf: (entry: QueueEntry | null) => Media | null;
		singerName: (id: string | undefined) => string;
		songIntroMs: () => number;
		reducedMotion: () => boolean;
	}
) {
	const { room, mediaOf, singerName } = d;
	// ONE `$state` object, as the room's: its fields are the page's reads (CLAIM 13's /tv).
	const stage = $state({
		current: null as QueueEntry | null,
		upNext: null as QueueEntry | null,
		tvState: ctl.state,
		// The entry the controller has the visible slot on. A natural end with a missed preload moves it to `upNext` a
		// server round trip BEFORE `current` follows, so it is how the loading card tells its song from the one that
		// ended.
		stageEntryId: null as string | null,
		visible: 'A' as Slot,
		positionSec: 0,
		durationSec: 0,
		// THE SNAPSHOT SEAM. A live `Media` is not assignable here, so the only way a song reaches a player slot is
		// through `snapshot()` in `syncSlots()` — on an explicit playback transition and at no other time.
		slotMedia: { A: null, B: null } as { A: PlaybackSnapshot | null; B: PlaybackSnapshot | null },
		// A song queued twice snapshots to byte-identical media, so only the ENTRY id tells the second turn from the
		// first, and the player re-arms its transport on it.
		slotEntryId: { A: null, B: null } as { A: string | null; B: string | null },
		/** A FLASH, not a state: the takeover clears itself, so nothing has to remember to retract it. */
		skipNotice: '',
		/** Who REPLACES the skipped song, captured with the text: the advance lands mid-notice and moves `upNext` on. */
		skipNext: null as QueueEntry | null,
		/**
		 * Captured at each entry into the interstitial rather than derived from `upNext`: `nowplaying:changed` can
		 * land mid-intro and advance both, so deriving it names the song AFTER next.
		 */
		introEntry: null as QueueEntry | null,
		/** The session has shown at least one song, so the next intro is a transition rather than an opener. */
		openedOnce: false,
		/** The intro card is fading out ahead of its hold's end; see `holdSongIntro`. */
		cardLeaving: false,
		/** ...and that fade has finished, so the reel may come up for the hold's last moment (it does not advance yet). */
		cardGone: false
	});

	let interstitialTimer: ReturnType<typeof setTimeout> | undefined;
	let skipNoticeTimer: ReturnType<typeof setTimeout> | undefined;
	/** When the notice clears, so the next singer's intro card can follow it rather than run out unseen beneath it. */
	let skipNoticeUntil = 0;
	let resumeAfterNotice = false;
	/** The spent entry whose `failed` this connection has already re-sent (see applyNowPlaying). Plain bookkeeping. */
	let spentResent: string | null = null;
	let exitLeadTimer: ReturnType<typeof setTimeout> | undefined;
	/** When the current hold's exit lead is due (`Date.now()` ms); null with none. */
	let exitLeadAt: number | null = null;

	function syncSlots() {
		const { visible: visibleSlot, visibleEntryId } = ctl.assignment();
		stage.visible = visibleSlot;
		stage.tvState = ctl.state;
		stage.stageEntryId = visibleEntryId;
		// The controller's view, not the raw pair: right after a natural end `current` is still the song that just ended.
		const { visible: onScreen, hidden: warming } = ctl.slotEntries(stage.current, stage.upNext);
		// SNAPSHOT HERE, and only here: `syncSlots` runs on explicit lifecycle transitions alone.
		stage.slotMedia = bySlot(visibleSlot, snapshot(mediaOf(onScreen)), snapshot(mediaOf(warming)));
		// The entry id travels with its snapshot into the SAME slot, so the per-entry transport re-arm sees a distinct id.
		stage.slotEntryId = bySlot(visibleSlot, onScreen?.id ?? null, warming?.id ?? null);
	}

	function applyNowPlaying(cur: QueueEntry | null, next: QueueEntry | null) {
		// A pair naming the entry the TV already ended predates the server's processing of that `ended` (#1001):
		// applying it reloads the finished song over the next. The end is re-sent so one lost on a closed socket still
		// advances the room; the server drops the duplicate by its entry stamp. Re-sent AS SENT: a lost `failed` re-sent
		// as `ended` would mark the dead turn sung and skip the hold.
		if (cur && ctl.isBehind(cur.id)) {
			sendTelemetry(ctl.endedStatus, cur.id);
			return;
		}
		// The same for a song the TV already failed as dead (#1277): no slot will load it again, so if its `failed` was
		// lost (the socket was down) only this re-send moves the room on. Once per song per connection, so a stream of
		// frames naming it cannot loop; the server drops it as stale once it has moved past.
		if (cur && ctl.isSpent(cur.id) && spentResent !== cur.id) {
			spentResent = cur.id;
			sendTelemetry('failed', cur.id);
		}
		// Compared BEFORE `current` is overwritten, and on the ENTRY id: a song queued twice is two entries over one media.
		const entryChanged = cur?.id !== stage.current?.id;
		stage.current = cur;
		stage.upNext = next;
		// Re-anchor on the ENTRY CHANGE ONLY: the server calls `emitNowPlaying` at the tail of EVERY player
		// command, so without the guard the guide slider's ~8 commands/second re-pin the reel to the opening
		// line for the whole drag. Until the new element's first `timeupdate` the reel extrapolates from the
		// previous song's anchor.
		if (entryChanged) {
			stage.positionSec = 0;
			stage.durationSec = 0;
		}
		// Defensive (the server skips these via nextPlayable): a current with no instrumental shows WAITING, not black.
		const m = mediaOf(cur);
		if (cur && m && !isPlayable(m)) {
			ctl.enterWaiting();
			stage.tvState = ctl.state;
			return;
		}
		ctl.onNowPlaying(cur, next);
		// The hidden slot already found this file dead: say so now, with no card and no refetch (#1258). Not over another
		// song's notice, which the server holds this one behind: that would cut it short, so it fails after, as before.
		if (entryChanged && cur && ctl.currentIsDead && !stage.skipNotice) {
			onVisibleFailed(cur.id);
			return;
		}
		// ONE HANDOFF, however the last song ended. A natural end already raised the card in `onVisibleEnded`; a skip
		// or a removal arrives only here, and used to drop the next singer straight into their song with no card (UI-02).
		// It names `cur`, the entry ACTUALLY starting, never `upNext`. Not before the evening's first song, which
		// `onFirstSongReady` opens once it can play.
		// ONE HANDOFF, ONE CARD: after a natural end the card already went up for this entry, and is still up as the hold
		// or, once the hold is over on a missed preload, as the loading card. A slow round trip lands the confirm in the
		// second, and re-entering there showed a second card with a second hold after a gap of lyrics.
		const alreadyIntroduced =
			(stage.tvState === 'interstitial' || stage.tvState === 'loading') && stage.introEntry?.id === cur?.id;
		// Never for a song the TV has already failed as dead: the server's frame naming it is only catching up (#1277).
		if (entryChanged && cur && stage.openedOnce && d.songIntroMs() > 0 && !alreadyIntroduced && !ctl.isSpent(cur.id)) {
			stage.introEntry = cur;
			ctl.enterInterstitial();
			holdSongIntro();
		}
		syncSlots();
	}

	/**
	 * DROPPED SILENTLY when the socket is not open (`quiet`) — right for a ~4Hz stream whose next frame is 250ms
	 * away. What is NOT acceptable is THROWING out of `ontimeupdate`, which left the server never learning the
	 * playhead. Every frame carries the entry stamp the server's stale-frame guard needs.
	 * The stamp is the entry the reporting SLOT holds, not `current`: after a natural end the TV plays `upNext` one
	 * server frame early, so `current` still names the song that ended and the server would drop song 2's frames as
	 * stale — a song 2 that will not play then never advances the room.
	 */
	function sendTelemetry(status: string, entryId: string | null, positionSec = 0) {
		if (room.seatMine !== true) return;
		d.send(telemetryFrame(status, entryId ? { id: entryId } : null, positionSec), { quiet: true });
	}

	function flashSkipNotice(message: string, skippedId: string | null = stage.current?.id ?? null) {
		const { current, upNext } = stage;
		stage.skipNotice = message;
		// Never the skipped song itself: in the missed preload window that is `upNext`, and its replacement isn't known
		// yet.
		stage.skipNext = upNext && upNext.id !== current?.id && upNext.id !== skippedId ? upNext : null;
		skipNoticeUntil = Date.now() + SKIP_NOTICE_MS;
		// ONE handle, cleared on every flash: the dwell belongs to the TEXT, not to the first notice. Otherwise a
		// second skip inherits the first's deadline — with the 2500ms intro hold between two dead files the second
		// notice got the ~1500ms left of SKIP_NOTICE_MS (and near-zero when a worker fails a batch, where the
		// terminal statuses land together), blanking mid-read and taking the whole takeover with it.
		clearTimeout(skipNoticeTimer);
		skipNoticeTimer = setTimeout(() => {
			stage.skipNotice = '';
			// The song a failure held starts NOW, with its card: the server paused it so every screen waits together.
			if (resumeAfterNotice) {
				resumeAfterNotice = false;
				// Stamped with the held song, the one the visible slot now carries; the server drops any other stamp.
				sendTelemetry('resume', ctl.currentId);
			}
		}, SKIP_NOTICE_MS);
	}

	/** The song won't play (TvPlayer's one `onfailed`). The room moves on like an end, and the room is told WHOSE song
	 *  it was — never the browser's reason, and never anyone's fault. `failedId` is the entry the failing SLOT holds:
	 *  in the missed preload window that is `upNext`, while `current` still names the song that ended before it. */
	function onVisibleFailed(failedId: string | null) {
		const failed = [stage.current, stage.upNext].find((e) => e && e.id === failedId) ?? null;
		flashSkipNotice(`${singerName(failed?.singerId)}'s song wouldn't play`, failedId);
		// The server holds the next song paused for the notice. Pause it here too, before the swap starts it: the
		// server's paused frame is a round trip away, and the next singer's song would play under the notice until then.
		// THE TV only: a copy's `failed` and `resume` are dropped, so a copy that paused here would stay paused.
		if (room.seatMine === true) room.isPlaying = false;
		// `failed`, not `ended`: the server keeps the turn queued in its spot instead of marking it sung. ONE frame —
		// a second would advance the server twice and eat a turn.
		onVisibleEnded(failedId, 'failed');
		resumeAfterNotice = true;
	}

	/** `endedId` is the entry the ending slot held; see `sendTelemetry`. */
	function onVisibleEnded(endedId: string | null = stage.current?.id ?? null, status: EndStatus = 'ended') {
		const { upNext } = stage;
		const next = ctl.onEnded(upNext, status);
		stage.tvState = next;
		sendTelemetry(status, endedId);
		// The song coming up is one the hidden slot already found dead: fail it now, with no card and no refetch, as a
		// skip onto it does (#1277). Not over a notice already up, which it would cut short.
		if (next === 'loading' && upNext && ctl.currentIsDead && !stage.skipNotice) {
			onVisibleFailed(upNext.id);
			return;
		}
		if (next === 'interstitial') {
			stage.introEntry = upNext;
			holdSongIntro();
		} else if (next === 'loading' && upNext && upNext.id !== endedId && stage.openedOnce && d.songIntroMs() > 0) {
			// Missed the preload window: the visible slot starts `upNext` now, so its card goes up with its audio rather
			// than a round trip later in `applyNowPlaying`. Not when `upNext` IS what ended: the server's frame is behind.
			stage.introEntry = upNext;
			ctl.enterInterstitial();
			holdSongIntro();
		}
		syncSlots();
	}

	/**
	 * The TV came up into a song the room is already partway through (a reload, a second TV): `hello` sends the
	 * server's playhead before `nowplaying:changed`, and the evening's first song starts at 0. The card is for a change
	 * of singer, and there is none here.
	 */
	const resuming = $derived(!stage.openedOnce && room.seekSec > 0);

	/** The opening song gets an intro too: `onEnded` reaches the interstitial only via a gapless swap. */
	function onFirstSongReady() {
		if (stage.openedOnce || !stage.current) return;
		// Read before `openedOnce` flips it. Set it on EVERY first ready, the intro off included: left false, `resuming`
		// read any mid-song command's playhead as a reload and held back the loading card all evening.
		const cameUpMidSong = resuming;
		stage.openedOnce = true;
		if (cameUpMidSong || d.songIntroMs() === 0) return;
		stage.introEntry = stage.current;
		ctl.enterInterstitial();
		stage.tvState = ctl.state;
		holdSongIntro();
	}

	/** Hold on the intro card, then let the song start. 0 = the intro is switched off; hard-cut. */
	function holdSongIntro() {
		const songIntroMs = d.songIntroMs();
		clearTimeout(interstitialTimer);
		clearTimeout(exitLeadTimer);
		stage.cardLeaving = false;
		stage.cardGone = false;
		exitLeadAt = null;
		if (songIntroMs === 0) {
			ctl.onInterstitialDone(); // pure gapless hard-cut
			stage.tvState = ctl.state;
			return;
		}
		// A skip notice outranks the card, so the hold starts when the notice clears: the card follows it, seen. The lead
		// below is measured from that start too.
		const noticeLeft = stage.skipNotice ? Math.max(0, skipNoticeUntil - Date.now()) : 0;
		// The card's exit fade STARTS ahead of the hold's end, by its own `--motion-base` plus the reel's `--motion-fast`
		// arrival: the card has gone, and the reel is up, by the time the song starts, so the first line is readable
		// when it was when the card cut and nobody loses it. The extra `--motion-fast` is slack too: a lead timer or a
		// `transitionend` a frame late on a busy TV still lands before the song. Only when the hold's end starts the song
		// (over a slot still loading the card stays up), and not under reduced motion, where there is no fade and the
		// card cuts at the hold's end as before.
		// A SHORT hold gets no lead: the card must first finish its `--motion-slow` fade-in and then stay fully readable
		// for READABLE_BEAT_MS, or a 500 ms intro never shows at all. It exits at the hold's end instead, as the cut did.
		const leadMs = d.reducedMotion() ? 0 : cssTimeMs('--motion-base') + cssTimeMs('--motion-fast');
		const roomToLead = songIntroMs - leadMs >= cssTimeMs('--motion-slow') + READABLE_BEAT_MS;
		exitLeadAt = leadMs > 0 && roomToLead ? Date.now() + noticeLeft + songIntroMs - leadMs : null;
		if (exitLeadAt !== null) exitLeadTimer = setTimeout(leadExitIfDue, noticeLeft + songIntroMs - leadMs);
		interstitialTimer = setTimeout(() => {
			exitLeadAt = null;
			ctl.onInterstitialDone();
			stage.tvState = ctl.state;
		}, noticeLeft + songIntroMs);
	}

	/** Start the led exit once it is due AND the hold's end would start the song. Run by the lead timer, and again when
	 *  the visible slot becomes ready: a skip's card goes up over a slot still loading, which is often ready only
	 *  after the lead was due. A fade that starts late just finishes a moment into the song; nothing cuts it.
	 *  Reduced motion is guarded by `layerShown`, which keeps the card up even when it switches on after the lead. */
	function leadExitIfDue() {
		if (exitLeadAt !== null && ctl.introEndsInSong && Date.now() >= exitLeadAt) stage.cardLeaving = true;
	}

	return {
		stage,
		resuming: () => resuming,
		applyNowPlaying,
		sendTelemetry,
		flashSkipNotice,
		onVisibleFailed,
		onVisibleEnded,
		onFirstSongReady,
		leadExitIfDue,
		/** A new connection may re-send a spent song's `failed` once more: the last one may have died with the old. */
		reconnected: () => void (spentResent = null)
	};
}
