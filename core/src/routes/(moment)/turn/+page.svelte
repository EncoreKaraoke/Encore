<!-- /turn (G-24 §1.2): one route for the turn screens; which shows is state, never the URL (01 §6.3), from
  `resolveTurnScreen`. You're up (and its partner-not-ready form) and Singing are G-24's own; Start, or the room's
  count reaching 0, sends `play.resume` once, and the screen changes on the server's `playback` delta. End song asks
  first (no history entry, AR-34); Report a lyrics problem is a shallow sheet over `/turn`. When your song leaves the
  stage while this page watches, the after-song shows (§7.4): page memory only, so Back, Forward or a reload never
  reopens it. Waiting (G-22) shows your place and the songs before yours; out of the line, Get back in line. On deck
  (G-23) sets the key, the guide and I'm ready on your next turn. Song didn't play (G-25) keeps your spot: sing
  another of yours instead, pick one on Discover, or try it once more.
  The stand-in below is left for a state none of them covers yet (DL-BLD-58). -->
<script module lang="ts">
	// vite.config.ts `define`: true in dev and fixture builds only.
	declare const __ENCORE_FIXTURES__: boolean | undefined;
</script>

<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { onMount, untrack } from 'svelte';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { Button } from '$lib/components/ui/button';
	import { dismissInfo, toast } from '$lib/components/enc/toast/toast';
	import Confirm from '$lib/components/enc/sheet/Confirm.svelte';
	import Skip from '$lib/components/enc/icons/Skip.svelte';
	import {
		closeOverlay,
		closeSinging,
		dropSheet,
		finishMoment,
		openReportHere,
		openSheet
	} from '$lib/client/shell/history.svelte';
	import { layout } from '$lib/client/layout.svelte';
	import { lockViewOf } from '$lib/client/host/lock';
	import { setGuide, setKey } from '$lib/client/turn/sound';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import { COALESCE_MS, ops } from '$lib/client/shell/session';
	import YoureUp from '$lib/client/turn/YoureUp.svelte';
	import Singing from '$lib/client/turn/Singing.svelte';
	import AfterSong from '$lib/client/turn/AfterSong.svelte';
	import Waiting, { type BeforeRow } from '$lib/client/turn/Waiting.svelte';
	import { waitingOf } from '$lib/client/turn/waiting';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';
	import SkeletonRows from '$lib/components/enc/loading/SkeletonRows.svelte';
	import { useDelayed } from '$lib/components/enc/loading/useDelayed.svelte';
	import Deck from '$lib/client/turn/Deck.svelte';
	import PartyNowBar from '$lib/client/nowbar/PartyNowBar.svelte';
	import { deckPrefsOf, deckWhen } from '$lib/client/turn/deck';
	import { startSwap, startTurnSwap } from '$lib/client/songs/swap.svelte';
	import Failed from '$lib/client/turn/Failed.svelte';
	import { failedTurnOf, nextReadyOf, singInstead } from '$lib/client/turn/failed';
	import type { Turn } from '$lib/contract/state';
	import type { ErrorCode } from '$lib/contract/errors';
	import { isOut, mineIdsOf, nobodyBehindCopy, someoneBehind, everyoneIdsOf } from '$lib/client/drawer/line';
	import { countdownFor } from '$lib/client/turn/countdown';
	import { connectionBanner } from '$lib/client/state/useConnectionBanner.svelte';
	import { cantTurnOf, leadInLeft, otherSinger, resolveTurnScreen } from '$lib/client/turn/turnState';
	import { remake } from '$lib/client/song/remake';
	import { afterView, nextTurnOf, watchSong, type AfterSong as AfterMemo, type Sung } from '$lib/client/turn/afterSong';

	// #5150: the turn takes the phone over; a word left from the page before (a duet's "You're singing…") goes.
	onMount(dismissInfo);

	// §7.4: the after-song memo, and what this page last saw of your song while it played.
	let after = $state<AfterMemo | null>(null);
	let sung: Sung | null = null;
	let endedMine: string | null = null;

	// G-24 lead-in (DL-OWN-22, 03 D-37 Intro timing): the song plays its lead-in, so You're up counts to its first sung
	// line on the song clock (never this phone's mount) and turns to Singing 2 s before it, with the TV.
	let leadTick = $state(0);
	const leadIn = $derived.by(() => {
		void leadTick;
		return leadInLeft(party.now, party.serverNow());
	});
	$effect(() => {
		if (leadIn === null) return;
		const id = setInterval(() => leadTick++, 100);
		return () => clearInterval(id);
	});
	const resolved = $derived(
		resolveTurnScreen({
			me: party.me?.singerId,
			now: party.now,
			turns: party.turns,
			lineOrder: party.lineOrder,
			people: party.people,
			nextUp: party.nextUp,
			myTurns: party.myTurns,
			afterSong: !!after
		})
	);
	const screen = $derived(resolved === 'singing' && leadIn !== null ? 'up' : resolved);
	const up = $derived(screen === 'up' || screen === 'partner');
	// G-18 R10: Waiting and On deck have the Now bar and the tabs; the rest of the turn is full screen. Singing too: its
	// pill would repeat the tag, the song and the time (less text).
	const docked = $derived(screen === 'deck' || screen === 'waiting' || screen === 'none');
	// G-23 (R5-29, #5170): On deck's `<title>` is its own; the rest of /turn keeps the route's.
	$effect(() => {
		layout.screenTitle = screen === 'deck' ? t.turn.deck.label : null;
		return () => (layout.screenTitle = null);
	});
	// Wide, the side panel beside the bar (TurnSidePanel), loaded the first time it's wanted.
	const wide = $derived(layout.size === 'wide');
	const turnPanel = lazySheet('panel', () => import('$lib/client/drawer/TurnSidePanel.svelte'));
	$effect(() => {
		if (docked && wide) void turnPanel.load();
	});
	const sided = $derived(wide && layout.panelOpen && !!turnPanel.component);
	const now = $derived(party.now);
	const singer = $derived(now ? party.personView(now.singer.singerId) : null);
	const partner = $derived(now?.partner ? party.personView(now.partner.singerId) : null);
	// You're up names this phone first (G-24 `turn.up.titleDuet`): on the partner's phone the two swap.
	const asPartner = $derived(!!partner && now?.partner?.singerId === party.me?.singerId);
	// Singing and Song didn't play name the other singer as the mate, on either phone (#4971).
	const mate = $derived(otherSinger(singer, partner, party.me?.singerId));
	// The partner's Restart is the room's (DL-OWN-11, #5337): off under a `playback` lock, as the drawer's (`cap`).
	const restartLock = $derived.by(() => {
		if (!asPartner || party.me?.capabilities?.playback !== 'locked') return null;
		const by = lockViewOf(party.room?.host ?? null, (id) => party.personView(id), party.serverNow())?.by.firstName;
		return by ? t.errors.locked(by) : t.room.playback.lockedAriaNoHost(t.room.playback.restart);
	});
	const song = $derived(now ? party.songView(now.songId) : null);
	// #5348: S-01's own state, after its 3 s, as the Now bar reads it: a redial the page asked for (back to the front)
	// neither dims Start nor sets the count back to 3. A tap inside the 3 s gets the queue's toast.
	const offline = $derived(connectionBanner.showFor === 'offline');

	// §7.2: the room's count (D-43, 5 s unless set), kept per turn; it holds offline, hidden, or while asking.
	const autoStartSec = $derived(party.room?.settings?.autoStartSec ?? 5);
	// On the lead-in path the song already plays: there is no count and nothing to send.
	const count = $derived(up && now && leadIn === null ? countdownFor(now.turnId, autoStartSec) : null);
	let left = $state<number | null>(null);
	let starting = $state(false);
	/** Bumped when the count resets on reconnect: the tick starts its second over (AR-25), `starting` is kept. */
	let second = $state(0);
	// #5139 (§1.3): the count is the server's, from its `introUntil`: back on the page after Back or a hidden tab, it
	// shows what the server has left, not where the phone stopped. Not while the partner plate holds it.
	const catchUp = (c: NonNullable<typeof count>) => {
		const until = now?.introUntil;
		if (until && screen !== 'partner') c.catchUp(Math.ceil((Date.parse(until) - party.serverNow()) / 1000));
	};
	$effect(() => {
		if (count) untrack(() => catchUp(count));
		left = count?.left ?? null;
		starting = false;
	});
	$effect(() => {
		const c = count;
		void second;
		if (!c) return;
		const id = setInterval(() => {
			const due = c.step({ offline, other: screen === 'partner' || document.hidden });
			catchUp(c);
			left = c.left;
			if (due) start(true);
		}, 1_000);
		return () => clearInterval(id);
	});
	$effect(() => {
		if (!count) return;
		if (count.connection(offline)) untrack(() => second++);
		left = count.left;
	});

	/** §6: Start, by tap or at 0. Not optimistic: Singing comes with the `playback` delta, and a refusal (its toast is
	 *  the queue's) gives the button back, so it can be tapped again. */
	// §5, §11 (#5135): a `stale` refusal means the song already started (the other phone's Start, or the server's own)
	// or moved on; the screen underneath already shows it, so no toast.
	const quietStale = (code: ErrorCode) => (code === 'stale' ? null : undefined);
	function start(auto = false): void {
		// The count's own Start, with the socket not back yet, sends nothing and says nothing: core starts the song at its
		// `introUntil` itself.
		if (starting || offline || (auto && party.connection !== 'online')) return;
		starting = true;
		const sent = ops()?.run(
			{ op: 'play.resume' },
			{ refusalCopy: quietStale, onSettled: (ok) => void (ok || (starting = false)) }
		);
		if (!sent) starting = false;
	}
	function solo(): void {
		if (now) ops()?.run({ op: 'duet.leave', turnId: now.turnId });
	}
	/** §6: Move us later is not optimistic either: the toast and home come with the ack. A refusal (`stale`: nobody
	 *  waits behind) keeps the plate, with the queue's own toast. */
	let moving = false;
	function later(): void {
		if (!now || moving) return;
		moving = true;
		const sent = ops()?.run(
			{ op: 'line.let-others-first', turnId: now.turnId },
			{
				onSettled: (ok) => {
					moving = false;
					if (!ok) return;
					toast.info(t.toast.duetLater);
					void goto(resolve('/'), { replaceState: true });
				}
			}
		);
		if (!sent) moving = false;
	}

	// §3.3 Singing: who paused it, End song's confirm, Restart, and the report sheet over /turn.
	const pausedBy = $derived(now?.state === 'paused' && now.pausedBy ? party.personView(now.pausedBy.singerId) : null);
	let endOpen = $state(false);
	async function endMine(): Promise<void> {
		endOpen = false;
		if (!now) return;
		// The after-song says "ended early" (§5); the `playback` delta may come before the ack, so it's marked on send.
		const id = (endedMine = now.turnId);
		ops()?.run(
			{ op: 'play.end-mine', turnId: id },
			{ refusalCopy: quietStale, onSettled: (ok) => void (ok || endedMine !== id || (endedMine = null)) }
		);
	}

	$effect(() => {
		const seen = watchSong(
			sung,
			{ singing: screen === 'singing', now, title: song?.title ?? '', cheers: party.cheers },
			endedMine
		);
		sung = seen.sung;
		if (seen.after) after = seen.after;
		// Your next song on stage closes the old one's after-song.
		else if (screen === 'up' || screen === 'partner' || screen === 'singing') after = null;
	});
	// D-32 `?state=singing,confirm-endsong` (#2840): a fixture build's cold load opens End song's confirm over Singing.
	let fixtureConfirm =
		typeof __ENCORE_FIXTURES__ !== 'undefined' &&
		__ENCORE_FIXTURES__ &&
		(page.url.searchParams.get('state') ?? '').split(',').includes('confirm-endsong');
	$effect(() => {
		if (!fixtureConfirm || screen !== 'singing') return;
		fixtureConfirm = false;
		endOpen = true;
	});
	// D-32 `?state=after-song` (01 §7.1): a fixture build's cold load opens it on your newest song tonight.
	let fixtureAfter =
		typeof __ENCORE_FIXTURES__ !== 'undefined' &&
		__ENCORE_FIXTURES__ &&
		/^after-song/.test(page.url.searchParams.get('state') ?? '');
	$effect(() => {
		const last = party.me?.tonight[0];
		if (!fixtureAfter || !last) return;
		fixtureAfter = false;
		const { people, cheering } = party.cheers;
		after = {
			turnId: '',
			songId: last.songId,
			title: last.song.title,
			people,
			names: cheering.slice(0, 2),
			early: false
		};
	});
	const shown = $derived(after ? afterView(after, party.me?.tonight) : null);
	const nextMine = $derived.by(() => {
		const n = nextTurnOf(party.lineOrder, party.turns);
		const s = n && party.songView(n.songId);
		return n && s ? { song: s, place: n.place } : null;
	});
	const me = $derived(party.me ? party.personView(party.me.singerId) : null);
	/** §6: leaving the after-song never comes back to it (replace). */
	const leaveAfter = (path: '/' | '/line'): void => void finishMoment(resolve(path));
	function restart(): void {
		// The toast is the ack's, as the drawer's: a refusal shows only the queue's own.
		ops()?.run({ op: 'play.restart' }, { message: t.toast.restarted(song?.title ?? ''), refusalCopy: quietStale });
	}
	// G-26: Key and guide, a shallow sheet over Singing (its module loads on open, AR-08). Leaving Singing empties its
	// entry, so Back or Forward never reopens it after the song.
	const soundSheet = lazySheet('sound', () => import('$lib/client/turn/SoundSheet.svelte'));
	const soundOpen = $derived(page.state.sheet === 'sound' && screen === 'singing');
	$effect(() => {
		if (soundOpen) void soundSheet.load();
		else if (page.state.sheet === 'sound') dropSheet();
	});
	const runOp: Parameters<typeof setGuide>[2] = (op, o) => ops()?.run(op, o);

	// G-22 Waiting: your first turn in the line, the turns before it (the song on stage first), and out of the line.
	const wait = $derived(screen === 'waiting' ? waitingOf(party.lineOrder, party.turns) : null);
	const waitTurn = $derived(wait ? party.turnView(wait.turnId) : null);
	const waitMate = $derived.by(() => {
		const tv = waitTurn;
		if (!tv) return null;
		// The other singer of a duet, from where this phone stands.
		return tv.singer.id === party.me?.singerId ? tv.partner : tv.singer;
	});
	const beforeRows = $derived.by((): BeforeRow[] => {
		if (!wait) return [];
		const rows: BeforeRow[] = [];
		const n = party.now;
		const nowSinger = n && party.personView(n.singer.singerId);
		const nowSong = n && party.songView(n.songId);
		if (n && nowSinger && nowSong) {
			const p = n.partner ? party.personView(n.partner.singerId) : null;
			rows.push({ id: n.turnId, place: null, title: nowSong.title, singer: nowSinger, partner: p, mine: false });
		}
		for (const b of wait.before) {
			const tv = party.turnView(b.id);
			if (tv)
				rows.push({
					id: b.id,
					place: b.place,
					title: tv.song.title,
					singer: tv.singer,
					partner: tv.partner,
					mine: tv.mine
				});
		}
		return rows;
	});
	const waitMode = $derived<'waiting' | 'out' | 'none'>(
		wait ? 'waiting' : isOut(mineIdsOf(party.lineOrder, party.turns), party.turns) ? 'out' : 'none'
	);
	let waitPending = $state(false);
	/** §6: behind the next turn that can play, the server judging which (G-21); with nobody behind it says so and
	 *  sends nothing. Not optimistic: the toast reads your new place once it lands, with Undo from the ack. */
	function waitLater(id: string | undefined): void {
		if (!id || waitPending) return;
		if (!someoneBehind(everyoneIdsOf(party.lineOrder, party.turns), party.turns, id))
			return void toast.info(t.toast.mineLaterNobody);
		const before = party.turns.get(id)?.place ?? null;
		waitPending = true;
		const sent = ops()?.run(
			{ op: 'line.let-others-first', turnId: id },
			{
				message: () => {
					const place = party.turns.get(id)?.place ?? null;
					return place === before || place === null ? t.toast.mineLaterNobody : t.toast.mineLater(place);
				},
				refusalCopy: nobodyBehindCopy,
				onSettled: () => void (waitPending = false)
			}
		);
		if (!sent) waitPending = false;
	}
	/** #5339: a joined partner's way out of the duet, where the singer's card has Leave the line (03 D-07). */
	function dropOut(): void {
		if (deckId) ops()?.run({ op: 'duet.leave', turnId: deckId });
	}
	function stepIn(): void {
		ops()?.run(
			{ op: 'line.step-in' },
			{ message: () => t.toast.mineBack(party.turns.get(party.myTurns[0] ?? '')?.place ?? 1) }
		);
	}

	// G-23 On deck: your next turn (the TV's Up next), with its key, guide and I'm ready set here.
	const deckId = $derived(screen === 'deck' ? party.nextUp?.turnId : undefined);
	const deckTurn = $derived(deckId ? party.turns.get(deckId) : undefined);
	const deckView = $derived(deckId ? party.turnView(deckId) : null);
	/** This phone is the deck turn's joined partner, not its singer (D-07). */
	const deckPartner = $derived(
		deckTurn?.duet?.state === 'joined' && !!deckView && deckView.singer.id !== party.me?.singerId
	);
	// #5137: no room until the first snapshot; S-04's skeleton after 300 ms, never under it.
	const coldShown = useDelayed(() => !party.room);
	const deckMate = $derived.by(() => {
		const tv = deckView;
		if (!tv || deckTurn?.duet?.state !== 'joined') return null;
		return tv.singer.id === party.me?.singerId ? tv.partner : tv.singer;
	});
	const stage = $derived.by(() => {
		const n = party.now;
		const s = n && party.personView(n.singer.singerId);
		const title = n ? party.songView(n.songId)?.title : undefined;
		return s && title ? { singer: s.firstName, title } : null;
	});
	const deckWhenLine = $derived(deckWhen(stage, deckTurn?.etaMin ?? null));
	/** Applies `patch` to the deck turn at once; the rollback puts it back (AR-22). */
	const patchDeck = (patch: Partial<Turn>) => () => (deckId ? party.patchTurn(deckId, patch) : () => {});
	/** §6: key and guide go together in `turn.prefs` (D-04), shown at once. */
	// Your latest step, shown until its own delta is in: the delta for the step before it can still sit in the
	// coalescing window and would step the readout back under your thumb (FRONTEND.md: an optimistic value may not move).
	type DeckPrefs = { keyShift: number; guideLevel: number; guidePreset: number | null };
	let prefsTap = $state<(DeckPrefs & { id: string; n: number }) | null>(null);
	let prefsN = 0;
	const deckPrefs = $derived<DeckPrefs>(
		prefsTap && prefsTap.id === deckId
			? prefsTap
			: {
					keyShift: deckTurn?.keyShift ?? 0,
					guideLevel: deckTurn?.guideLevel ?? 0,
					guidePreset: deckTurn?.guidePreset ?? null
				}
	);
	function setPrefs(change: Parameters<typeof deckPrefsOf>[1]): void {
		if (!deckId) return;
		const { keyShift, guideLevel: guidePreset } = deckPrefsOf(deckPrefs, change);
		// A key change leaves the guide as it plays: the room's default while the turn has no preset of its own.
		const shown = { keyShift, guideLevel: guidePreset ?? deckPrefs.guideLevel, guidePreset };
		const n = ++prefsN;
		const done = () => void (prefsTap?.n === n && (prefsTap = null));
		const sent = ops()?.run(
			{ op: 'turn.prefs', turnId: deckId, keyShift, guideLevel: guidePreset },
			{
				apply: patchDeck(shown),
				// Landed: its delta is in within one window. Refused: rolled back, so the store's value is the truth again.
				onSettled: (ok) => (ok ? setTimeout(done, COALESCE_MS) : done())
			}
		);
		if (sent) prefsTap = { id: deckId, ...shown, n };
	}
	// An op in flight when the socket drops never settles: the store's value, from the resync, is the truth again.
	$effect(() => {
		if (offline) prefsTap = null;
	});
	let readyPending = $state(false);
	function setReady(ready: boolean): void {
		if (!deckId || readyPending) return;
		readyPending = true;
		const sent = ops()?.run(
			{ op: 'turn.ready', turnId: deckId, ready },
			{
				apply: patchDeck({ ready }),
				...(ready ? { message: t.toast.ready } : {}),
				onSettled: () => void (readyPending = false)
			}
		);
		if (!sent) readyPending = false;
	}
	function singSolo(): void {
		if (deckId) ops()?.run({ op: 'duet.leave', turnId: deckId }, { message: t.toast.soloOpen });
	}
	/** §6: your songs are kept; Undo steps you back in. */
	function stepOut(): void {
		ops()?.run({ op: 'line.step-out' }, { message: t.toast.leftLine, inverse: { op: 'line.step-in' } });
	}

	// G-25 Song didn't play: the failed turn (on stage, or yielded and still first), another ready song of yours, and
	// whether its one retry is left (D-11). Neither op is optimistic: the screen moves on the server's deltas.
	const failId = $derived(
		screen === 'failed' || screen === 'failed-off'
			? failedTurnOf(screen === 'failed' ? (now?.turnId ?? null) : null, party.lineOrder, party.turns)
			: screen === 'cant'
				? cantTurnOf({ now: party.now, turns: party.turns, lineOrder: party.lineOrder })
				: null
	);
	// D-11 / D-12: the front turn's song can't be made, or waits for a maker. Its Try again makes the song again.
	const cantWhy = $derived(
		screen === 'cant' && failId ? (party.turns.get(failId)?.status === 'held' ? 'held' : 'cant') : null
	);
	const failSongId = $derived(screen === 'failed' ? now?.songId : failId ? party.turns.get(failId)?.songId : undefined);
	const failSong = $derived(failSongId ? party.songView(failSongId) : null);
	const failTurn = $derived(failId ? party.turnView(failId) : null);
	const failNext = $derived.by(() => {
		if (!failId || !failSongId) return null;
		const later = nextReadyOf(
			{ turnId: failId, songId: failSongId },
			party.lineOrder,
			party.turns,
			(s) => party.songView(s)?.state === 'ready'
		);
		const s = later ? party.songView(later.songId) : null;
		return later && s ? { songId: s.id, title: s.title, laterTurnId: later.turnId } : null;
	});
	// The one op in flight, so its own button shows it (G-25 §4: `loading: retryPending`, #5170).
	let failPending = $state<'swap' | 'retry' | null>(null);
	function failSwap(): void {
		const id = failId;
		const next = failNext;
		if (!id || !next || failPending) return;
		failPending = 'swap';
		const q = ops();
		const sent =
			!!q &&
			singInstead(
				(op, o) => q.run(op, o),
				id,
				{ turnId: next.laterTurnId, songId: next.songId },
				() => void (failPending = null)
			);
		if (!sent) failPending = null;
	}
	// G-25 §4 (#5139): one retry in flight, as the swap; a double tap would send a second `turn.retry` that goes stale.
	function failRetry(): void {
		if (!failId || failPending) return;
		failPending = 'retry';
		const sent = ops()?.run(
			{ op: 'turn.retry', turnId: failId },
			{ refusalCopy: quietStale, onSettled: () => void (failPending = null) }
		);
		if (!sent) failPending = null;
	}

	const reportSheet = lazySheet('report', () => import('$lib/client/song/ReportSheet.svelte'));
	const reportId = $derived(page.state.sheet === 'report' ? page.state.song : undefined);
	// The lyric line on the card when Report was tapped (#3632); cleared once the sheet closes, so a Forward reopen
	// doesn't send a stale line.
	let reportLine = $state<string | null>(null);
	$effect(() => {
		if (reportId) void reportSheet.load();
		else reportLine = null;
		// As the sound sheet's: the sheet draws only over Singing, so its entry goes with the song, and the first Back
		// after it leaves the after-song (#4980).
		if (reportId && screen !== 'singing') dropSheet();
	});
</script>

{#if up && now && singer && song}
	{#key now.turnId}
		<YoureUp
			turnId={now.turnId}
			singer={asPartner && partner ? partner : singer}
			partner={asPartner ? singer : partner}
			song={song}
			keyShift={now.keyShift}
			guideLevel={now.guideLevel}
			guideSet={now.guideLevel != null && now.guideLevel !== party.room?.settings?.guideLevelDefault}
			partnerMissing={screen === 'partner'}
			left={screen === 'partner' ? null : left}
			leadIn={leadIn}
			offline={offline}
			starting={starting}
			onstart={() => start()}
			onsolo={asPartner ? undefined : solo}
			onlater={later}
		/>
	{/key}
{:else if screen === 'singing' && now && singer && song}
	<Singing
		turnId={now.turnId}
		now={now}
		singer={asPartner && partner ? partner : singer}
		partner={mate}
		song={song}
		pausedBy={pausedBy}
		cheers={party.cheers}
		onend={() => (endOpen = true)}
		onrestart={restart}
		offline={offline}
		onreport={(line) => {
			reportLine = line;
			openReportHere(now.songId);
		}}
		onsound={() => openSheet('', 'sound')}
		onclose={closeSinging}
		rise={!!page.state.lifted}
		asPartner={asPartner}
		restartLock={restartLock}
	/>
	{#if soundSheet.component}
		<soundSheet.component
			open={soundOpen}
			song={song}
			keyShift={now.keyShift}
			guideLevel={now.guideLevel}
			canKey={now.canKey}
			showKey={!asPartner}
			hasGuide={!!party.songs.get(now.songId)?.hasGuide}
			offline={offline}
			onkey={(v: number) => setKey(now, v, runOp, (m, ms) => toast.info(m, { durationMs: ms }))}
			onguide={(v: number) => setGuide(now, v, runOp)}
			onclose={closeOverlay}
		/>
	{/if}
	<Confirm
		bind:open={endOpen}
		title={t.confirm.endSong.title}
		body={t.confirm.endSong.body(!!party.nextUp)}
		confirmLabel={t.confirm.endSong.yes}
		icon={Skip}
		offline={offline}
		onconfirm={endMine}
		oncancel={() => (endOpen = false)}
	/>
	{#if reportSheet.component && reportId}
		{#key reportId}<reportSheet.component id={reportId} line={reportLine} onclose={closeOverlay} />{/key}
	{/if}
{:else if screen === 'after' && after && shown && me}
	<AfterSong
		singer={me}
		title={shown.title}
		people={shown.people}
		names={shown.names}
		more={shown.more}
		early={after.early}
		next={nextMine}
		onfind={() => leaveAfter('/')}
		onseeline={() => leaveAfter('/line')}
	/>
{:else if (screen === 'failed' || screen === 'failed-off') && failId && failSong && me}
	<Failed
		me={me}
		partner={screen === 'failed'
			? mate
			: otherSinger(failTurn?.singer ?? null, failTurn?.partner ?? null, party.me?.singerId)}
		song={failSong}
		next={failNext}
		canRetry={(party.turns.get(failId)?.retries ?? 0) < 1}
		offline={offline}
		pending={failPending}
		onswap={failSwap}
		onpick={() => void startTurnSwap(failId, failSong.title)}
		onretry={failRetry}
	/>
{:else if screen === 'cant' && cantWhy && failId && failSong && me}
	<Failed
		cause={cantWhy}
		me={me}
		partner={otherSinger(failTurn?.singer ?? null, failTurn?.partner ?? null, party.me?.singerId)}
		song={failSong}
		next={failNext}
		canRetry={cantWhy === 'cant'}
		offline={offline}
		pending={failPending}
		onswap={failSwap}
		onpick={() => void startSwap(failId, failSong.title)}
		onretry={() => void remake(failSong.id)}
	/>
{:else if screen === 'deck' && deckId && deckTurn && deckView && party.me && me}
	{#key deckId}
		<Deck
			turnId={deckId}
			me={me}
			mate={deckMate}
			partner={deckPartner}
			song={deckView.song}
			when={deckWhenLine}
			keyShift={deckPrefs.keyShift}
			keyReady={deckTurn.madeKey !== undefined && deckTurn.madeKey === deckPrefs.keyShift}
			guideLevel={deckPrefs.guideLevel}
			ready={deckTurn.ready}
			waitingFor={stage?.singer ?? null}
			open={deckTurn.duet?.state === 'open'}
			preparing={deckTurn.status === 'preparing'}
			offline={offline}
			readyPending={readyPending}
			onkey={(k) => setPrefs({ keyShift: k })}
			onguide={(g) => setPrefs({ guideLevel: g })}
			onready={setReady}
			onlater={() => waitLater(deckId)}
			onsolo={singSolo}
			onleave={deckPartner ? dropOut : stepOut}
			onswap={() => void startSwap(deckId, deckView.song.title)}
		/>
	{/key}
{:else if !party.room}
	<!-- #5137 (G-22 / G-24 §5): before the first snapshot, S-04's skeleton after 300 ms, never the stand-in's End song. -->
	<main data-loading-screen="turn">
		<ScreenBanner />
		{#if coldShown.current}<SkeletonRows count={3} label={t.state.loading.generic} />{/if}
	</main>
{:else if (screen === 'waiting' || screen === 'none') && party.room}
	<!-- A waiting turn whose song hasn't resolved yet shows nothing rather than "not in the line" for a moment. -->
	{#if waitMode === 'waiting' ? !!waitTurn : screen === 'none' || waitMode === 'out'}
		<Waiting
			mode={waitMode}
			song={waitTurn?.song ?? null}
			mate={waitMate}
			place={wait?.place ?? null}
			etaMin={wait?.etaMin ?? null}
			rows={beforeRows}
			offline={offline}
			pending={waitPending}
			onfind={() => void goto(resolve('/'))}
			onlater={waitTurn && waitTurn.singer.id !== party.me?.singerId ? undefined : () => waitLater(wait?.turnId)}
			onstepin={stepIn}
		/>
	{:else}
		<ScreenBanner />
	{/if}
{:else}
	<main data-stand-in="turn">
		<ScreenBanner />
		<h1>{t.nowbar.youreNext}</h1>
		<!-- Back to a (client) page, G-29 You, which the shell is tested from. -->
		<a href={resolve('/you')}>{t.nav.you}</a>
		<Button variant="secondary" size="tap" onclick={() => finishMoment(resolve('/you'))}
			>{t.room.playback.endSong}</Button
		>
	</main>
{/if}
{#if docked}
	<div class="dock" class:sided={sided} data-region="nowbar" data-sided={sided || undefined}>
		<PartyNowBar tab="discover" onTurn />
	</div>
	<!-- Wide, Waiting and On deck have the bar, so the side panel opens beside them as on (client)'s pages. -->
	{#if wide && turnPanel.component}<turnPanel.component />{/if}
{/if}

<style>
	/* As (client)'s dock: fixed at the bottom, on the screen's own ground below 64em. Wide, the tab bar is the rail;
	   room for it only when the bar holds it, as (client)'s. */
	.dock {
		position: fixed;
		inset-inline: 0;
		bottom: 0;
		z-index: 40;
	}
	@media (width < 64em) {
		.dock {
			background: var(--enc-phase-bg);
		}
	}
	@media (width >= 64em) {
		.dock {
			--enc-rail-w: var(--enc-size-rail);
		}
		.dock:has(:global([data-region='nav'])) {
			left: var(--enc-rail-w);
		}
		:global(main[data-region='turn']:has(~ .dock [data-region='nav'])) {
			padding-left: var(--enc-size-rail);
		}
		/* The side panel open: the page column and the strip end at its edge. */
		:global(main[data-region='turn']:has(~ .dock.sided)) {
			padding-right: var(--enc-size-panel);
		}
		.dock.sided {
			right: var(--enc-size-panel);
		}
	}
	@media (width >= 64em) and (width < 80em) {
		.dock {
			--enc-rail-w: var(--enc-size-rail-icon);
		}
		:global(main[data-region='turn']:has(~ .dock [data-region='nav'])) {
			padding-left: var(--enc-size-rail-icon);
		}
		:global(html[data-text='130']) .dock {
			--enc-rail-w: calc(var(--enc-size-rail-icon) * 1.3);
		}
		:global(html[data-text='130'] main[data-region='turn']:has(~ .dock [data-region='nav'])) {
			padding-left: calc(var(--enc-size-rail-icon) * 1.3);
		}
	}
</style>
