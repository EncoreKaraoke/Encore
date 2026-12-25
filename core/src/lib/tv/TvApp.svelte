<!-- ENC-TVF-001: the new TV's root (TV-41, TV-46, TV-47). It paints the server load's TvSnapshot at once, then opens
  the page's one socket (PartyClient, `role=tv`) at `location.origin`, whose snapshot and coalesced deltas keep that
  snapshot current. ENC-TVF-002: the 960 × 540 rem root, the safe frame and the SHARED §2 structure; `screenOf` picks
  the T- screen, on the scene as `data-screen` for the screens and their tests. Hidden, the page's one frame chain
  (`frame.ts`) and rotation clock stop (TV-43). -->
<script module lang="ts">
	// vite.config.ts `define`: true in dev and fixture builds, unless ENCORE_TV_FIXTURES=0 (#3785).
	declare const __ENCORE_TV_FIXTURES__: boolean | undefined;
</script>

<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { link } from './link.svelte';
	import type { PartyClient } from '$lib/party/client';
	import { unlock, watchSound, type SoundCtx } from './sound';
	import T07TapForSound from './screens/T07TapForSound.svelte';
	import { reopen, type Unsent } from './reopen';
	import { tvEnv, type TvShell } from './env';
	import { markReady, tvDebug, tvHints } from './debug';
	import { openTvSocket } from './tv-socket';
	import { OneShot, watchOutage } from './tv-timers';
	import { TvStore, TvViews, type TvFirstPaint } from './tv-store.svelte';
	import { provideTvViews } from './views';
	import { OFFLINE_SCREEN_MS, quietToReload, screenOf } from './screen-of';
	import { version } from '$app/environment';
	import { onceCap } from '$lib/reload-cap';
	import T01Attract from './screens/T01Attract.svelte';
	import { introView, splashes } from './screens/intro';
	import type { IntroDuties } from './screens/intro-duties.svelte';
	import { beatMsOf } from '$lib/beat';
	import T02Between from './screens/T02Between.svelte';
	import { liveStates } from './header/live';
	import { stateOf } from './header/header';
	import { lineTotal } from './lobby/lobby';
	import { isIn, loadAll, loadScreens, loadStage, prefetchScreens, retryScreens, screens } from './screens-load.svelte';
	import { audioClock } from './clock';
	import { serverClock } from './server-clock.svelte';
	import PhaseVeil from './PhaseVeil.svelte';
	import type { Relayed } from './stage/followClock';
	import { playheadSec } from '$lib/playhead';
	import { focusPlanOf, mountFocus } from './focus';
	import NoticeBand, { bandText } from './notices/NoticeBand.svelte';
	import { noticeText } from './notices/NoticeSentence.svelte';
	import { screenSays, shownNotice, statusLine } from './notices/said.svelte';
	import {
		bandAt,
		bandShown,
		catchInFade,
		heldThroughFade,
		holdFailed,
		pausedOnStage,
		type Fade,
		type FailHold
	} from './notices/queue';
	import { tvClock } from './rotation-clock';
	import { songWash } from './behind';
	import { flourish, sampleFrames } from './frame';
	import { armed, FrameWindow } from './frame-guard';
	import { anyOn, blame, extraMounts, extraOn, seeMap, turnOff } from './extras-guard.svelte';
	import { loadExtra } from './extras-load';
	import { MediaQuery } from 'svelte/reactivity';
	import type { Component } from 'svelte';
	import type { Phase, TvSnapshot } from '$lib/party/tv-view';
	import { durations } from '$lib/design/tokens';

	/** Connected again holds for `motion.duration.done` (T-06 §1). */
	const BACK_MS = 2_000;
	/** #3799: the lazy screens are fetched this long after the first paint, off its frames. */
	const PREFETCH_MS = 2_000;

	let { first }: { first: TvFirstPaint | null } = $props();

	// The page's first paint is the server's; from here only the socket writes the store.
	// svelte-ignore state_referenced_locally
	const store = new TvStore(first);
	const tv = $derived(store.tv);
	// #3840: notices, host, next up and people, derived once here. The bands read the room's now; the screens read
	// the snapshot they draw, so one powering down keeps its own next up and people (#4149).
	const views = store.views;
	// #5266: what the screens draw holds a notice that arrives during the phase crossfade until it ends.
	const shownViews = new TvViews(() => (view ? heldThroughFade(view, fade) : view));
	provideTvViews(shownViews);
	let shell = $state<TvShell | undefined>(undefined);

	// D-48 `phase-crossfade` (TV-52): the 8 s two-layer form in place of the 320 ms veil, imported only while it is on
	// (TV-65) and motion is allowed (reduced motion keeps the base cut). Off, or while it loads, the base veil. `held`:
	// while it fades, the backdrop keeps the old phase's colour, so the backdrop is the old layer.
	type Crossfade = Component<{ phase: Phase; held?: Phase | null }, object, 'held'>;
	const reduced = new MediaQuery('prefers-reduced-motion: reduce', false);
	let PhaseCrossfade = $state.raw<Crossfade | null>(null);
	let heldPhase = $state<Phase | null>(null);
	const crossfadeOn = $derived(!!tv && extraOn(tv.extras, 'phase-crossfade') && !reduced.current);
	$effect(() => {
		if (!crossfadeOn) {
			heldPhase = null;
			return void (PhaseCrossfade = null);
		}
		let gone = false;
		void loadExtra<Crossfade>('phase-crossfade').then((c) => {
			if (!gone) PhaseCrossfade = c;
		});
		return () => (gone = true);
	});
	// The crossfade's run on core's clock, kept after it ends so the notices it held start their time then (#5266).
	// T-03's You're up splash shows no notice either (#6072): it holds the ones already up as well as the new ones.
	// On T-04 a header state or Catching up outranks a notice: one that comes meanwhile waits (#6054); on Between, a
	// header state does (#6052).
	let stalled = $state(false);
	let fade = $state.raw<Fade | null>(null);
	$effect(() => {
		const over =
			(screen === 'T-04' && (stalled || !!stateOf(headerStates, 'singing'))) ||
			(screen === 'T-02' && !!stateOf(headerStates, 'between'));
		const fading = !!heldPhase || splashing || over;
		const was = untrack(() => fade);
		if (fading && (!was || was.to !== null))
			fade = { from: splashing ? -Infinity : serverClock.now(), to: null, held: [] };
		else if (!fading && was && was.to === null) fade = { ...was, to: serverClock.now() };
	});
	$effect(() => {
		const notices = tv?.notices;
		const was = untrack(() => fade);
		if (notices && was) fade = catchInFade(was, notices);
	});

	// TVS-06: how long the socket has been off, set once past T-16's threshold (`watchOutage`).
	let offlineMs = $state(0);
	const down = { since: null as number | null };
	// T-16 §5 (#4954): back from an outage, the link counts as down until the hello's answer is applied, so T-16 (and
	// Connected again) leaves on the room as it is now, not the last one painted.
	const linked = $derived(
		link.connection === 'online' && link.catchingUp && down.since !== null ? 'reconnecting' : link.connection
	);
	$effect(() => watchOutage(linked, down, (ms) => (offlineMs = ms)));
	// T-07: the page's own sound, from its one AudioContext (`audioClock`, which T-08's tone plays through too); on a
	// fixtures build, `?state=T-07` holds it blocked until a press.
	let audio = $state<'ok' | 'blocked' | 'unknown'>('unknown');
	let held = false;
	const ctx = () => audioClock.context() as unknown as SoundCtx;
	let client: PartyClient | undefined;
	// D-47 `tv:audio`, on each change and again on each connect, so a report made before the socket opened lands.
	$effect(() => {
		if (audio !== 'unknown' && link.connection === 'online')
			client?.send({ type: 'tv:audio', blocked: audio === 'blocked' });
	});
	// D-37 `tv:caps` (#5048): whether this TV can move the key, so phones offer Key only when it can. With no
	// AudioWorklet (not a secure context, plain http by IP) it can't; the stage's graph says for sure once built. Sent on
	// each change, each connect and a seat move (only the seat's counts), as `tv:audio`.
	let canKey = $state<boolean | null>(null);
	$effect(() => {
		const stage = screens.stage;
		if (stage) return stage.watchStageCaps((k) => (canKey = k));
	});
	$effect(() => {
		void tv?.screen.copy;
		if (canKey !== null && link.connection === 'online') client?.send({ type: 'tv:caps', canKey });
	});
	async function onunlock() {
		if (await unlock(ctx())) {
			held = false;
			audio = 'ok';
		}
	}
	// #4952: the turn this page's player ended (or failed): offline, the snapshot still says `playing` after it. Set by
	// the player itself (#5025), so a stall offline it doesn't report counts, and a turn that plays again clears it.
	let endedTurn = $state<string | null>(null);
	// DL-OWN-22 (04 TV-78): on the lead-in path the song already plays under T-03, which hands it to T-04 at the intro's
	// end on core's clock, not on the broadcast that follows it, so the first line shows as "next" on time. Re-armed when
	// the clock's offset moves (a pong), as the song's own seek is: else the two part by the first pong's correction.
	let handedOver = $state<string | null>(null);
	$effect(() => {
		void serverClock.offsetMs;
		if (!tv || tv.scenePayload.scene !== 'intro' || tv.now?.state !== 'playing') return;
		const turn = tv.now.turnId;
		const at = Date.parse(tv.scenePayload.introEndsAt);
		return tvClock.hold(at - serverClock.now(), () => (handedOver = turn));
	});
	const leadOver = $derived(!!tv?.now && tv.now.state === 'playing' && handedOver === tv.now.turnId);
	const screen = $derived.by(() => {
		if (!tv) return null;
		const s = screenOf(tv, { offlineMs, audio, ended: !!endedTurn && endedTurn === tv.now?.turnId });
		return s === 'T-03' && leadOver ? 'T-04' : s;
	});
	// #2204: the first real screen's frame, on every load.
	$effect(() => {
		if (screen) markReady();
	});
	// #4133: core serves another build than this page's (its snapshot says). The page moves to it at a quiet moment,
	// never mid-song, within #3927's reload cap, and stops trying once the cap is spent.
	let newBuild = $state(false);
	const buildReload = onceCap();
	$effect(() => {
		if (newBuild && tv && screen && quietToReload(tv, screen, shell ?? 'browser') && buildReload()) location.reload();
	});
	/** Live updates a second (the coalescer's rate); `dbg.uiHz` in the Android shell's debug build. */
	const uiHz = tvHints().uiHz ?? 4;
	// #3799: the lazy screens load while the lobby is up (the intro follows it), and a moment after the first paint
	// (onMount). While one of them is up and not in, they're tried again with a backoff, then the page reloads.
	$effect(() => {
		if (screen === 'T-02') void loadAll();
		// T-04 follows the intro, so its stage loads while T-03 is up: a TV that boots on T-03 had it only at the
		// prefetch, and an intro ending inside it showed T-02 for the stage (#4289's review).
		else if (screen === 'T-03') void loadStage();
		if (screen !== 'T-02' && !isIn(screen)) return retryScreens(screen, () => link.connection === 'online');
	});
	// D-44 `tvBehind: 'beat'`: the song's colours in place of the room glow while it is on stage.
	const wash = $derived(
		tv?.room.settings.tvBehind === 'beat' && screen === 'T-04' ? songWash(tv.now?.beat?.palette) : undefined
	);
	// Only the room's TV plays, so only it makes the AudioContext to watch; a copy (T-13, T-14, or a second full stage)
	// is muted and never makes one (T-14 §1). A copy made the room's TV starts watching then.
	const main = $derived(tv?.screen.role === 'main' && !tv.screen.copy);
	$effect(() => {
		if (!main) return;
		return untrack(() =>
			watchSound(ctx(), (a) => {
				if (!held) audio = a;
			})
		);
	});
	// The player is the page's and T-04 drives it, but T-04 goes when the room drains or skips onto the next song's
	// intro: the song changing stops it here, or the old one plays on under the next screen.
	$effect(() => {
		const turn = tv?.now?.turnId ?? null;
		// The player comes with the stage's chunk: until it is in, there is none to stop.
		untrack(() => screens.stage?.stopStageAudio(turn));
	});

	// T-06: the one band (`bandAt`), read again at each timed band's end: one deadline, never frames. On core's clock,
	// as the notices' `expiresAt` are (#5262).
	let clock = $state(serverClock.now());
	// Connected again: the socket is back after T-16 was up, for 2 s (`motion.duration.done`).
	let back = $state<{ at: number; until: number }>();
	let wasOff = false;
	$effect(() => {
		// Only after T-16 itself (#4954 ruling 2): a drop T-04 rode out under its "Reconnecting..." tag has no band.
		if (screen === 'T-16') wasOff = true;
		if (linked !== 'online' || !wasOff) return;
		wasOff = false;
		const at = serverClock.now();
		back = { at, until: at + BACK_MS };
		clock = at;
	});
	// #2795: a couldn't-play band that lands while T-05 is up (R4C-12) shows its whole 5 s once T-05 goes.
	let failHold = $state<FailHold>({ done: [] });
	$effect(() => {
		if (!tv || !screen) return;
		const was = untrack(() => failHold);
		const next = holdFailed(was, screen, views.notices, serverClock.now(), tv.timings.bandMs);
		if (next === was) return;
		failHold = next;
		clock = serverClock.now();
	});
	const band = $derived(
		tv && screen
			? bandAt({
					screen,
					now: clock,
					notices: views.notices,
					// A failure's notice hold reads `paused` but is no pause: its Couldn't play shows (#5231).
					paused: pausedOnStage(tv.now),
					pausedBy: pausedOnStage(tv.now) ? views.person(tv.now?.pausedBy?.singerId) : null,
					back,
					failed: failHold.window
				})
			: null
	);
	// The room notice on screen, row or top mode (#4835), said the same way: a new notice is read even when its
	// sentence matches the last one.
	const noticeSays = $derived(shownNotice.current ? noticeText(shownNotice.current) : '');
	const noticeEvent = $derived(shownNotice.current?.id ?? '');
	const noticeLine = statusLine(
		() => noticeEvent,
		() => noticeSays
	);
	// What a screen says for itself (T-16's outage, #4838), the same way.
	const screenLine = statusLine(
		() => screenSays.current?.event ?? '',
		() => screenSays.current?.text ?? ''
	);
	$effect(() => {
		if (!tv) return;
		const ends = [...tv.notices.map((n) => Date.parse(n.expiresAt)), back?.until ?? 0, failHold.window?.until ?? 0];
		const next = Math.min(...ends.filter((e) => e > clock));
		if (Number.isFinite(next)) return tvClock.hold(next - serverClock.now(), () => (clock = serverClock.now()));
	});

	// SHARED §9 (#3857): between screens the old scene powers down (240 ms), then the new one flickers on (1.2 s);
	// reduced motion swaps. The old one keeps the snapshot and band it had while it goes, so nothing in it moves, and
	// the band's inset lands with the new scene (no layout shift). T-07 comes and goes at once (it flickers itself).
	let shown = $state<typeof screen>(null);
	// The scene's two attributes (see the CSS): `out` stays once set, and `entering`, after it in the cascade, wins
	// until the next change drops it, so the power-down runs again.
	let out = $state(false);
	let entering = $state(false);
	// T-06's space under a band follows the band, except while a scene powers down: then it lands or goes with the
	// new scene, so the one going never moves.
	// ENC-NGTV-004: Singing and Between (#6052) wear the one header, which says the band's Couldn't play, Paused or
	// Skipped in its left slot (`liveStates`); there only Back online is still a plate. Every other screen keeps T-06's
	// band (`bandShown`).
	const shownBand = $derived(bandShown(band, screen));
	let tick = $state(Date.now());
	$effect(() => {
		if (offlineMs <= 0) return;
		// The Retrying in Ns count steps once a second on the page's one clock (TV-29).
		let stop = () => {};
		const step = () => ((tick = Date.now()), (stop = tvClock.hold(1000, step)));
		step();
		return () => stop();
	});
	const headerStates = $derived(
		tv
			? liveStates({
					band,
					offline: offlineMs > 0,
					retryAt: link.retryAt,
					now: tick,
					lastCall: tv.room.lastCall,
					left: lineTotal(tv.line)
				})
			: []
	);
	let bandSpace = $state(false);
	/** How late a scene's CSS animation may start after its attribute is set, ms (BottomBand's brighten slack). */
	const SCENE_SLACK_MS = 300;
	const swap = new OneShot();
	// The lead-in's hand-over is on the song's clock, so T-04 arrives at once, with no power-down gap (DL-OWN-22).
	const instant = (from: typeof screen, to: typeof screen) =>
		!from ||
		!to ||
		reduced.current ||
		from === 'T-07' ||
		to === 'T-07' ||
		(from === 'T-03' && to === 'T-04' && leadOver);
	// The screen on show: the new one at once when the change is a swap, so no frame shows the old one or none.
	const display = $derived(instant(shown, screen) ? screen : shown);
	/** #6072: T-03 is up as the splash, which holds the room's notices (the fade above). */
	const splashing = $derived(display === 'T-03' && !!tv && splashes(introView(tv)));
	const leaving = $derived(display !== screen);
	// What the screen on show last had, so the one going keeps its own snapshot (T-04 never sees the next turn) and
	// band. Raw, read only while one goes; kept only while motion is allowed.
	let settled = $state.raw<{ tv: TvSnapshot | null; band: typeof band }>({ tv: null, band: null });
	$effect.pre(() => {
		// The store's copy of the last write (`held`), not one made here: a deep copy per update was ~5 ms at 6x (#4222).
		const held = store.held;
		if (held && !reduced.current && !leaving) settled = { tv: held, band: shownBand };
	});
	// The band drawn: the one going keeps its own while it powers down, so a new band never sits over T-05's error or a
	// T-04 going (R4C-12, #5261); the new one lands with the new scene.
	const plate = $derived(leaving ? settled.band : shownBand);
	// The status line's words (#4756): each new band event is cleared and then said on the next frame, so a second
	// band with the same sentence (a second skip by Sam) is read again. A rename while one is up changes its words
	// in place, as the plate's chip does. Where the header says the band instead (T-02, T-04), the line still reads it.
	const said = $derived(leaving ? plate : band);
	const bandSays = $derived(said ? bandText(said) : '');
	const bandEvent = $derived(plate ? `${plate.kind}:${plate.at ?? ''}:${plate.by?.id ?? ''}` : '');
	const saidEvent = $derived(said ? `${said.kind}:${said.at ?? ''}:${said.by?.id ?? ''}` : '');
	const bandLine = statusLine(
		() => saidEvent,
		() => bandSays
	);
	$effect(() => {
		const to = screen;
		const from = untrack(() => shown);
		// Back before the swap (A, B, A): the scene that was going comes back on, never left powered down.
		if (to === from) {
			if (untrack(() => out && !entering)) {
				if (to === 'T-04') flourish.take(durations['flicker-tv'] + SCENE_SLACK_MS);
				entering = true;
			}
			return;
		}
		if (instant(from, to)) {
			[shown, out, entering, bandSpace] = [to, false, false, untrack(() => !!shownBand)];
			return;
		}
		// TVS-28b: T-04 is at its 4 layers, so a change into or out of it makes the scene's power-down and flicker-on
		// its one flourish, as Get ready's brighten: a cheer in flight gives way, and the ring's own flicker (#4132)
		// doesn't start beside it. The other screens have room for the scene's layer. Taken again at the swap, so a late
		// timer or a slow first paint never frees it before the flicker ends.
		if (from === 'T-04' || to === 'T-04') flourish.take(durations['power-down'] + SCENE_SLACK_MS);
		[out, entering] = [true, false];
		swap.set(durations['power-down'], () => {
			if (screen === 'T-04') flourish.take(durations['flicker-tv'] + SCENE_SLACK_MS);
			[shown, entering, bandSpace] = [screen, true, !!shownBand];
		});
		return () => swap.clear();
	});
	$effect(() => {
		if (!leaving) bandSpace = !!shownBand;
	});
	const view = $derived(leaving ? (settled.tv ?? tv) : tv);

	// TVS-30: the one focus rule, on the scene, following whichever screen is up.
	let scene = $state<HTMLElement | null>(null);
	$effect(() => {
		if (!scene) return;
		return mountFocus(document, scene, () => focusPlanOf(display));
	});

	// TV-35: the page's one AudioContext, made on first use. T-08 plays the test tone through it on entry, and again
	// for a second test while it shows (`tv:chime`); the ring pulses while it plays. The server hears how it went.
	let tone = $state(false);
	const toneEnd = new OneShot();
	async function ring(): Promise<void> {
		// The tone comes with T-08's chunk; until it's in, T-02 stands in for T-08 and nothing rings.
		if (!(await loadScreens()) || !screens.in) return;
		const sec = await screens.in.playTestTone(audioClock.context());
		client?.send({ type: 'tv:audio', blocked: sec === null });
		// #4950: the page's own sound is blocked too, so T-07's press (`onunlock`) changes it and says so.
		if (sec === null) return void (audio = 'blocked');
		tone = true;
		toneEnd.set(sec * 1000, () => (tone = false));
	}
	// Rings once the chunk is in, so a chunk that lands late (or on `retryScreens`'s retry) still rings T-08's entry.
	$effect(() => {
		if (screen === 'T-08' && screens.in) untrack(() => void ring());
	});
	// T-04's player reports the playhead on this page's one socket (the server keeps only the seated TV's). A song's
	// `ended` or `failed` is said once, by its element, and stays pending until the room moves off its song: a socket
	// that drops with it down or in flight sends it again on the next open, or core would play the song again.
	// Core drops it if its entry has moved on since.
	let unsent: Unsent = null;
	const send = (frame: object) => {
		client?.send(frame);
		const f = frame as { status?: string; entryId?: string };
		if (f.status === 'ended' || f.status === 'failed') unsent = f;
	};
	// #6057: T-03 is no screen of its own. A singer's turn is the You're up splash (hero A, ENC-NGTV-003); a room song
	// and the night's last song keep T-03's column (`IntroColumn`). Both draw the snapshot on show, as every screen does.
	const intro = $derived(display === 'T-03' && view ? introView(view) : null);
	const introSinger = $derived(intro && view ? shownViews.person(view.now?.singer.singerId) : null);
	const introPartner = $derived(
		intro?.kind === 'duet' && view ? (shownViews.person(view.now?.partner?.singerId) ?? undefined) : undefined
	);
	// Its duties are neither's (`intro-duties.svelte.ts`): run here while T-03 is up, under this effect, which ends them
	// as it goes. Before the template's own effects, so the first frame has the count.
	let duties = $state.raw<IntroDuties | null>(null);
	const introUp = $derived(!!intro && !!screens.in);
	$effect.pre(() => {
		const run = screens.in?.introDuties;
		if (!introUp || !run) return;
		duties = untrack(() => run(() => ({ tv: view!, quiet: !main, send, nextUp: shownViews.nextUp })));
		return () => (duties = null);
	});
	$effect(() => {
		const on = tv?.now?.turnId;
		if (unsent && unsent.entryId !== on) unsent = null;
	});
	// D-48 (TV-66): while any extra is on, the one frame loop's ticks feed a 10 s window; a verdict turns the most
	// recently enabled extra off for this session, at once and quietly (no toast, band or notice), and tells the server.
	// Armed only online (a report needs the socket) and after SETTLE_MS: the page's own load, or an extra's module
	// loading and mounting, is not the extra's frame cost. Re-armed on every screen change too (#3555): a screen mounts
	// the extras it draws (T-04's canvas and media, a screen's glow flicker), so an extra on before the song would
	// otherwise be judged on the stage change's own frames and go off before it ever drew. And on an extra mounting again
	// on the same screen (`extraMounted`, #3579), as T-04's canvas does when a notice goes or the page is back in view.
	// A re-arm skips frames but keeps the window (#3594): cleared on each, a TV steadily under 55 fps would never fill
	// its 10 s while re-arms (every snapshot is one) come less than SETTLE_MS + 10 s apart.
	const frames = new FrameWindow();
	$effect(() => {
		const map = tv?.extras ?? {};
		void screen;
		void extraMounts();
		seeMap(map);
		if (!anyOn(map)) frames.clear();
		if (!anyOn(map) || link.connection !== 'online') return void sampleFrames(null);
		const take = armed(frames);
		sampleFrames((at, ms) => {
			if (!take(at, ms)) return;
			const b = blame(
				frames,
				untrack(() => tv?.extras ?? {})
			);
			if (!b) return;
			turnOff(b.key);
			send({ type: 'tv:extra-off', key: b.key, ...b.verdict });
		});
		return () => sampleFrames(null);
	});
	// T-13, T-14 and a quiet T-04: the main TV's last relayed clock. A fixture's `drift=<ms>` stands in for a main TV
	// that far behind the room.
	let lastClock: Relayed | null = null;
	let fixtureDrift: number | null = null;
	const relayed = (): Relayed | null =>
		fixtureDrift !== null && tv?.now
			? {
					clock: {
						entryId: tv.now.turnId,
						positionSec: playheadSec(tv.now, serverClock.now()) - fixtureDrift / 1000,
						serverAt: serverClock.core()
					},
					at: Date.now()
				}
			: lastClock;

	// #2204: the Android shell's debug build. Its snapshot loads on its own, so the base chunk carries none of it.
	let undebug: (() => void) | undefined;
	function startDebug(): void {
		if (!tvDebug()) return;
		// shortcut: `data-motion` reaches what reads `motion.reduced` (the cheers, every `motion.ms`), not the TV's CSS
		// `@media (prefers-reduced-motion)` blocks nor the few direct MediaQuery reads; fold those into the helper if
		// the shell's A/B needs them.
		if (tvHints().reduceMotion) document.documentElement.dataset.motion = 'reduce';
		void import('./extras/debug-snapshot/snapshot').then((m) => {
			if (!client) return; // unmounted before it came in
			undebug = m.installDebug(() => ({ screen, nowState: tv?.now?.state ?? null, uiHz }));
		});
	}

	onMount(() => {
		shell = tvEnv().shell;
		startDebug();
		held =
			typeof __ENCORE_TV_FIXTURES__ !== 'undefined' &&
			__ENCORE_TV_FIXTURES__ &&
			new URLSearchParams(location.search).getAll('state').some((s) => s.split(',').includes('T-07'));
		if (held) audio = 'blocked';
		if (typeof AudioWorkletNode === 'undefined') canKey = false;
		const fixtures = typeof __ENCORE_TV_FIXTURES__ !== 'undefined' && __ENCORE_TV_FIXTURES__;
		if (fixtures) {
			const d = Number(new URLSearchParams(location.search).get('drift'));
			fixtureDrift = Number.isFinite(d) && d !== 0 ? d : null;
		}
		const socket = openTvSocket({
			store,
			uiHz,
			// GAPS G-11: a fixture build's `?offline=1` holds the link offline, as the phone's does, so T-16 (and T-04's
			// Reconnecting...) load by URL (#5270).
			holdOffline: fixtures && new URLSearchParams(location.search).get('offline') === '1',
			onBuild: (build) => (newBuild = build !== version),
			// #4629: the song on stage is tried again, and a `failed` for it dropped, before anything is re-sent.
			onOpen: () =>
				void (unsent = reopen(unsent, tv?.now?.turnId, { relink: () => screens.stage?.relinkStageAudio(), send })),
			onChime: () => {
				if (screen === 'T-08') void ring();
			},
			onClock: (r) => (lastClock = r)
		});
		client = socket.client;
		const cancelPrefetch = prefetchScreens(PREFETCH_MS);
		return () => {
			cancelPrefetch();
			toneEnd.clear();
			undebug?.();
			socket.close();
			client = undefined;
		};
	});
</script>

{#if tv}
	<!-- SHARED §2 (TVS-05): the backdrop, then the one scene inside the safe frame. -->
	<div
		class="frame"
		data-tv-root
		data-phase={tv.room.phase}
		data-dim-late={tv.room.settings.tvDimLate ? undefined : 'off'}
	>
		<!-- T-06's words, the room notice's (TVS-17) and a screen's own (T-16), mounted all along so only the text changes (#4756, #4835): a
		  region mounted with its words isn't reliably read. First in the frame, so they paint under everything and no
		  running layer promotes them (T-04 §8). -->
		<p class="vh" role="status" data-region="band-status">{bandLine.text}</p>
		<p class="vh" role="status" data-region="notice-status">{noticeLine.text}</p>
		<p class="vh" role="status" data-region="screen-status">{screenLine.text}</p>
		<!-- D-44 `tvBehind: 'beat'`: the song's colours over the night's while it is on stage (`songWash`). -->
		<div
			class="backdrop"
			aria-hidden="true"
			data-behind={tv.room.settings.tvBehind}
			data-phase-layer={PhaseCrossfade ? (heldPhase ?? tv.room.phase) : undefined}
			style:background-color={heldPhase ? `var(--enc-phase-${heldPhase}-bg)` : undefined}
			style:--enc-tv-glow-room-pos={heldPhase ? `var(--enc-tv-glow-room-${heldPhase}-pos)` : undefined}
			style:--enc-tv-glow-room-size={heldPhase ? `var(--enc-tv-glow-room-${heldPhase}-size)` : undefined}
			style:background-image={wash}
			style:background-position={wash ? '0 0' : undefined}
			style:background-size={wash ? 'auto' : undefined}
		></div>
		<!-- TV-52: with `phase-crossfade` on, the new phase's layer fades in over the backdrop, under the scene. -->
		{#if PhaseCrossfade}<PhaseCrossfade phase={tv.room.phase} bind:held={heldPhase} />{/if}
		<main
			bind:this={scene}
			class="scene"
			data-band={plate?.kind}
			data-band-space={bandSpace ? '' : undefined}
			data-screen={display}
			data-scene={view?.scene}
			data-power-down={out ? '' : undefined}
			data-entering={entering ? '' : undefined}
			data-shell={shell}
			data-connection={link.connection}
		>
			{#if display === 'T-01'}
				<T01Attract tv={view!} />
			{:else if display === 'T-02' || !isIn(display)}
				<!-- #3799: Between also stands in for a lazy screen (`screens-load.svelte.ts`) until its chunk is in. -->
				<T02Between tv={view!} states={headerStates} />
			{:else if display === 'T-16'}
				{#if screens.in}<screens.in.T16Offline tv={view!} />{/if}
			{:else if display === 'T-15'}
				{#if screens.in}<screens.in.T15ShutOut tv={view!} />{/if}
			{:else if display === 'T-03'}
				{#if screens.in && intro}
					{#if splashes(intro) && introSinger && intro.song}
						<div class="flooded" data-tv-ng="splash">
							<screens.in.TvSplash
								who={introSinger}
								partner={introPartner}
								song={intro.song}
								left={duties?.leadIn ? 0 : (duties?.left ?? 0)}
								beatMs={beatMsOf(view!.now?.beat?.bpm) ?? undefined}
							/>
						</div>
					{:else}
						<screens.in.IntroColumn tv={view!} left={duties?.left ?? 0} leadIn={duties?.leadIn ?? false} />
					{/if}
				{/if}
			{:else if display === 'T-05'}
				{#if screens.in}<screens.in.T05Making tv={view!} />{/if}
			{:else if display === 'T-08'}
				{#if screens.in}<screens.in.T08Test tv={view!} tone={tone} />{/if}
			{:else if display === 'T-12'}
				{#if screens.in}<screens.in.T12Finale tv={view!} />{/if}
			{:else if display === 'T-13'}
				{#if screens.in}<screens.in.T13Board tv={view!} relayed={relayed} />{/if}
			{:else if display === 'T-14'}
				{#if screens.in}<screens.in.T14Words tv={view!} relayed={relayed} send={send} />{/if}
			{:else if display === 'T-04'}
				<!-- Never keyed on `main`: a copy made the room's TV takes the player in place, so its lyrics stay up (#989). -->
				{#if screens.stage}
					<screens.stage.T04Stage
						tv={view!}
						send={send}
						onstop={(id) => (endedTurn = id)}
						quiet={!main}
						relayed={relayed}
						reconnecting={offlineMs > OFFLINE_SCREEN_MS}
						states={headerStates}
						onslow={(on) => (stalled = on)}
					/>
				{/if}
			{:else if display === 'T-07'}
				<T07TapForSound onunlock={onunlock} />
			{:else}
				<!-- shortcut: each other T- screen mounts here, chosen by `screen`, as its task lands (ENC-TVL/TVS/TVR/TVC). -->
				<p class="code" data-tv-code={view!.room.code}>{view!.room.code}</p>
			{/if}
		</main>
		<!-- Over the scene, so nothing paints above the one fading layer and none is promoted with it (TV-71). -->
		{#if !PhaseCrossfade}<PhaseVeil phase={tv.room.phase} />{/if}
		<!-- T-06: the band across the top; a new one fades in again. Its words are read from the status line above. -->
		{#if plate}
			<!-- Keyed on the event, so a second skip by the same person inside the 5 s fades in again too. -->
			{#key bandEvent}<NoticeBand band={plate} />{/key}
		{/if}
		<!-- shortcut: the cheer lane (T-04) and host chip (§7) slots come with their tasks. -->
	</div>
{/if}

<style>
	/* T-03's You're up splash fills the whole screen, past the safe frame (tv.md §4 You're up); its type stays inside
	   the frame. */
	.flooded {
		position: absolute;
		inset: calc(-1 * var(--enc-size-tv-safe-y)) calc(-1 * var(--enc-size-tv-safe-x));
	}
	.vh {
		position: absolute;
		inline-size: 1px;
		block-size: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	/* 04 TV-02: 1rem is 16 px at 960 × 540 and every length is rem, so the layout is real CSS px with no stage scale
	   (TV-01). Only while the new TV is on the page. */
	:global(html:has([data-tv-root])) {
		font-size: min(calc(100vw / 60), calc(100vh / 33.75));
		overscroll-behavior: none;
		/* The root is absolute, so the page must never get a scroll range to move it in. */
		overflow: hidden;
	}
	/* SvelteKit's live announcer comes after the frame; painted after a running wipe it would be promoted for
	   overlap (T-04 §8, ≤ 4 layers), so it paints under the frame. It is screen-reader text only. */
	:global(html:has([data-tv-root]) #svelte-announcer) {
		z-index: -1;
	}
	.frame {
		position: absolute;
		inset: 0;
		overflow: hidden;
		color: var(--enc-color-text-primary);
		font-size: var(--enc-font-size-tv960-body);
	}
	/* D-44 `tvDimLate` off (C-05's "Dim at late night"): late night keeps its colours but not its dim. Its glow
	   strength, hum, room spill and back wall are peak's, so nothing turns softer or slower. Set on the late tokens
	   themselves, so PhaseVeil's fade out of late night (`--enc-phase-late-bg`) agrees. On (the default), the late-night
	   tokens apply as they are. A variable flip, applied at once: no reload, no animation. */
	.frame[data-dim-late='off'] {
		--enc-phase-late-glow-strength: var(--enc-phase-peak-glow-strength);
		--enc-phase-late-hum: var(--enc-phase-peak-hum);
		--enc-phase-late-room-glow: var(--enc-phase-peak-room-glow);
		--enc-phase-late-bg: var(--enc-phase-peak-bg);
		--enc-tv-glow-room-late-pos: var(--enc-tv-glow-room-peak-pos);
		--enc-tv-glow-room-late-size: var(--enc-tv-glow-room-peak-size);
	}
	/* TVS-07: opaque, the root's own background, never a promoted layer: the phase's solid colour under its room glow,
	   one stretched cell of the glow atlas (TV-72; glow/atlas.css). Beat mode's wash takes the image's place. */
	.backdrop {
		position: absolute;
		inset: 0;
		background-color: var(--enc-phase-bg);
		background-image: url('/tv/glow/atlas.webp');
		background-repeat: no-repeat;
		background-position: var(--enc-tv-glow-room-pos);
		background-size: var(--enc-tv-glow-room-size);
	}
	/* TV-05: every text box and control inside 48 / 27 px of the edge; backgrounds may bleed. */
	.scene {
		position: absolute;
		inset: var(--enc-size-tv-safe-y) var(--enc-size-tv-safe-x);
	}
	/* T-06 §3: while a band is up the scene starts 12 below it (y 87), one write per band; the screens refit to what
	   is left. No transition: it moves at once, and the space stays until the next screen (`bandSpace`, #3857). */
	.scene[data-band-space] {
		inset-block-start: calc(var(--enc-size-tv-safe-y) + 3.75rem);
	}
	/* SHARED §9, the prototype's powerDown and flickerOn (tv.css): opacity and transform only, on the one scene. */
	@media (prefers-reduced-motion: no-preference) {
		.scene[data-power-down] {
			animation: power-down var(--enc-motion-duration-power-down) var(--enc-motion-easing-in) backwards;
		}
		/* The power-down's end held by the rule, not a fill; `entering` lifts it as the next scene flickers on. */
		.scene[data-power-down]:not([data-entering]) {
			opacity: 0;
			transform: scaleY(0.94);
		}
		/* Not filled forwards: its end is the scene's own opacity, and a held fill keeps the scene its own layer after it,
		   beside the screen's flourish (TVS-28b). */
		.scene[data-entering] {
			animation: enc-flicker-on var(--enc-motion-duration-flicker-tv) steps(1, end) backwards;
		}
	}
	@keyframes power-down {
		from {
			opacity: 1;
			transform: none;
		}
		to {
			opacity: 0;
			transform: scaleY(0.94);
		}
	}
	/* TV-39: the rice ring, in rem on purpose so it scales with the root (about 3 px at 960 × 540, 6 px at 1080p) and
	   stays visible from the sofa (DL-BLD-70). Only .frame clips, and the safe frame keeps it well clear. */
	.scene :global(:focus-visible) {
		outline: 0.1875rem solid var(--enc-color-accent-focus-tv);
		outline-offset: 0.1875rem;
	}
	.code {
		margin: 0;
		font-size: var(--enc-font-size-tv960-secondary);
	}
</style>
