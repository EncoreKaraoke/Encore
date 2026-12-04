<script lang="ts">
	import { onMount } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { invalidateAll } from '$app/navigation';
	import type { ServerEvent, QueueEntry, Media } from '$lib/contract';
	import { chosenCandidate, isPlayable, effectiveSongIntroMs, songDisplay } from '$lib/contract';
	import { GaplessController, type Slot } from '$lib/tv/gapless';
	import { nudgedLeadSec } from '$lib/tv/lyrics';
	import TvPlayer from '$lib/tv/TvPlayer.svelte';
	import LyricsOverlay from '$lib/tv/LyricsOverlay.svelte';
	import Reactions from '$lib/tv/Reactions.svelte';
	import TvAttract from '$lib/tv/TvAttract.svelte';
	import TvNowBar, { observeBlockSize } from '$lib/tv/TvNowBar.svelte';
	import TvTakeover, { type TakeoverKind } from '$lib/tv/TvTakeover.svelte';
	import TvAudioNotice from '$lib/tv/TvAudioNotice.svelte';
	import { effectiveGuideLevel, hueOfColor, resolveLyricsPresentation, loudnessNormalizationGain } from '$lib/contract';
	import { stageBackgroundCss } from '$lib/tv/background';
	import { legacyBackdrop } from '$lib/ws/legacy-tv';
	import VisualizerStage from '$lib/tv/VisualizerStage.svelte';
	import TvLobby from '$lib/tv/TvLobby.svelte';
	import type TvTonightComponent from '$lib/tv/TvTonight.svelte';
	import tvTonightUrl from 'virtual:tv-tonight-url';
	import type { Tonight } from '$lib/contract';
	import JoinBadge from '$lib/tv/JoinBadge.svelte';
	import TvCopyChip, { copyLine } from '$lib/tv/TvCopyChip.svelte';
	import type TvBoardComponent from '$lib/tv/TvBoard.svelte';
	import { tvScreen, lobbyRoster, lobbyOverdue, statusOverdue, lyricsAdvancing } from '$lib/tv/screen';
	import { joinAddressLabel } from '$lib/tv/join-address';
	import { toggleFullscreen, useChipWake, useCornerControls, useScreenAwake } from '$lib/tv/tv-chrome.svelte';
	import { tvRoom } from '$lib/tv/tv-room.svelte';
	import { tvScreenId } from '$lib/tv/screen-id';
	import { cssTimeMs, tvHandoff } from '$lib/tv/tv-handoff.svelte';
	import { stuckTurnsLines } from '$lib/phrasing/process-phrasing';
	import { NOW_SINGING, UP_NEXT } from '$lib/phrasing/turn-phrasing';
	import { queueCardKind, waitingTurns } from '$lib/readiness';
	import { processIsTerminal, type PlaybackSnapshot } from '$lib/tv/catalog';
	import { makePhraseBag, reducedMotionPhrase, seedFromString, ATTRACT_PHRASES } from '$lib/tv/phrases';

	let { data } = $props();

	const ctl = new GaplessController();
	// The socket and everything the room says over it: queue, songs, who is here, the seat, playback commands.
	const { room, send, socket, open, apply, reportDrift } = tvRoom(ctl);
	const isCopy = $derived(room.seatMine === false);
	const follow = $derived(
		isCopy && room.tvClock && room.offsetMs !== null ? { clock: room.tvClock, offsetMs: room.offsetMs } : null
	);
	// The page's ONE live region for the seat, mounted empty with the page, so only its text changes and it is heard.
	let seatAnnounce = $state('');
	const SEAT_ANNOUNCE_MS = 4000;
	let seatAnnounceTimer: ReturnType<typeof setTimeout> | undefined;
	/* ONE object, so a new setting needs no local, no effect line and no handler assignment. A WRITABLE `$derived`,
	   which is what the `$state` + `untrack` + re-adopting `$effect` this replaces was emulating: the socket still
	   assigns it below (`settings = e.settings`) and a load re-run still re-adopts `data`. Two things the effect form
	   got wrong — it landed one microtask LATE, so the stage rendered a frame against the previous settings, and
	   `$state` deep-proxied the whole settings object where `$derived` returns it as-is. */
	let settings = $derived(data.settings);
	const songIntroMs = $derived(effectiveSongIntroMs(settings.room));

	function mediaOf(entry: QueueEntry | null): Media | null {
		return entry ? (room.mediaCatalog.get(entry.mediaId) ?? null) : null;
	}
	function singerName(id: string | undefined): string {
		return id ? (room.singers.get(id)?.displayName ?? 'Someone') : 'Someone';
	}
	// The two player slots and the handoff between songs: the intro card's hold and the "wouldn't play" notice.
	const {
		stage,
		resuming,
		applyNowPlaying,
		sendTelemetry,
		flashSkipNotice,
		onVisibleFailed,
		onVisibleEnded,
		onFirstSongReady,
		leadExitIfDue,
		reconnected
	} = tvHandoff(ctl, {
		room,
		send,
		mediaOf,
		singerName,
		songIntroMs: () => songIntroMs,
		reducedMotion: () => prefersReducedMotion
	});
	const current = $derived(stage.current);
	const upNext = $derived(stage.upNext);
	// Autoplay was REFUSED and the room is silent until a gesture a TV wall never produces. Active+visible only.
	let autoplayBlocked = $state(false);
	// A transpose is waiting for one tap. Distinct from `autoplayBlocked`: here the music plays perfectly and
	// only the key is stuck, and it is the only way anyone learns of it — the graph degrades silently.
	let pitchBlocked = $state(false);
	// The honest counterpart to `isPlaying`, which is the ROOM'S INTENT from the server: the room can intend
	// to play while the element does not, and the reel must freeze in exactly those cases.
	let masterAdvancing = $state(false);
	const tvProgressStyle = $derived(settings.room.tvProgressStyle);
	const backdrop = $derived(legacyBackdrop(settings.room.tvBehind)); // shim: legacy-adapter
	const tvBackgroundStyle = $derived(backdrop.style);
	const tvBackgroundColor = $derived(backdrop.color);
	// The room's 0..1 stage dimmer — a LIGHTNESS control on the resolved colour, not a layer over video.
	const tvBackgroundDim = $derived(backdrop.dim);
	// The visualizers build their palette by hue ARITHMETIC, so they need an ANGLE while the stored value is a
	// hex. `hueOfColor` is scale-free, so a dark stage colour keeps its hue instead of snapping to a wheel stop.
	const tvBackgroundHue = $derived(hueOfColor(tvBackgroundColor));
	const tvVisualizer = $derived(backdrop.visualizer);
	const guideLevel = $derived(effectiveGuideLevel({ guideLevel: room.guideOverride }, settings.room.guideLevelDefault));
	// ATTENUATE-ONLY: never above 1, so the feature off / below the floor / unmeasured all resolve to unity.
	function resolveMasterLevel(m: PlaybackSnapshot | null): number {
		return loudnessNormalizationGain({
			songLufs: m?.songProfile?.loudnessLufs ?? null,
			libraryLevels: room.libraryLoudnessLevels,
			enabled: settings.room.loudnessNormalization
		}).gain;
	}
	// Parallel to slotMedia — the two can differ, since the hidden slot pre-warms `upNext`.
	const masterLevel = $derived({
		A: resolveMasterLevel(stage.slotMedia.A),
		B: resolveMasterLevel(stage.slotMedia.B)
	});
	const SLOTS: Slot[] = ['A', 'B'];

	// Mounted only on the stage branch, so between songs this is undefined and a late reaction is simply dropped.
	let reactions = $state<Reactions | undefined>();
	/** The host's "Show the night", while it plays. Only between songs: a song starting ends it. */
	let tonight = $state<Tonight | null>(null);
	// A lazy chunk, like the board: it shows only after the host's tap, so /tv's first load ships none of it (CLAIM 13).
	// If it cannot load (bad wifi, an update renamed the chunk), the screen stays as it was, and the host's next tap tries
	// again under a new URL: a browser keeps a failed import() failed for the page's life, as with the toaster.
	let TvTonight = $state<typeof TvTonightComponent>();
	let tonightTries = 0;
	function showTonight(next: Tonight) {
		if (TvTonight) return void (tonight = next);
		const url = tonightTries++ ? `${tvTonightUrl}?retry=${tonightTries}` : tvTonightUrl;
		import(/* @vite-ignore */ url).then(
			(m: { default: typeof TvTonightComponent }) => {
				TvTonight = m.default;
				tonight = next;
			},
			() => {}
		);
	}

	function handleEvent(e: ServerEvent) {
		if (e.type === 'tv:seat') {
			// Every CHANGE of answer is said, in the page's one live region: "now the TV" when the seat moves here, and
			// the copy's line when this screen becomes a copy (on load too, since the region was mounted empty) or when the
			// TV drops or comes back. Cleared once read, so the next change is announced again, however soon it comes.
			// Before `apply`, which adopts the new answer.
			const { seatMine, tvOnline, seatNext } = room;
			if (e.mine ? seatMine === false : seatMine !== false || e.tvOnline !== tvOnline || e.next !== seatNext) {
				seatAnnounce = e.mine ? 'This screen is now the TV' : copyLine(e.tvOnline, e.next);
				clearTimeout(seatAnnounceTimer);
				seatAnnounceTimer = setTimeout(() => (seatAnnounce = ''), SEAT_ANNOUNCE_MS);
			}
		}
		apply(e);
		if (e.type === 'room:reacted') reactions?.add(e);
		if (e.type === 'tv:tonight') showTonight(e.tonight);
		// Ready for tonight's test sound, loaded only when asked ($lib/tv/chime.ts).
		if (e.type === 'tv:chime') void import('$lib/tv/chime').then((m) => m.chime(socket()));
		// A claim at a song boundary: this screen's song ended while it was a copy (so it sent nothing), and the old TV
		// heard `mine:false` before its own `ended`. Nobody has told the server, which would sit on the finished song.
		// Say it now; if the old TV's `ended` got there first, the server drops this one by its entry stamp.
		if (e.type === 'tv:seat' && e.mine && current && ctl.isBehind(current.id)) sendTelemetry('ended', current.id);
		if (e.type === 'settings:changed') {
			settings = e.settings;
			// The join address is the ONE setting the TV cannot apply in place, because the QR is a server-rendered
			// image. An empty setting means "fall back", so compare RESOLVED to RESOLVED and re-run the load only
			// when the address actually moved.
			const nextOrigin = e.settings.global.joinOrigin || data.joinFallbackOrigin;
			if (nextOrigin !== data.joinOrigin) invalidateAll();
		}
		// shim: legacy-adapter. A rotated join code (D-19): reload the server-rendered QR and code.
		if (e.type === 'room:code') invalidateAll();
		if (e.type === 'nowplaying:changed') applyNowPlaying(e.current, e.upNext);
		// A terminal process never becomes playable and `enterWaiting()` sets no timer, so the party would stare at
		// "Making the karaoke" forever.
		if (e.type === 'media:status') {
			const stuck = processIsTerminal(e);
			if (stuck && stage.tvState === 'waiting' && current && current.mediaId === e.mediaId) {
				const who = singerName(current.singerId);
				flashSkipNotice(`Couldn't make the karaoke for ${who}'s song - skipping`);
				onVisibleEnded();
			}
		}
		if (e.type === 'media:status') noteOverdue(e.mediaId, statusOverdue(e));
	}

	onMount(() =>
		open(data.roomCode, handleEvent, {
			onShutOut: () => {
				// Said in the page's one live region, and kept: a seat line's pending clear would blank it for good (#1378).
				clearTimeout(seatAnnounceTimer);
				seatAnnounce = shutOutLine;
			},
			onReconnect: reconnected
		})
	);

	const shutOutLine = $derived(
		room.shutOut === 'removed' ? 'This screen was removed' : 'This room has all the screens it can show'
	);

	// The lower third's and "Up next"'s rendered heights, MEASURED by TvNowBar and handed back here.
	let measuredCardPx = $state<number | null>(null);
	let measuredUpnextPx = $state<number | null>(null);
	// Null before the first measure -> undefined style -> app.css's static fallback stands.
	const chromeBandStyle = $derived(
		measuredCardPx === null ? undefined : `--tv-chrome-h: calc(var(--tv-safe-y) + ${Math.ceil(measuredCardPx)}px)`
	);
	let copySlotEl = $state<HTMLElement | undefined>();
	let measuredChipPx = $state<number | null>(null);
	$effect(() => observeBlockSize(copySlotEl, (px) => (measuredChipPx = px)));
	const upnextPx = $derived(
		isCopy && measuredChipPx !== null ? Math.max(measuredUpnextPx ?? 0, measuredChipPx) : measuredUpnextPx
	);

	// A copy's chip sleeps on the stage (tenet 6); the lobby and attract keep it, and so does a copy whose TV has gone.
	const chip = useChipWake(
		() => isCopy,
		() => chipAsleep
	);
	// The press that woke a sleeping chip does not also claim the seat.
	function claimUnlessJustWoken(e: MouseEvent) {
		if (!chip.justWoke(e)) send({ type: 'tv:claim' });
	}
	const screen = $derived(
		tvScreen({
			playerState: stage.tvState,
			current,
			entries: room.entries,
			inRoomCount: room.online.length + room.away.length
		})
	);
	// A song starting ends "Tonight" for good, so it never comes back after that song.
	$effect(() => {
		if (screen !== 'attract' && screen !== 'lobby') tonight = null;
	});
	const chipAsleep = $derived(
		isCopy && !chip.awake && room.tvOnline && !room.seatNext && screen !== 'lobby' && screen !== 'attract'
	);
	// A singer's monitor: on a copy, mid-song, the words alone, bigger, and who is next. The seat always shows the whole
	// stage, and so do the lobby and attract, where the room needs the QR. Its code is a lazy chunk, loaded only by a
	// screen set to Words only, so the room's TV ships none of it; until it has loaded, and if it cannot, the screen
	// shows the whole stage.
	let wordsChunk = $state<typeof import('$lib/tv/TvWordsOnly.svelte') | null>(null);
	let wordsLoad: Promise<void> | null = null;
	$effect(() => {
		if (room.show !== 'words' || wordsLoad) return;
		wordsLoad = import('$lib/tv/TvWordsOnly.svelte').then(
			(m) => void (wordsChunk = m),
			() => void (wordsLoad = null)
		);
	});
	const wordsOnly = $derived(
		room.show === 'words' && isCopy && screen !== 'lobby' && screen !== 'attract' && wordsChunk !== null
	);
	// The Up next board, the same way: who is singing, the next turns and the QR, never the words. Loaded on demand, so
	// a screen that never shows it never ships its CSS (CLAIM 13's /tv budget); until it is in, and if it cannot load
	// (bad wifi, an update renamed the chunk), the screen shows the whole stage rather than a blank one.
	let TvBoard = $state<typeof TvBoardComponent | null>(null);
	let boardLoad: Promise<void> | null = null;
	$effect(() => {
		if (room.show !== 'board' || boardLoad) return;
		boardLoad = import('$lib/tv/TvBoard.svelte').then(
			(m) => void (TvBoard = m.default),
			() => void (boardLoad = null)
		);
	});
	const board = $derived(
		room.show === 'board' && isCopy && screen !== 'lobby' && screen !== 'attract' && TvBoard !== null
	);
	/** How many turns after this one the board lists, as the mock does. */
	const BOARD_TURNS = 3;
	const boardTurn = (e: QueueEntry) => ({
		id: e.id,
		name: e.forRoom ? 'Everyone' : singerName(e.singerId),
		color: room.singers.get(e.singerId)?.color,
		title: songDisplay(mediaOf(e)).title,
		// The phone's own card kind, so the board says "making" exactly when the singer's phone does.
		making: queueCardKind(mediaOf(e) ?? undefined, room.liveStatus.get(e.mediaId), room.canMake) === 'processing'
	});
	// The stored order is the rotation; a turn whose song would not play holds its slot but is skipped, so it is too.
	const boardNext = $derived(
		board
			? room.entries
					.filter((e) => e.status === 'queued' && e.id !== current?.id && !e.playFailed)
					.slice(0, BOARD_TURNS)
					.map(boardTurn)
			: []
	);
	/** How much bigger the words are on Words only than the room's lyric size (proposal 34), at most: the line being
	 *  sung and the next one, two rows each, must fit the screen, so the overlay's fit cap wins past that. */
	const WORDS_ONLY_SCALE = 1.7;
	const tvStyle = $derived(
		[
			// Words only has no lower-third or join corner, so the words take the whole height down to the safe area.
			wordsOnly ? '--tv-chrome-h: var(--tv-safe-y)' : chromeBandStyle,
			// The full-screen button clears whichever is taller of "Up next" and the copy chip standing in its place.
			upnextPx === null ? undefined : `--tv-upnext-h: ${Math.ceil(upnextPx)}px`,
			isCopy && measuredChipPx !== null ? `--tv-copy-chip-h: ${Math.ceil(measuredChipPx)}px` : undefined
		]
			.filter(Boolean)
			.join('; ') || undefined
	);
	// "Up next" comes back once the chip's fade is over, so the two never draw text on text.
	let chipFadedOut = $state(false);
	$effect(() => {
		if (!chipAsleep) {
			chipFadedOut = false;
			return;
		}
		const t = setTimeout(() => (chipFadedOut = true), prefersReducedMotion ? 0 : cssTimeMs('--motion-base'));
		return () => clearTimeout(t);
	});

	// `isPlayable`, not `readyToSing`: the same question the PLAYER asks, so the lobby cannot call something processing
	// that the player would happily start.
	const pending = $derived(
		room.entries.filter((e) => {
			const m = mediaOf(e);
			return !m || !isPlayable(m);
		})
	);
	// Songs still being made and past their estimate (`statusOverdue`), so the lobby says what the singer's phone
	// says rather than "this takes a minute". Only `pending` songs count: a ready one is overdue no longer. A
	// `SvelteSet`: one id flips at a time, in place.
	const overdueMedia = new SvelteSet<string>();
	const overdue = $derived(lobbyOverdue(pending, overdueMedia));
	function noteOverdue(mediaId: string, isOverdue: boolean): void {
		if (isOverdue) overdueMedia.add(mediaId);
		else overdueMedia.delete(mediaId);
	}
	// THE PHONE'S OWN CARD KINDS, folded: counting every unplayable turn as "processing" kept the lobby on "Making
	// karaoke… this takes a minute" under turns the server had already failed or found no maker for.
	const waiting = $derived(
		waitingTurns(
			room.entries.filter((e) => e.status === 'queued'),
			(id) => room.mediaCatalog.get(id),
			(id) => room.liveStatus.get(id),
			room.canMake
		)
	);
	const stuck = $derived(stuckTurnsLines(waiting, singerName));
	// The soonest unplayable turn, in rotation (the stored order): the lobby names its singer and the wait core sent
	// for it, which only a song still being made carries, so a stuck turn first keeps the plain line.
	const makingNext = $derived(pending[0]);
	const isAttract = $derived(screen === 'attract' || screen === 'lobby');
	// The WHOLE roster, no "+N more": Infinity caps nothing, and TvLobby steps the chip size down instead.
	const roster = $derived(lobbyRoster(room.online, room.away, room.singers, Infinity));

	// The lock is released and re-taken as the room enters and leaves the stage.
	useScreenAwake(() => !isAttract);
	const controls = useCornerControls();

	const currentSingerColor = $derived(current ? (room.singers.get(current.singerId)?.color ?? null) : null);
	// The override wins when set; `null` defers to the room.
	const resolvedBackground = $derived(room.backgroundOverride ?? tvBackgroundStyle);
	const stageBg = $derived(
		stageBackgroundCss(resolvedBackground, tvBackgroundColor, currentSingerColor, tvBackgroundDim)
	);
	// Song colours, and video and pictures, which draw it until they are built. A moving stage drops the lyric mask.
	const moving = $derived(['song', 'video', 'pictures'].includes(resolvedBackground));
	// ADVANCE needs BOTH dimensions: the room INTENDS to play AND the master element is actually running.
	// `isPlaying` alone stays true through a phone pause and an autoplay refusal — the room silent while the reel
	// sweeps on wall-clock. VISIBILITY still rides `lyricsActive`.
	const lyricsPlaying = $derived(lyricsAdvancing(screen, stage.tvState, room.isPlaying, masterAdvancing));
	// Null for a pre-candidate artifact — unknown provenance, asserted as neither verified nor not.
	const lyricsProvenance = $derived.by(() => {
		const m = mediaOf(current);
		return m ? chosenCandidate(m) : null;
	});
	// Declared below `lyricsProvenance` because it DEPENDS on it: `settings` alone answers the granularity of ONE
	// song from a fleet-wide value, and `?.timing` IS the per-song granularity.
	const lyricsStyle = $derived(resolveLyricsPresentation(settings, lyricsProvenance?.timing));
	const lyricsLeadSec = $derived(nudgedLeadSec(lyricsStyle.leadSec, mediaOf(current)?.lyricsOffsetMs));
	// The components print `joinUrl` as text only; the QR image is `qrDataUrl`, which keeps the IP (#1781).
	const attractJoinUrl = $derived(joinAddressLabel(data.typedJoinUrl));

	// The entry the stage is loading, which the loading card names. After a natural end with a missed preload it is
	// `upNext`, while `current` is still the singer who just finished until the server confirms (IN-03).
	const stageEntry = $derived([current, upNext].find((e) => !!e && e.id === stage.stageEntryId) ?? null);
	// ONE derived value, because as independent `{#if}` blocks at one z-index with `inset: 0` and non-exclusive
	// conditions two full-screen panels paint over each other. `loading` is the FALLBACK for a missed preload,
	// where `screen` derives `playing` over a not-yet-loaded element.
	const transient = $derived.by((): TakeoverKind | null => {
		if (stage.skipNotice) return 'error';
		if (stage.tvState === 'waiting') return 'waiting';
		if (stage.tvState === 'interstitial' && stage.introEntry) return 'next';
		if (stage.tvState === 'loading' && stageEntry && !resuming()) return 'loading';
		return null;
	});
	// The card the takeover layer holds. It OUTLIVES `transient` by the exit fade, so the room watches the words it was
	// reading fade into the song rather than an empty scrim, and is dropped once that fade ends (`ontransitionend`), so
	// the next takeover mounts fresh and an alert announces again. With no fade running on the layer (reduced motion, or a
	// takeover gone before it ever painted) there is nothing to wait for, and no `transitionend` would come.
	// `skipNotice` clears with its takeover, so the notice's words are held the same way.
	// SSR-safe: matchMedia does not exist during load. Defaults to full motion; corrected on mount. Declared here, above
	// the takeover layer's derived state that reads it.
	let prefersReducedMotion = $state(false);
	let heldKind = $state<typeof transient>(null);
	let heldNotice = $state('');
	let takeoverLayer = $state<HTMLDivElement>();
	// The "no fade running" read waits a microtask: `transient` can clear from inside a child's effect (TvPlayer's
	// `onready` ends a missed-preload card), and in that flush this effect runs BEFORE the layer's class drops `shown`,
	// so the exit transition does not exist yet and the card would unmount on its fade's first frame.
	const dropHeldUnlessFading = () => {
		if (!transient && takeoverLayer?.getAnimations().length === 0) heldKind = null;
		if (heldKind === null) stage.cardLeaving = stage.cardGone = false;
	};
	$effect(() => {
		if (transient) heldKind = transient;
		else queueMicrotask(dropHeldUnlessFading);
		// The early exit belongs to the intro card's hold alone: a notice over it cancels it. Its END does not, until the
		// held card is dropped: `cardGone` keeps the reel up across the hold's end, or it would unmount for one flush
		// and replay its arrival.
		if (transient && transient !== 'next') stage.cardLeaving = stage.cardGone = false;
	});
	$effect(() => {
		if (stage.skipNotice) heldNotice = stage.skipNotice;
	});
	// The overlay is live only while a song is actually on screen, and not while a card is still fading out over it:
	// a real lyric line is as wide as the card's, so the two would draw text on text for the whole exit. The reel
	// comes in once the card has gone (LyricsOverlay fades it in): for an intro card whose exit was led ahead of its
	// hold (`cardGone`) that is the hold's last `--motion-fast`, so the line is up when the song starts (the reel does
	// not advance until it plays); otherwise just after the card's fade. Not under the missed-preload card either
	// (#999's rule): `screen` says `playing` there.
	const lyricsActive = $derived(
		screen === 'playing' &&
			(stage.tvState !== 'interstitial' || (stage.cardGone && !prefersReducedMotion)) &&
			transient !== 'loading' &&
			!(heldKind !== null && !transient && !stage.cardGone)
	);
	const cardKind = $derived(transient ?? heldKind);
	// Up, unless the intro card is already fading out ahead of its hold's end (`cardLeaving`).
	// Reduced motion switched on mid-lead puts the card back until the hold's end, where it cuts out as on main.
	const layerShown = $derived(!!transient && !(stage.cardLeaving && !prefersReducedMotion && transient === 'next'));
	// The card's words are painted at all: up, or still fading out (a led exit until `cardGone`, any other until the
	// held card drops). The lower third waits for this, so the room never reads one name twice.
	const cardPainted = $derived(transient ? layerShown || !stage.cardGone : heldKind !== null);
	// "Now singing" and the missed-preload card are ONE card: the same words for the same entry, so `next` -> `loading`
	// changes nothing on screen. `loading` is the MISSED-PRELOAD path, held until the visible player reports ready (a
	// song IS coming), and names `stageEntry`, the entry the visible player is loading toward. Either way "Up next" only
	// in the beat before the server confirms the swap; the entry that IS current is "Now singing".
	const handoff = $derived.by(() => {
		const entry = cardKind === 'next' ? stage.introEntry : cardKind === 'loading' ? stageEntry : null;
		return entry ? { entry, label: entry.id !== current?.id ? UP_NEXT : NOW_SINGING } : null;
	});
	// What the card SAYS. A change of words while the layer is up re-mounts the lines, so only they rise in again and
	// the scrim stays; the same words in another state are the same key, so nothing moves.
	const cardWords = $derived(
		handoff
			? `${handoff.label}|${handoff.entry.id}`
			: cardKind === 'error'
				? `error|${stage.skipNotice || heldNotice}`
				: cardKind
	);
	// Seeded from the room code, so a room's phrase rotation is deterministic.
	// See docs/FRONTEND.md#the-attract-and-lobby-idles.
	const phraseSeed = $derived(seedFromString(data.roomCode || 'encore-attract'));
	let attractPhrase = $state<string>(ATTRACT_PHRASES[0]);

	// shim: legacy-adapter (D-41). Open again: a new screen, never the removed one back.
	function openAsNewScreen() {
		tvScreenId(undefined, true);
		const next = new URL(location.href);
		next.searchParams.set('fresh', '1');
		location.replace(next);
	}

	onMount(() => {
		// The fresh cookie is minted once: later reloads keep it.
		if (new URL(location.href).searchParams.has('fresh')) {
			const clean = new URL(location.href);
			clean.searchParams.delete('fresh');
			history.replaceState(history.state, '', clean);
		}
		const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
		prefersReducedMotion = mq?.matches ?? false;

		let timer: ReturnType<typeof setInterval> | undefined;

		// Re-applied on every OS preference change, so a mid-session toggle needs no reload.
		const apply = () => {
			clearInterval(timer);
			timer = undefined;
			if (prefersReducedMotion) {
				// Hold ONE phrase for the session: no clock, no crossfade.
				attractPhrase = reducedMotionPhrase(phraseSeed);
				return;
			}
			const bag = makePhraseBag(phraseSeed);
			attractPhrase = bag.next();
			timer = setInterval(() => {
				attractPhrase = bag.next();
			}, 8000);
		};

		const onChange = (e: MediaQueryListEvent) => {
			prefersReducedMotion = e.matches;
			apply();
		};
		mq?.addEventListener?.('change', onChange);
		apply();

		return () => {
			clearInterval(timer);
			mq?.removeEventListener?.('change', onChange);
		};
	});
</script>

<div class={['tv', { 'copy-stage': isCopy && screen !== 'lobby' && screen !== 'attract' }]} style={tvStyle}>
	<!-- The stage background, beneath both player slots. First child so document order matches paint order. -->
	<div class={['stage-bg', { shown: !isAttract && !wordsOnly && !board }]} style="background: {stageBg}">
		<!--
			INSIDE the stage layer, not a sibling, so the visualizer inherits the ONE visibility gate and the one
			crossfade already proven for backgrounds. `stageBg` is its black floor, so an unpainted first frame is
			black rather than transparent.
		-->
		{#if moving}
			<VisualizerStage
				variant={tvVisualizer}
				hue={tvBackgroundHue}
				mediaId={current?.mediaId}
				positionSec={stage.positionSec}
				playing={lyricsPlaying && !isAttract}
				leadSec={lyricsLeadSec}
			/>
		{/if}
	</div>
	{#each SLOTS as slot (slot)}
		<TvPlayer
			media={stage.slotMedia[slot]}
			entryId={stage.slotEntryId[slot]}
			visible={stage.visible === slot && !isAttract}
			active={stage.visible === slot}
			playing={room.isPlaying}
			seekSec={room.seekSec}
			seekRev={room.seekRev}
			keyShift={room.keyShift}
			guideLevel={room.seatMine ? guideLevel : 0}
			masterLevel={room.seatMine ? masterLevel[slot] : 0}
			silent={!room.seatMine}
			follow={follow}
			ondrift={reportDrift}
			onready={() => {
				ctl.onVisibleReady();
				stage.tvState = ctl.state;
				onFirstSongReady();
				leadExitIfDue();
			}}
			onprewarmed={() => {
				// `slotEntryId`, NOT `slotMedia.id`. GaplessController compares this against `#warmingId`, which it
				// sets from `upNext.id` — an ENTRY id — and its own field comment says so. `snapshot(m)` returns
				// `{...m}`, so `slotMedia[slot].id` is the MEDIA id and never matched: `#readyId` stayed unset,
				// `isNextReady()` was permanently false, and every song change took the cold-load branch and threw
				// away the slot it had just pre-warmed. Measured cost: ~740ms of dead air at each boundary.
				ctl.onHiddenReady(stage.slotEntryId[slot] ?? '');
				stage.tvState = ctl.state;
			}}
			onprewarmfailed={() => ctl.onHiddenFailed(stage.slotEntryId[slot] ?? '')}
			onended={() => onVisibleEnded(stage.slotEntryId[slot])}
			onfailed={() => onVisibleFailed(stage.slotEntryId[slot])}
			onposition={(s, d) => {
				stage.positionSec = s;
				stage.durationSec = d;
				sendTelemetry('playing', stage.slotEntryId[slot], s);
			}}
			onstarted={() => sendTelemetry('started', stage.slotEntryId[slot])}
			onautoplayblocked={() => (autoplayBlocked = true)}
			onpitchblocked={() => (pitchBlocked = true)}
			onpitchrouted={() => (pitchBlocked = false)}
			onautoplayrecovered={() => (autoplayBlocked = false)}
			onplayingchange={(p) => (masterAdvancing = p)}
		/>
	{/each}

	<LyricsOverlay
		lyricsRef={mediaOf(current)?.lyricsRef}
		songKey={current?.id}
		provenance={lyricsProvenance}
		positionSec={stage.positionSec}
		playing={lyricsPlaying}
		visible={lyricsActive && !board}
		ball={lyricsStyle.ball}
		highlight={lyricsStyle.highlight}
		leadSec={lyricsLeadSec}
		scalePct={settings.room.lyricsScalePct * (wordsOnly ? WORDS_ONLY_SCALE : 1)}
		font={settings.room.lyricsFont}
		textCase={settings.room.lyricsCase}
		linesBefore={wordsOnly ? 0 : settings.room.lyricsLinesBefore}
		linesAfter={wordsOnly ? 1 : settings.room.lyricsLinesAfter}
		wrapRows={wordsOnly ? 2 : 1}
		fit={wordsOnly ? wordsChunk?.wordsFit : null}
		singerColor={currentSingerColor}
		chorus={settings.room.tvChorus}
		room={current?.forRoom}
		romanize={settings.room.lyricsRomanization}
		translate={settings.room.lyricsTranslation}
		moving={moving}
	/>

	{#if tonight && TvTonight && (screen === 'attract' || screen === 'lobby')}
		<TvTonight tonight={tonight} onend={() => (tonight = null)} />
	{:else if screen === 'attract'}
		<TvAttract
			qrDataUrl={data.qrDataUrl}
			joinUrl={data.typedJoinUrl}
			joinLabel={attractJoinUrl}
			roomCode={data.roomCode}
			phrase={attractPhrase}
		/>
	{:else if screen === 'lobby'}
		<!-- People ARE here, nothing queued — name them and say what we're waiting for -->
		<TvLobby
			qrDataUrl={data.qrDataUrl}
			joinUrl={data.typedJoinUrl}
			roster={roster.shown}
			overflow={roster.overflow}
			pendingCount={waiting.making}
			overdue={overdue}
			making={makingNext && {
				name: singerName(makingNext.singerId),
				wait: room.liveStatus.get(makingNext.mediaId)?.wait
			}}
			stuck={stuck}
			roomCode={data.roomCode}
			join={isCopy ? copyChip : undefined}
			grabs={room.grabs}
			grabsOn={settings.room.upForGrabs}
		/>
	{:else if board && TvBoard}
		<TvBoard
			now={current ? boardTurn(current) : null}
			next={boardNext}
			qrDataUrl={data.qrDataUrl}
			roomCode={data.roomCode}
		/>
	{:else if wordsOnly && wordsChunk}
		<!-- WORDS ONLY: no lower-third, reactions or join corner, just who is next, top-right where "Up next" stands.
		     It steps aside for the copy chip, as "Up next" does, so the two never draw text on text. -->
		{#if upNext && upNext.id !== current?.id && chipAsleep && chipFadedOut}
			<wordsChunk.default name={singerName(upNext.singerId)} color={room.singers.get(upNext.singerId)?.color} />
		{/if}
	{:else}
		<TvNowBar
			name={singerName(current?.singerId)}
			color={currentSingerColor}
			media={mediaOf(current)}
			keyShift={room.keyShift}
			progressStyle={tvProgressStyle}
			positionSec={stage.positionSec}
			durationSec={stage.durationSec}
			cardPainted={cardPainted}
			next={upNext && upNext.id !== current?.id
				? {
						name: singerName(upNext.singerId),
						color: room.singers.get(upNext.singerId)?.color,
						media: mediaOf(upNext)
					}
				: null}
			oncardsize={(px) => (measuredCardPx = px)}
			onupnextsize={(px) => (measuredUpnextPx = px)}
			yieldUpnext={isCopy && !(chipAsleep && chipFadedOut)}
		/>
		{#if settings.room.tvReactions}
			<Reactions bind:this={reactions} />
		{/if}
		<!-- The join QR stays reachable mid-song, bottom-right (the only free corner), on a TV-shaped copy too: every
		     screen in the room is a place to scan from. Hidden while `.takeover-join` shows the dimmed copy;
		     `visibility` keeps the lane's box. -->
		<div class={['stage-join', { 'under-card': !!transient, 'on-copy': isCopy }]}>
			<JoinBadge qrDataUrl={data.qrDataUrl} joinUrl={data.typedJoinUrl} placement="corner" roomCode={data.roomCode} />
		</div>
	{/if}

	<TvTakeover
		shown={layerShown}
		leading={stage.cardLeaving && transient === 'next'}
		cardWords={cardWords}
		handoff={handoff}
		cardKind={cardKind}
		notice={stage.skipNotice || heldNotice}
		skipNext={stage.skipNext}
		current={current}
		liveStatus={room.liveStatus}
		mediaOf={mediaOf}
		singerName={singerName}
		singerColor={(id) => (id ? room.singers.get(id)?.color : undefined)}
		bind:layer={takeoverLayer}
		ontransitionend={(e) => {
			// Not on `transitioncancel`: Chromium fires it on every mid-flight reversal of the fade-in, while the reversed
			// fade is still running. A fade that never ran is the deferred no-fade check's.
			if (e.target !== e.currentTarget) return;
			if (!transient) heldKind = null;
			else if (stage.cardLeaving && !layerShown) stage.cardGone = true;
		}}
	/>

	<!--
		THE JOIN BLOCK SURVIVES EVERY TAKEOVER, dimmed, in the same slot as during playback: a song change is
		exactly when a new guest looks up. The identical corner component, so the slot does not move.
	-->
	{#if transient && !wordsOnly && !board}
		<div class="takeover-join">
			<JoinBadge qrDataUrl={data.qrDataUrl} joinUrl={data.typedJoinUrl} placement="corner" roomCode={data.roomCode} />
		</div>
	{/if}

	<TvAudioNotice
		bind:autoplayBlocked={autoplayBlocked}
		bind:pitchBlocked={pitchBlocked}
		isAttract={isAttract}
		onfullscreen={toggleFullscreen}
	/>

	<!--
		The mark is an INLINE SVG, not a codepoint: a functional control must not have its drawing picked by the platform,
		and there is no fullscreen mark in icons.ts to reuse.
	-->
	<button
		type="button"
		class={['fs-btn', { shown: controls.visible }]}
		onclick={toggleFullscreen}
		aria-label="Toggle full screen (press f)"
		title="Full screen (f)"
	>
		<svg
			class="fs-glyph"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="2"
			stroke-linecap="round"
			stroke-linejoin="round"
			aria-hidden="true"
		>
			<path d="M3 9V3h6M21 9V3h-6M3 15v6h6M21 15v6h-6" />
		</svg>
	</button>

	<p class="vh" role="status">{seatAnnounce}</p>
	<!-- In the lobby the chip stands in the QR's place, in the lobby's own flow, so it covers none of its lines. Mid-song
	     it stands where "Up next" does, top-right; in attract (nobody here yet), in attract's free band. -->
	{#snippet copyChip()}
		<!-- shim: legacy-adapter. `canTap`: DL-BLD-65's "Make this the TV" rule, from `tv:tap`. -->
		<TvCopyChip tvOnline={room.tvOnline} next={room.seatNext} canTap={room.canTap} onclaim={claimUnlessJustWoken} />
	{/snippet}
	{#if isCopy && screen !== 'lobby'}
		<div class={['copy-slot', { 'on-attract': screen === 'attract', asleep: chipAsleep }]} bind:this={copySlotEl}>
			{@render copyChip()}
		</div>
	{/if}

	{#if room.shutOut}
		<div class="shut-out">
			<p class="shut-line">{shutOutLine}</p>
			<p class="shut-sub">
				{room.shutOut === 'removed'
					? 'The host took it off the Screens page. It can come back.'
					: 'Close one of them, then open this one again.'}
			</p>
			<!-- shim: legacy-adapter. A removed screen stays removed across reloads now (D-41), so Open again opens a
			     new screen, as it did: a fresh storage id and a fresh cookie (`?fresh=1`). -->
			<button type="button" class="shut-again" onclick={openAsNewScreen}>Open again</button>
		</div>
	{/if}

	<div class={['status', { on: room.connected && (!isCopy || room.tvOnline) }]}></div>
</div>

<style>
	/*
	 * THE TV TYPE FLOOR — THE ONE DECLARATION, and it must be on `:root`, because every --tv-* tier in app.css is
	 * a `rem` multiple of it and a font-size on `.tv` would not re-root its descendants. `:global(:root)` from
	 * inside THIS component, not app.css: a Svelte stylesheet is injected only while its component is mounted, so
	 * the floor reaches the /tv document alone. See docs/FRONTEND.md#the-tv-type-floor.
	 */
	@property --ui-scale {
		syntax: '<number>';
		inherits: true;
		initial-value: 1;
	}
	:global(:root) {
		--ui-scale: 1;
		/* vh scales with the panel; 20px is the windowed legibility floor. */
		font-size: calc(max(2.7vh, 20px) * clamp(0.8, var(--ui-scale), 1.6));
	}
	/* Z-tiers: docs/FRONTEND.md#the-stage-and-its-stacking-order. Type and safe-area tokens live in app.css, so
	   the same components size correctly in the /components gallery. */
	.tv {
		position: fixed;
		inset: 0;
		/* Pure black floor UNDER the stage — a contrast-critical letterbox, not a themeable surface. */
		background: #000;
		overflow: hidden;
	}
	/* The same opacity curve the player slots use, so the lobby-to-stage handover matches the gapless crossfade. */
	.stage-bg {
		position: absolute;
		inset: 0;
		z-index: var(--z-tv-bg);
		opacity: 0;
		transition: opacity var(--motion-base) ease;
	}
	.stage-bg.shown {
		opacity: 1;
	}
	/* ONE TV PER ROOM: a copy's chip, top-right, in "Up next"'s place (which yields while the chip shows). */
	.copy-slot {
		position: absolute;
		right: var(--tv-safe-x);
		top: calc(var(--tv-safe-y) + 2.6vh);
		z-index: var(--z-tv-affordance);
		max-width: calc(100vw - 2 * var(--tv-safe-x));
	}
	/* Attract has its own QR and an empty bottom band. */
	.copy-slot.on-attract {
		top: auto;
		bottom: var(--tv-safe-y);
	}
	/* Out of the room's way mid-song: unreachable as well as unseen, so a first tap wakes it and cannot claim. */
	.copy-slot.asleep {
		opacity: 0;
		visibility: hidden;
		pointer-events: none;
	}
	@media (prefers-reduced-motion: no-preference) {
		/* Waking, `visibility` flips at once and only opacity moves; sleeping, it holds until the fade is done. */
		.copy-slot {
			transition: opacity var(--motion-base) var(--ease-out);
		}
		.copy-slot.asleep {
			transition:
				opacity var(--motion-base) ease-in,
				visibility var(--motion-base);
		}
	}
	/* A phone reading along: the bottom band is the lower third (mid-song) or the roster and the room code (lobby), so
	   the chip goes TOP-LEFT. Reactions rise under it (a lower tier). p10-tv-copy.spec.ts measures it at 390 and 320. */
	@media (max-aspect-ratio: 1/1) {
		.copy-slot {
			top: var(--tv-safe-y);
			left: var(--tv-safe-x);
			right: auto;
			bottom: auto;
			max-width: calc(100vw - 2 * var(--tv-safe-x));
		}
		/* The lyrics start below the chip's band all song, asleep or not, so no line sits under it and the reel never
		   jumps when it wakes (#1205). */
		.tv.copy-stage {
			--tv-top-reserve: calc(var(--tv-safe-y) + var(--tv-copy-chip-h, 0px) + var(--tv-space-lg));
		}
		/* Attract on a phone: the wordmark and the QR fill the top, and the bottom band is empty. */
		.copy-slot.on-attract {
			top: auto;
			bottom: var(--tv-safe-y);
		}
		/* A phone reading along has already joined, and the corner card does not fit beside the lower third there. */
		.stage-join.on-copy {
			display: none;
		}
	}
	/* `contents`, so the corner card keeps the stage as its containing block; `visibility` inherits into it. */
	.stage-join {
		display: contents;
	}
	.stage-join.under-card {
		visibility: hidden;
	}
	/* Above the takeover, so it is never painted over. The composited --ink-dim run inside it still clears 3:1 at
	   this opacity and the --tv-small size. */
	.takeover-join {
		position: absolute;
		inset: 0;
		z-index: var(--z-tv-status);
		opacity: 0.72;
		pointer-events: none;
	}

	/* Pulled INSIDE the safe area: a TV may clip a corner, and at 12px anyone who saw it read it as a dead pixel.
	   Both terms are load-bearing: the px one IS that measured floor and is what binds BELOW 1080p (at 1080p the rem
	   term resolves to 16.03px, so nothing moves there), and the rem one is what stops a flat 16px dot from reading
	   as the dead pixel again on a 4K stage, where it would be 16px beside a 58px --tv-name. */
	.status {
		position: absolute;
		top: var(--tv-safe-y);
		right: var(--tv-safe-x);
		width: max(16px, 0.55rem);
		height: max(16px, 0.55rem);
		border-radius: 50%;
		background: var(--ink-dim);
		z-index: var(--z-tv-status);
	}
	.status.on {
		background: var(--ok);
		/* Same pair as the dot above, in the same proportion: a frozen 5px halo around a doubled dot is a rim. */
		box-shadow: 0 0 0 max(5px, 0.17rem) color-mix(in srgb, var(--ok) 18%, transparent);
	}

	/* A removed (or one-too-many) screen covers its stale stage: nothing behind it is live any more. */
	.shut-out {
		position: absolute;
		inset: 0;
		z-index: calc(var(--z-tv-affordance) + 1);
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--tv-space-lg);
		padding: var(--tv-safe-y) var(--tv-safe-x);
		background: var(--role-ground);
		color: var(--role-ink);
		text-align: center;
	}
	.shut-line {
		font-size: var(--tv-name);
		font-weight: 800;
	}
	.shut-sub {
		font-size: var(--tv-body);
		color: var(--role-ink-dim);
	}
	.shut-again {
		margin-top: var(--tv-space-lg);
		padding: var(--tv-space-2xs) var(--tv-space-4xl);
		border: 0;
		border-radius: var(--round-pill);
		background: var(--role-ink);
		color: var(--role-ground);
		font: inherit;
		font-size: var(--tv-body);
		font-weight: 700;
		cursor: pointer;
	}
	/* `pointer-events` drops with the fade, so a hidden button cannot eat a tap meant for the stage. The clamp's
	   floor is `var(--tap)`, named rather than restated. */
	.fs-btn {
		position: absolute;
		right: var(--tv-safe-x);
		/* BELOW the whole "Up next" block: `.upnext` shares this right edge AND this z-tier and comes earlier in the
		   DOM, so anchoring level with it paints over the readout. Uses `.upnext`'s MEASURED height, because its
		   title wraps and a fixed offset fails the moment it grows. */
		top: calc(var(--tv-safe-y) + 2.6vh + var(--tv-upnext-h) + var(--tv-space-lg));
		z-index: var(--z-tv-card);
		display: grid;
		place-items: center;
		width: clamp(var(--tap), 5.2vmin, 88px);
		height: clamp(var(--tap), 5.2vmin, 88px);
		border: 0;
		border-radius: 14px;
		cursor: pointer;
		color: var(--ink);
		background: color-mix(in srgb, var(--bg) 62%, transparent);
		backdrop-filter: blur(4px);
		-webkit-backdrop-filter: blur(4px);
		opacity: 0;
		pointer-events: none;
		/* Hidden once faded, so the unseen button holds no full-screen layer over the progress bar (#1775). */
		visibility: hidden;
		transition:
			opacity var(--motion-slow) ease,
			visibility 0s var(--motion-slow);
	}
	.fs-btn.shown {
		opacity: 0.85;
		pointer-events: auto;
		visibility: visible;
		transition: opacity var(--motion-slow) ease;
	}
	/* A focused button stays focusable through the fade, so OK on a remote still presses it (#1784). */
	.fs-btn:focus {
		visibility: visible;
	}
	.fs-glyph {
		display: block;
		width: clamp(22px, 3vmin, 48px);
		height: clamp(22px, 3vmin, 48px);
	}
</style>
