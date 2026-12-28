<!-- G-18 (02 C1, C-NOW-01 to C-NOW-05, C-DRW-01): the Now bar wired to the party store. The bar reads no store field
  itself: this derives its props (myStatusOf, nowViewOf, the S-01 banner state, the handle's dot) and its actions
  (open the drawer, Clap, Get ready). Until `party.me` arrives it renders the tab bar under an empty box that holds the
  pill's place, so the pill shifts nothing when it comes (#2835). The first-time hint
  (hintOf) shows once per phone for 8 s, remembered in `device.seenHints`; the beat ring keeps the song's tempo (D-26).
  shortcut: the room's song count for "again after 3 songs" is the recap's, which stays 0 until D-17 (ENC-API-055). -->
<script module lang="ts">
	import { afterMineOf, type AfterMine } from './from-party';
	/** The TV-lost answer, shared by every bar so a page change keeps it (a reload can't). */
	let tvLost = { night: '', lost: false };
	/** Your last turn on stage and the one after it (NG-037's "Nice one"), shared by every bar as `tvLost` is, and by
	 *  Now (#5906), which shows "Nice one" too: whichever is up sees the stage change. */
	let lastMine: AfterMine = { mine: '', after: '' };
	export function justSangOf(onStage: string | null, yours: boolean): boolean {
		lastMine = afterMineOf(lastMine, onStage, yours);
		return !!onStage && onStage === lastMine.after;
	}
</script>

<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { device } from '$lib/client/device.svelte';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { myStatusOf } from '$lib/party/derive';
	import { connectionBanner, pillConnection } from '$lib/client/state/useConnectionBanner.svelte';
	import { openDrawer, openSinging } from '$lib/client/shell/history.svelte';
	import { layout } from '$lib/client/layout.svelte';
	import { deckTurnId } from '$lib/client/turn/PartyDeck.svelte';
	import { ops } from '$lib/client/shell/session';
	import { togglePause } from '$lib/client/shell/pause';
	import type { TabBarProps } from '$lib/client/nav/TabBar.svelte';
	import NowBar from './NowBar.svelte';
	import type { NowPillProps } from './NowPill.svelte';
	import {
		beatMsOf,
		dotOf,
		mySongOf,
		hintOf,
		hintPage,
		nowViewOf,
		opensAt,
		overTurnOf,
		soundOffFor,
		toFixOf,
		tvOf
	} from './from-party';
	import { playheadSec } from '$lib/playhead';
	import { upAfterLeft } from '$lib/client/now/now-turn';
	import { pill as pillOf } from './pill';
	import { cheerRefusal } from '$lib/client/cheer/useCheerCooldown.svelte';
	import { buzzClap } from '$lib/client/turn/buzz.svelte';
	import { nowPull, onPullOpen } from './now-pull.svelte';
	import { pushTo } from '$lib/client/shell/push/push';

	/** `onTurn`: /turn's own bar (G-18 R10), a phone's only (the canvas sends /turn home). It has no drawer of its own, so
	 *  the pill opens `/now` or `/line`, which draw it; and no Get ready, since this is where Get ready goes. `tabs`: as
	 *  NowBar's. `band`: the canvas's foot, where you at rest get WideBand (ENC-NGW-003). */
	let {
		tab,
		onTurn = false,
		tabs = true,
		band = false
	}: { tab: TabBarProps['current']; onTurn?: boolean; tabs?: boolean; band?: boolean } = $props();

	// The clock behind time left and the progress line: once a second while the page is visible (G-18 §7). Core's clock,
	// which the playhead and the deadlines are stamped on (#3586).
	let nowMs = $state(party.serverNow());
	$effect(() => {
		const id = setInterval(() => {
			if (document.visibilityState === 'visible') nowMs = party.serverNow();
		}, 1000);
		return () => clearInterval(id);
	});

	const me = $derived(myStatusOf(party, nowMs));
	const now = $derived(
		nowViewOf(party.now, { person: (id) => party.personView(id), song: (id) => party.songView(id) })
	);
	const toFix = $derived(toFixOf(party.room, device.hiddenOn(party.room?.nightId)));
	const host = $derived(party.room?.host ?? null);
	const dot = $derived(
		dotOf({
			meId: party.me?.singerId ?? null,
			host,
			hostName: (host && party.people.get(host.by.singerId)?.firstName) || t.singer.host,
			toFix,
			started: party.room?.started ?? true,
			singing: me.kind === 'singing',
			nowMs,
			invite: party.me?.hostInvite ?? null
		})
	);

	// 01 §4.5: a reason is new once per party, so the seen list lives for the session.
	const SEEN_KEY = 'enc-dot-seen';
	const seen = new SvelteSet<string>(readSeen());
	function readSeen(): string[] {
		try {
			const v: unknown = JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? '[]');
			return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
		} catch {
			return [];
		}
	}
	// Opening the drawer clears the dot.
	$effect(() => {
		if (!page.state.drawer || !dot || seen.has(dot.key)) return;
		seen.add(dot.key);
		try {
			sessionStorage.setItem(SEEN_KEY, JSON.stringify([...seen]));
		} catch {
			// private mode: the dot just comes back on reload
		}
	});

	// G-18 §5: the first-time hint. Remembered the moment it shows, so a reload never shows it again (AT-17); it stays
	// up for HINT_MS, and opening the drawer both takes it down and stops the "again" one.
	const HINT_MS = 8000;
	const songs = $derived(party.recap?.songs ?? 0);
	// R5-26 holds over On deck, the drawer's subpage now (DL-BLD-205), as over /turn's Waiting: only while On deck itself
	// shows, not the song card the drawer gives way to on that entry (#5771).
	const overTurn = $derived(
		overTurnOf({
			onTurn,
			drawer: page.state.drawer,
			panelAt: layout.panelOpen ? layout.drawerAt : null,
			deckTurn: deckTurnId()
		})
	);
	const room = $derived({
		started: party.room?.started ?? true,
		toFix,
		onHub: page.url.pathname === '/room',
		onTurn: overTurn
	});
	const paused = $derived(party.now?.state === 'paused');
	const connection = $derived(pillConnection(connectionBanner.showFor));
	// A TV that dropped stays "reconnecting" past the seat's grace, when `tv.status` reads `none` (tvOf). `tvLost` is plain,
	// not state: it only carries the last answer to the next one, across bars (/turn's and the layout's) for the night.
	const tv = $derived.by(() => {
		const night = party.room?.nightId ?? '';
		const r = tvOf(party.tv, tvLost.night === night && tvLost.lost);
		tvLost = { night, lost: r.lost };
		const who = { isHost: !!party.me?.isHost, next: me.kind === 'next' };
		return r.tv === 'ok' && soundOffFor(party.room?.screens ?? [], who) ? 'sound-off' : r.tv;
	});
	// The pill the hint would sit in: over a loud line 2 it waits, unseen (R4A-06).
	const tone = $derived(pillOf({ now, me, room, paused, connection, tv }).tone);
	const hintDue = $derived(
		hintOf({
			me,
			tone,
			tv,
			hasPick: party.myTurns.length > 0,
			path: page.url.pathname,
			drawerOpen: !!page.state.drawer,
			seen: device.seenHints,
			songs,
			hintSongsAt: device.hintSongsAt
		})
	);
	let hintShown = $state<'line' | 'playing' | null>(null);
	$effect(() => {
		const due = hintDue;
		if (!due) return;
		untrack(() => {
			device.seeHint(due.key, songs);
			hintShown = due.kind;
		});
	});
	$effect(() => {
		if (!hintShown) return;
		const id = setTimeout(() => (hintShown = null), HINT_MS);
		return () => clearTimeout(id);
	});
	$effect(() => {
		if (!page.state.drawer) return;
		untrack(() => {
			hintShown = null;
			if (!device.seenHints.has('drawer-opened')) device.seeHint('drawer-opened');
		});
	});

	// The wide strip's middle zone (WIDE.md R2-06): who sings next ("You" when it's you).
	const nextTurn = $derived(party.nextUp ? party.turns.get(party.nextUp.turnId) : undefined);
	const nextName = $derived(
		nextTurn ? (nextTurn.mine ? t.singer.you : (party.personView(nextTurn.singer.singerId)?.firstName ?? '')) : ''
	);
	// shortcut: rooms have no name yet (RoomView.name is ''), so the rail shows "Encore" alone until one does.
	const partyName = $derived(party.room?.name ?? '');

	function openFromPill(_part?: 'song' | 'line', from?: 'row'): void {
		// #5495: while you sing the bar is the mini-bar, and its row opens your song's sheet over this page (#5515). The
		// handle and the pull-up still open the drawer, so the line and its controls stay in reach (#5615).
		// Your intro and a song that didn't play are Now's (#5906): the sheet is for the song itself.
		const sung = party.now?.state !== 'intro' && party.now?.state !== 'failed';
		if (me.kind === 'singing' && from === 'row' && sung) return void openSinging();
		// ENC-NGNOW-001 (AT-NOW-01): on a phone the pill's row pushes Now. The handle and the pull-up still open the
		// drawer, so the line keeps its place until it moves onto Now (ENC-NGNOW-003).
		// NG-037 rule 6: Now has your turn's states (ENC-NGNOW-004, #5906), so your intro and a song that didn't play open
		// it too. Singing keeps its sheet above, the phone's lyrics, until Now has them (#6264).
		if (from === 'row' && !layout.canvas && !onTurn) return pushTo(resolve('/now'));
		const at = opensAt(me, !!party.me?.isHost);
		if (!onTurn) openDrawer(at);
		else void goto(at === 'line' ? resolve('/line') : resolve('/now'));
	}
	// G-18 §6: dragging the pill up shows the drawer under the finger, on a phone where the drawer is (#4962).
	// /turn's bar has no drawer under it, so it pulls nothing.
	// The bar takes its handler back as it unmounts, so the module holds no unmounted layout (#5290).
	$effect(() => {
		if (!untrack(() => onTurn)) return onPullOpen(openFromPill);
	});
	const pull = $derived(!layout.canvas && !onTurn ? nowPull : undefined);
	// #5615: the singer's Pause on the mini-bar, as the drawer's (the singer's always; a duet partner's is the room's).
	// Offline it hides, as End does.
	const canPause = $derived(
		me.kind === 'singing' &&
			connection !== 'reconnecting' &&
			(party.now?.singer.singerId === party.me?.singerId || party.me?.capabilities?.playback !== 'locked')
	);

	// NG-037's inputs. Your song in its intro counts down to its own start (D-37's `introUntil`). Your turn starting
	// once the song playing ends is the server's `me.upAfter` (#6237), in that song's last seconds: its time left.
	const upAfterSec = $derived(
		(party.now && upAfterLeft(party.me?.upAfter, party.now, party.now.durationSec - playheadSec(party.now, nowMs))) ??
			undefined
	);
	const mySong = $derived(mySongOf(me.place, party.lineOrder, party.turns, (id) => party.songView(id)?.title));
	const yours = $derived(
		!!party.now &&
			!!party.me &&
			(party.now.singer.singerId === party.me.singerId || party.now.partner?.singerId === party.me.singerId)
	);
	const justSang = $derived(justSangOf(party.now?.turnId ?? null, yours));
	const introUntil = $derived(yours && party.now?.state === 'intro' ? party.now.introUntil : undefined);
	const startsInSec = $derived(
		introUntil ? Math.max(0, Math.ceil((Date.parse(introUntil) - nowMs) / 1000)) : undefined
	);

	const pill = $derived<NowPillProps | undefined>(
		party.me
			? {
					now,
					me,
					meId: party.me.singerId,
					room,
					paused,
					connection,
					tv,
					newDot: !!dot && !seen.has(dot.key),
					...(dot ? { newReason: dot.reason } : {}),
					hint: hintShown && hintPage(page.url.pathname) ? hintShown : 'none',
					beatMs: beatMsOf(party.now?.beat?.bpm),
					// G-27 §11: the room turned reactions off, so there's no Clap to show.
					reactions: party.room?.settings.tvOnScreen.cheers !== false,
					elapsedSec: playheadSec(party.now, nowMs),
					onopen: openFromPill,
					// The canvas's side panel; elsewhere the drawer.
					expanded: layout.canvas ? layout.panelOpen : !!page.state.drawer,
					// D-06: one Clap op; the cooldown and "Nice!" are the button's, the count the server's.
					oncheer: () => {
						if (!party.now) return;
						buzzClap();
						ops()?.run({ op: 'react', turnId: party.now.turnId, kind: 'clap' }, { refusalCopy: cheerRefusal });
					},
					// G-23 (DL-BLD-205): Get ready opens the drawer on its On deck subpage.
					...(onTurn ? {} : { onready: () => openDrawer('deck') }),
					mySong,
					justSang,
					...(startsInSec !== undefined ? { startsInSec } : {}),
					...(upAfterSec !== undefined ? { upAfter: upAfterSec } : {}),
					...(canPause ? { onpause: togglePause } : {}),
					covered: !!page.state.singing,
					party: partyName,
					nextName,
					...(pull ? { pull } : {})
				}
			: undefined
	);
</script>

<!-- The band takes every shape of your turn too (ENC-NGW-004), so the canvas never needs /turn. -->
<NowBar tab={tab} pill={pill} party={partyName} waiting={!party.me} tabs={tabs} band={band} />
