<!-- T-04 Mid-song lyric stage (screens/tv/T-04): C11's stage for scene `singing`. The song plays from the page's one
  `<audio>` element on the page's one AudioContext (`stageAudio.ts`, TV-32), whose song clock the lyrics and the
  progress read. The turn's LyricDoc is read once per version (`now.lyricsUrl`, tried again after a blip), built into lines, and the engine drives their
  wipes off that clock; the stage's `current`, the instrumental count and Catching up are the only state it writes,
  at most once per line, once a second and once per stall. -->
<script lang="ts">
	import { untrack } from 'svelte';
	import type { TelemetryFrame } from '../telemetry';
	import { pageAudio, quietStageAudio } from '../stage/page-audio';
	import type { TvSnapshot } from '$lib/party/tv-view';
	import type { TvNoticeView } from '$lib/party/types';
	import { tvViews } from '../views';
	import { hostIdOf } from '../person';
	import LyricStage from '../stage/LyricStage.svelte';
	import TvHeader from '../header/TvHeader.svelte';
	import TvReacts from '../reacts/TvReacts.svelte';
	import TvReactsFx from '../reacts/TvReactsFx.svelte';
	import TvTally from '../reacts/TvTally.svelte';
	import { RoomReacts } from '../reacts/room-reacts.svelte';
	import { motion } from '$lib/design/motion';
	import { beatMsOf } from '$lib/beat';
	import { headerOf, stateOf, type HeaderState } from '../header/header';
	import {
		buildLines,
		CHECK_FPS,
		createLyricsEngine,
		longGap,
		type LyricsEngine,
		type SongClock
	} from '../stage/lyricsEngine';
	import type { BuiltLine } from '../stage/types';
	import { lookScale, nudgedClock } from '../stage/lyric-look';
	import { extraOn } from '../extras-guard.svelte';
	import { lyricsOfDoc, nowViewOf, playheadClock, stageRoomOf } from './t04';
	import { serverClock } from '../server-clock.svelte';
	import { createFollowClock, type Relayed } from '../stage/followClock';
	import { onFrame } from '../frame';
	import { tvClock } from '../rotation-clock';
	import { readLyricDoc, retryWaiter, takeAhead } from '../stage/lyrics-fetch';

	/** `words`: T-14's copy, the same turn and engine, centred words only (LyricStage's own variant). It is muted, so
	 *  it plays nothing: it reads `follow` (the main TV's relayed clock, T-14) and re-anchors on each `followRev`.
	 *  `quiet`: a full stage that isn't the room's TV. It plays nothing and reports nothing, and follows the main TV's
	 *  relayed clock (`relayed`) as T-14 does, over the room's playhead.
	 *  `reconnecting`: the socket has been off past T-16's wait while the song plays, so the stage stays up with its tag
	 *  (PROBLEM-STATES §1, TVS-06 order 1).
	 *  `onCheck`: T-14's re-anchor and drift watch, run at the lyrics check's 10 fps (its own loop with no lyrics), so the
	 *  copy has one frame callback (#3801). */
	let {
		tv,
		variant = 'stage',
		send = () => {},
		follow = null,
		followRev = 0,
		quiet = false,
		relayed = () => null,
		reconnecting = false,
		onCheck,
		onstop,
		onslow,
		states = []
	}: {
		tv: TvSnapshot;
		variant?: 'stage' | 'words';
		send?: (f: TelemetryFrame) => void;
		follow?: SongClock | null;
		followRev?: number;
		quiet?: boolean;
		relayed?: () => Relayed | null;
		reconnecting?: boolean;
		onCheck?: () => void;
		/** #5025: the player's song stopped for good (`turnId`) or plays again (null); TvApp's T-16 switch. */
		onstop?: (turnId: string | null) => void;
		/** #6054: Catching up is on or off; a notice that comes meanwhile waits behind it (TvApp's hold). */
		onslow?: (on: boolean) => void;
		/** ENC-NGTV-004: the live header states (TvApp's `liveStates`), for the one header over the lyrics. */
		states?: readonly HeaderState[];
	} = $props();

	const views = tvViews(() => tv);
	const now = $derived(tv.now ? nowViewOf(tv.now, tv.people, hostIdOf(tv)) : null);
	const nextUp = $derived(views.nextUp);
	const notices = $derived(views.notices);
	const room = $derived(stageRoomOf(tv.room));
	// D-06 on the TV feed: the header names the song's new bursts, from the snapshot's people.
	const cheers = $derived({ recent: tv.cheers?.recent ?? [], names: tv.people });
	// NEW-08 tiers 2-4 (#6056): the room's volume from the once-a-second aggregate. What the screen painted with is
	// history, never counted; a new song counts from its own cheers.
	const feed = () => ({
		total: tv.cheers?.total,
		kinds: tv.cheers?.kinds,
		recent: tv.cheers?.recent ?? [],
		senders: tv.cheers?.senders
	});
	const reacts = new RoomReacts(untrack(feed), { still: () => motion.reduced });
	let reactsTurn = untrack(() => tv.now?.turnId ?? null);
	let reactsOff = false;
	$effect(() => {
		const f = feed();
		const turn = tv.now?.turnId ?? null;
		const on = roomReacts;
		untrack(() => {
			// Hidden (header cheers off, T-14's words): no work and no timer; shown again, it counts from then.
			if (!on) {
				reactsOff = true;
				reacts.destroy();
			} else if (turn !== reactsTurn || reactsOff) {
				reactsTurn = turn;
				reactsOff = false;
				reacts.clear(f);
			} else reacts.offer(f);
		});
	});
	$effect(() => () => reacts.destroy());
	// D-48 `glow-flicker` (§12.1a, #3073): the singer's lit ring flickers once as the stage arrives.
	const flicker = $derived(extraOn(tv.extras, 'glow-flicker'));
	let slow = $state(false);
	$effect(() => onslow?.(slow));
	// The page's player, in the browser only (the server render has no Audio): made on the first song, kept after.
	// The audio clock starts and stops: a progress segment of its own (TV-69).
	let running = $state(false);
	// Each place the audio landed on (a seek): the clock is there now, so the progress and the lyrics re-anchor.
	let seeks = $state(0);
	// svelte-ignore state_referenced_locally
	const plays = typeof window !== 'undefined' && variant !== 'words';
	// A stage that becomes the room's TV, or stops being it, stays mounted, so its lyrics never blink (#989): it takes
	// the page's player as it becomes it, and a TV that lost the seat stops the player too.
	const audio = $derived(
		plays && !quiet
			? pageAudio({
					send: (f) => send(f),
					onSlow: (on) => (slow = on),
					onRun: (on) => (running = on),
					onSeek: () => seeks++,
					onStop: (id) => onstop?.(id)
				})
			: null
	);
	$effect(() => {
		if (plays && quiet) quietStageAudio();
	});
	// The room's TV reads what the room hears. Without the player (a quiet stage, the server render) the stage reads the
	// main TV's relayed clock over the room's playhead (T-14's follow clock), which is the playhead itself while no
	// relayed clock has come.
	// svelte-ignore state_referenced_locally
	const copyClock = follow
		? null
		: createFollowClock({
				base: playheadClock(
					() => tv.now,
					() => serverClock.now()
				),
				relayed: () => relayed(),
				turnId: () => tv.now?.turnId ?? null,
				core: () => serverClock.core(),
				page: () => Date.now()
			});
	// svelte-ignore state_referenced_locally
	const roomClock: SongClock = follow ?? copyClock!;
	// While quiet it re-reads the relayed clock at 10 fps, as T-14 does, and re-anchors when the words jump.
	let copyRev = $state(0);
	const following = $derived(plays && quiet && !!tv.now);
	$effect(() => {
		const own = copyClock;
		if (!following || !own) return;
		return untrack(() => onFrame(() => void (own.take() && copyRev++), { fps: 10 }));
	});
	// The player holds the room's song; a stage powering down after a skip (#4149) keeps its own song's playhead.
	const heard = () => (audio && audio.player.turnId() === (tv.now?.turnId ?? null) ? audio : null);
	const clock: SongClock = {
		songSec: () => heard()?.clock.songSec() ?? roomClock.songSec(),
		get playing() {
			return heard()?.clock.playing ?? roomClock.playing;
		}
	};
	// TV-22: once the page knows core's time (a pong moved the offset), the song goes back to the room's playhead.
	$effect(() => {
		void serverClock.offsetMs;
		untrack(() => audio?.player.resync());
	});
	// The room's `now` drives the player: its song, play and pause, a real jump, the key and the guide level.
	$effect(() => {
		const n = tv.now;
		void (n && [n.turnId, n.state, n.positionAt, n.positionSec, n.keyShift, n.guideLevel]);
		void (n && [n.audio.stemsUrl, n.audio.guideUrl]);
		void audio?.player.update(n ? { ...n } : null);
	});
	// TV-34: a new key shows at once; the engine puts the wipes back on the clock (a key change re-makes them).
	$effect(() => {
		const key = tv.now?.keyShift ?? 0;
		audio?.clock.setKey(key);
		untrack(() => engine)?.resync();
	});
	// A pause, a resume or a seek: the progress animation is re-created then and only then (TV-69). With the player, a
	// seek is where the audio lands (`seeks`); the room's new playhead alone would re-make it a second time (#3640).
	const segment = $derived(
		tv.now
			? `${tv.now.state}@${audio ? '' : `${tv.now.positionAt}:${tv.now.positionSec}`}:${running}:${followRev}:${copyRev}:${seeks}`
			: ''
	);

	// Raw: the engine matches the rows' lines by identity, so they must not be proxied.
	let lines = $state.raw<BuiltLine[] | null>(null);
	let current = $state(0);
	let count = $state<number | null>(null);
	let engine = $state.raw<LyricsEngine | null>(null);
	// #5004: the server only says playing or paused; a playing song in a lyric gap of 8 s or more is Instrumental, its
	// countdown the engine's `count` (TV-25). `current` is then the next line to sing, or past the last in the outro
	// (DL-BLD-197), which the engine counts only when it is 8 s or more.
	const stageNow = $derived(
		now?.state === 'playing' && count !== null && lines?.length && (longGap(lines, current) || current === lines.length)
			? { ...now, state: 'instrumental' as const }
			: now
	);

	// D-44's `tvLyrics` lands from the next lyric line, so words never jump mid-line: at a line change, or at once while
	// no line is being sung (no lyrics yet, or an instrumental gap). The nudge moves the lyrics' clock only.
	// svelte-ignore state_referenced_locally
	let look = $state.raw(tv.room.settings.tvLyrics);
	const apply = () => {
		const next = untrack(() => tv.room.settings.tvLyrics);
		if (JSON.stringify(next) !== JSON.stringify(untrack(() => look))) look = next;
	};
	$effect(() => {
		void tv.room.settings.tvLyrics;
		if (untrack(() => !engine || count !== null)) apply();
	});
	const lyricClock = nudgedClock(clock, () => look.nudge);

	// ENC-NGTV-004 (tv.md §4 Singing): the one header reads Singing and the singer; in the song's last 20 s, with someone
	// next, Get ready and them. Read off the song clock once a second; the header re-makes only when `late` flips.
	const GET_READY_SEC = 20;
	let songAt = $state(0);
	$effect(() => {
		if (variant === 'words') return;
		// On the page's one clock (TV-29), not an interval of its own. Off the room's playhead, not the player's clock:
		// that reads 0 until the audio lands, which put Get ready up to a second after the stage painted (T-04/soon).
		let stop = () => {};
		const read = () => ((songAt = roomClock.songSec()), (stop = tvClock.hold(1000, read)));
		read();
		return () => stop();
	});
	const duration = $derived(tv.now?.durationSec ?? 0);
	// D-44 `next` (#6054 ruling): `off` never says Get ready; `always` names who's next before the last 20 s too.
	const onScreen = $derived(tv.room.settings.tvOnScreen);
	const late = $derived(!!nextUp && onScreen.next !== 'off' && duration > 0 && duration - songAt <= GET_READY_SEC);
	const then = $derived(onScreen.next === 'always' && nextUp && !nextUp.picking && !late ? nextUp.singer : null);
	const header = $derived.by(() => {
		if (!now) return null;
		return headerOf(
			late && nextUp
				? { kind: 'get-ready', who: nextUp.singer, partner: nextUp.partner ?? undefined, song: nextUp.song }
				: {
						kind: 'singing',
						who: now.singer,
						partner: now.partner ?? undefined,
						song: now.song,
						// The night's last song: Last call is on and no one is next (the old finale pill's rule).
						last: !nextUp && tv.room.lastCall
					},
			stateOf(states, 'singing')
		);
	});
	/** The tiers show with the next-gen header's cheers, on the stage only (not T-14's words). */
	const roomReacts = $derived(variant !== 'words' && !!onScreen.cheers && !!header);

	// Once per turn: read its LyricDoc, build its lines, start its engine. The previous turn's go with it (TVS-42).
	// A new URL for the same turn is a lyrics fix (its `?v=` moved): the stage keeps its words until the fixed ones
	// land, then the running engine takes them (`swap`), each unchanged line the same object (`keepSame`), so the rows
	// stay mounted and armed and only the rewritten words change, as a cut.
	const turnId = $derived(tv.now?.turnId ?? null);
	const url = $derived(tv.now?.lyricsUrl ?? '');
	let readFor: string | null = null;
	const drop = () => {
		untrack(() => engine)?.destroy();
		engine = null;
	};
	$effect(() => {
		const id = turnId;
		const src = url;
		const duet = untrack(() => !!tv.now?.partner);
		const fix = !!src && id === readFor && untrack(() => engine) !== null;
		readFor = id;
		if (!fix) {
			drop();
			// While the doc is on its way the region is empty; "No lyrics" is only for a turn that has none.
			lines = src ? [] : null;
			current = 0;
		}
		if (!id || !src) return;
		let gone = false;
		// #3837: a blip, a core restart or a 5xx is tried again with backoff while the turn is on stage, and at once when
		// the connection is back; only a 404 is a song with no lyrics. Its first try is T-03's read ahead, when that
		// was for this same turn, song and URL.
		const songId = untrack(() => tv.now?.songId ?? '');
		const get = takeAhead({ turnId: id, songId, src });
		void readLyricDoc(src, { gone: () => gone, wait: retryWait, fetch: get })
			.then((doc) => {
				if (gone || !doc) return;
				// A song with no lyrics shows so, never an empty region all song; a fix with none leaves the words on stage
				// as they were.
				if (doc === 'none') return void (fix || (lines = null));
				// TV-08 (#3590): the rows split for the room's lyric size and the line's label (#6272: the stage's voice
				// marks, T-14's chips).
				// shortcut: a lyric size changed mid-song keeps this song's rows (a too-wide one steps down, TV-08); the
				// next song builds for it. Rebuild here on a size change if that shows.
				const built = buildLines(lyricsOfDoc(doc), duet, {
					look: lookScale(untrack(() => look)),
					marks: untrack(() => variant) !== 'words'
				});
				const running = fix ? untrack(() => engine) : null;
				if (running) {
					const kept = running.swap(built);
					lines = kept.length ? [...kept] : null;
					return;
				}
				const made = createLyricsEngine({
					clock: lyricClock,
					lines: built,
					onLine: (i) => {
						current = i;
						apply();
					},
					onCount: (s) => {
						count = s;
						if (s !== null) apply();
					},
					// A fix's kept line takes its new times as the stage moves on from it (#3779).
					onLines: (l) => (lines = [...l]),
					durationSec: untrack(() => tv.now?.durationSec ?? 0),
					onCheck: untrack(() => onCheck)
				});
				drop();
				lines = built.length ? built : null;
				engine = made;
			})
			.catch(() => {
				if (!gone && !fix) lines = null;
			});
		return () => {
			gone = true;
			retryNow();
		};
	});
	// The lyrics read's wait between retries, cut short when the socket comes back (`reconnecting` ends, or the page goes
	// `online`).
	const { wait: retryWait, now: retryNow } = retryWaiter();
	$effect(() => {
		if (!reconnecting) retryNow();
	});
	$effect(() => {
		addEventListener('online', retryNow);
		return () => removeEventListener('online', retryNow);
	});
	$effect(() => drop);
	// D-44 `tvBehind: 'viz'`: T-04's band behind the lyrics, live only with the box's `beat-visualizer` extra (D-48),
	// and not once this screen turned it off for its frame rate (TV-66); T-14's copy never has one.
	const viz = $derived(
		tv.room.settings.tvBehind === 'viz' && variant !== 'words'
			? { live: extraOn(tv.extras, 'beat-visualizer'), energy: tv.now?.beat?.energy ?? [] }
			: null
	);
	// A seek or a resume re-anchors the clock; the engine puts every pair back on it at once (TV-22).
	$effect(() => {
		void segment;
		untrack(() => engine)?.resync();
	});
	// T-06 (#3800): paused, the engine stops its check and holds the lit row with no layer; the resume starts it again.
	const paused = $derived(tv.now?.state === 'paused');
	$effect(() => {
		const on = paused;
		engine?.hold(on);
	});
	// `onCheck` rides the engine's check; with no engine (no lyrics, or while they load) it keeps a 10 fps loop of its
	// own, paused too.
	$effect(() => {
		const fn = onCheck;
		if (!fn || engine || paused) return;
		return untrack(() => onFrame(fn, { fps: CHECK_FPS }));
	});
</script>

{#snippet stageHeader(roomNotices: readonly TvNoticeView[], onnotice: (up: boolean) => void)}
	{#if header}<TvHeader
			header={header}
			code={tv.room.code}
			here={tv.here.count}
			clock={clock}
			segment={segment}
			length={duration}
			then={then}
			onScreen={onScreen}
			notices={roomNotices}
			onnotice={onnotice}
			flicker={flicker}
			catchingUp={slow}
			cheers={onScreen.cheers ? headerCheers : undefined}
		/>{/if}
{/snippet}

<!-- NEW-08 tier 1 (#6055): the header's middle column names the newest cheer. -->
{#snippet headerCheers()}
	<TvReacts
		recent={cheers.recent}
		senders={tv.cheers?.senders ?? []}
		names={cheers.names}
		turnId={tv.now?.turnId ?? null}
		tier={roomReacts ? reacts.view : null}
		emoji={reacts.emoji}
	/>
{/snippet}

{#if stageNow}
	<div class="t04" data-screen-part={variant === 'words' ? 'T-14' : 'T-04'}>
		<!-- NEW-08 tiers 3-4 (#6056): the tally, bottom right under the lyrics; painted before them, so it is never
		  painted after the running wipe (T-04 §8). -->
		{#if roomReacts && reacts.view.tier >= 3}
			<div class="tally-at"><TvTally n={reacts.view.total} kind={reacts.view.dominant} emoji={reacts.emoji} /></div>
		{/if}
		<LyricStage
			variant={variant}
			now={stageNow}
			lines={lines}
			current={current}
			instrumentalSec={count ?? 0}
			nextUp={nextUp}
			notices={notices}
			lastCall={tv.room.lastCall}
			phase={tv.room.phase}
			room={room}
			engine={engine}
			clock={clock}
			segment={segment}
			slow={slow}
			reconnecting={reconnecting}
			onScreen={tv.room.settings.tvOnScreen}
			look={look}
			viz={viz}
			reading={tv.room.settings.lyricsRomanization}
			translate={tv.room.settings.lyricsTranslation}
			flicker={flicker}
			host={views.host}
			locks={tv.here.host?.locks ?? []}
			band={header ? stageHeader : undefined}
			duetKeyMs={3000}
		/>
		<!-- NEW-08 tiers 2-4 (#6056): the margins and the edge glow, outside the safe frame; last, so nothing is painted
		  after its running animations. -->
		{#if roomReacts}
			<TvReactsFx
				view={reacts.view}
				particles={reacts.particles}
				emoji={reacts.emoji}
				beatMs={beatMsOf(tv.now?.beat?.bpm)}
				still={motion.reduced}
			/>
		{/if}
	</div>
{/if}

<style>
	.t04 {
		position: relative;
		block-size: 100%;
	}
	.tally-at {
		position: absolute;
		inset-inline-end: 0;
		inset-block-end: 0.6rem;
	}
</style>
