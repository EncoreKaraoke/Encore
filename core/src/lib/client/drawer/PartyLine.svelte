<!-- G-20 The line in the drawer, from the store: Everyone (the waiting turns) or Mine (your own), each a C6 row whose
  grip, keyboard pick-up and swipe send `line.move`, `line.move-mine` and `line.remove` through the ops queue, applied
  at once with Undo on the ack (AR-22, AR-24). Who may do what is H-06's canFor; offline only your own song comes out,
  queued (AR-23). Everyone's ⋯ has H-07's Play next; a change to someone else's song carries the TV's line in its toast
  (H-06 §6). Mine's ⋯ adds G-21's Swap for another song (Discover in swap mode, as the failed row's Swap) and, on your
  next song, Wait a turn (on a duet you joined, neither that nor Move or Surprise: they are its singer's). An invite waiting on you is the banner on top, opening G-28's answer.
  H-07's Remove {name} from the room… and the deep link's row sheet (`/line?row=`) are here too. Mine's ⋯ has Save to
  playlist (G-15's sheet over the line), and after a removal focus moves to the next row's ⋯. The first-open peek is
  C6's. `wide` is the canvas's Line pane (ENC-NGW-005, wide.md §4): the song on stage heads it, the round label above
  the first row reads Last call or the lock, flat rows, the host's switches, and the invite answered in place. `now` is
  the phone's Now (ENC-NGNOW-003): the same flat rows, the song on stage under "Now singing", "This round", "Round k"
  and one "Later" past round 5 as headings, and your own rows filled, tagged You and saying how far off they are. -->

<script lang="ts">
	import { goto, pushState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { LINE_ROW_WORDS } from '$lib/copy/kit';
	import { party } from '$lib/party/store.svelte';
	import type { TurnId, TurnView } from '$lib/party/types';
	import { layout } from '$lib/client/layout.svelte';
	import { ops } from '$lib/client/shell/session';
	import { Button } from '$lib/components/ui/button';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import LineRow from '$lib/components/enc/line-row/LineRow.svelte';
	import { remake } from '$lib/client/song/remake';
	import { openLocked } from '$lib/client/host/locked.svelte';
	import type { RowMenuItem } from '$lib/components/enc/line-row/RowMenu.svelte';
	import People from '$lib/components/enc/icons/People.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import Restart from '$lib/components/enc/icons/Restart.svelte';
	import Duet from '$lib/components/enc/icons/Duet.svelte';
	import { page } from '$app/state';
	import { closeRoomSheet, openInviteSheet, openSaveSheet } from '$lib/client/shell/history.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import Minus from '$lib/components/enc/icons/Minus.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import Browse from '$lib/components/enc/icons/Browse.svelte';
	import Star from '$lib/components/enc/icons/Star.svelte';
	import { tick } from 'svelte';
	import { askerOf, firstInvite } from '$lib/client/duet/duet';
	import { startSwap } from '$lib/client/songs/swap.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { api } from '$lib/party/api';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import { fixtureState } from '$lib/client/shell/press-on-load.svelte';
	import TheLine from './TheLine.svelte';
	import { songsLeft } from '$lib/client/discover/discover';
	import { AddSong } from '$lib/client/songs/add.svelte';
	import { heldEntryId, roundMarkersOf } from '$lib/party/phone-view';
	import { flip } from 'svelte/animate';
	import { SvelteSet } from 'svelte/reactivity';
	import { motion } from '$lib/design/motion';
	import { device } from '$lib/client/device.svelte';
	import {
		canFor,
		canMine,
		fullLineOf,
		roundAt,
		letOthersFirst,
		mineIdsOf,
		outCount,
		mineSubOf,
		movedLine,
		reorderLine,
		awayOf,
		nowLabelAt,
		nowLabelsOf,
		roundsOf
	} from './line';
	import Mic from '$lib/components/enc/icons/Mic.svelte';
	import LineHostSwitches from '$lib/client/wide/LineHostSwitches.svelte';
	import { stageHeadOf } from '$lib/client/wide/band-shape';
	import { myTurnScreen } from '$lib/client/wide/band-status.svelte';
	import { acceptInvite, declineInvite } from '$lib/client/duet/answer';

	// `now`: the phone's Now page (ENC-NGNOW-003, now.md §1): the flat rows the wide Line has, under labels.
	let {
		wide = false,
		now = false,
		outShown = false
	}: {
		wide?: boolean;
		now?: boolean;
		/** The page already says you're out with its own Get back in (Now's now-left-line strip, every song out:
		 *  `allOut`), so Mine doesn't. With a song still in the line Mine keeps its strip whatever this says. */
		outShown?: boolean;
	} = $props();
	const flat = $derived(wide || now);

	const online = $derived(party.connection === 'online');
	const caps = $derived(party.me?.capabilities ?? { line: 'yes' as const, people: 'yes' as const });
	const hostId = $derived(party.room?.host?.by.singerId ?? null);
	const host = $derived(hostId ? party.personView(hostId) : null);
	const lockedBy = $derived(caps.line === 'locked' && host ? host.firstName : null);
	const lock = $derived(lockedBy && host ? { by: host } : null);

	const views = (ids: TurnId[]) => ids.map((id) => party.turnView(id)).filter((v): v is TurnView => v !== null);
	const everyoneIds = $derived(fullLineOf(party.lineOrder, party.turns));
	// The waiting order is the place, so a move applied at once numbers its rows before the server's deltas come.
	const everyone = $derived(views(everyoneIds).map((v, i) => (v.place === i + 1 ? v : { ...v, place: i + 1 })));
	const mineIds = $derived(mineIdsOf(party.lineOrder, party.turns));
	const mine = $derived(views(mineIds));
	const outN = $derived(outCount(mineIds, party.turns));
	// Move counts only the songs in the line, as the server does; the stepped-out ones follow them.
	const lined = $derived(mineIds.length - outN);
	const firstRound = $derived.by(() => {
		const rounds = mineIds.map((id) => party.turns.get(id)).filter((x) => x && x.place != null);
		return rounds[0]?.round ?? 1;
	});

	// The On deck row, by the server's own rule (proposal 14): only its singer may move it.
	const held = $derived.by(() => {
		const next = party.nextUp;
		const turn = next && !next.again ? party.turns.get(next.turnId) : undefined;
		const entry = turn ? { id: turn.id, singerId: turn.singer.singerId } : null;
		return heldEntryId(entry, party.now?.singer.singerId, () => false);
	});

	// Where someone else's held row sits in Everyone; a grip behind it stops one below it, as the server judges it.
	const heldAt = $derived(
		held !== null && party.turns.get(held)?.singer.singerId !== party.me?.singerId ? everyoneIds.indexOf(held) : -1
	);

	// G-20 §3 round markers (#5675, DL-BLD-189): counted from the line as this phone holds it, so a move applied at once
	// is marked as the server will count it, by the insert's own rule (`roundMarkersOf`).
	const ordering = $derived({
		order: party.room?.settings?.queueOrder,
		stageSingerIds: [party.now?.singer.singerId, party.now?.partner?.singerId].filter((x): x is string => !!x),
		heldId: held
	});
	const entriesOf = (ids: readonly TurnId[]) =>
		ids.map((id) => {
			const turn = party.turns.get(id);
			return { id, singerId: turn?.singer.singerId ?? '', partnerId: turn?.partner?.singerId ?? null };
		});
	const markers = $derived(roundMarkersOf(entriesOf(everyoneIds), ordering));
	// ENC-NGNOW-003: Now's labels over Everyone, under the held row as the markers are.
	const nowLabels = $derived(
		now
			? nowLabelsOf(markers, roundsOf(entriesOf(everyoneIds), ordering), everyoneIds.indexOf(held ?? '') + 1 || 1)
			: null
	);
	/** The marker a row would sit under moved to `at`, for the grip's words (`line.sr.inRound`). */
	const roundOfMove = (id: TurnId) => (at: number) =>
		roundAt(roundMarkersOf(entriesOf(movedLine(everyoneIds, everyoneIds, id, at)), ordering), at);

	// The first time this device shows a marker with one of your turns past it, the hint sits under the first marker
	// while the drawer stays open, and never again (`device.seenHints`, as the swipe peek). Now draws labels, not
	// markers, so it leaves the hint for the drawer.
	let hint = $state(false);
	$effect(() => {
		if (now || hint || layout.lineView !== 'everyone' || device.seenHints.has('round-hint')) return;
		const first = Math.min(...markers.keys());
		if (everyone.some((v, i) => v.mine && i >= first)) {
			hint = true;
			device.seeHint('round-hint');
		}
	});

	// A new pick slotting in rises with the add ring for 2 s (G-20 §9); not the rows there when the line first shows.
	const RING_MS = 2000;
	const fresh = new SvelteSet<TurnId>();
	let shown: Set<TurnId> | null = null;
	$effect(() => {
		const ids = everyoneIds;
		if (party.room === null) return;
		const before = shown;
		shown = new Set(ids);
		if (!before) return;
		for (const id of ids) {
			if (before.has(id)) continue;
			fresh.add(id);
			setTimeout(() => fresh.delete(id), RING_MS);
		}
	});
	type Item = { key: string; round: number; label?: string } | { key: string; turn: TurnView; i: number };
	const items = $derived(
		everyone.flatMap((turn, i): Item[] => {
			const label = nowLabels?.get(i);
			if (nowLabels) return [...(label ? [{ key: `label-${label}`, round: 0, label }] : []), { key: turn.id, turn, i }];
			const k = markers.get(i);
			return [...(k ? [{ key: `round-${k}`, round: k }] : []), { key: turn.id, turn, i }];
		})
	);
	/** ENC-NGNOW-003: your own row's second line in Everyone: how far off it is. */
	const awayAt = (i: number) => (now ? awayOf(i, markers) : undefined);
	/** ENC-NGNOW-003: Mine's second line on Now, its label and how far off it is; a song not plainly waiting keeps its
	 *  own words (getting ready, held, out, waiting for a partner). */
	const nowSub = (id: TurnId) => {
		const turn = party.turns.get(id);
		const at = everyoneIds.indexOf(id);
		const own = turn && sub(id);
		const plain = turn && turn.status === 'queued' && !turn.out && turn.duet?.state !== 'invited' && at >= 0;
		const label = nowLabels && at >= 0 ? nowLabelAt(nowLabels, at) : undefined;
		return plain ? (label ? t.line.whenIn(label, awayOf(at, markers)) : awayOf(at, markers)) : own;
	};
	const firstMarker = $derived(items.find((x) => 'round' in x)?.key);

	const titleOf = (id: TurnId) => party.turnView(id)?.song.title ?? '';
	// An invite has no partner yet: Mine's "Waiting for {name} to answer" names who was asked (G-20 §5, G-28).
	const partnerOf = (id: TurnId) => {
		const turn = party.turns.get(id);
		// An ask's `to` is the asker, who waits on you, not you on them (#4515): the banner carries it.
		const p =
			turn?.partner?.singerId ?? (turn?.duet?.state === 'invited' && !turn.duet.asked ? turn.duet.to : undefined);
		return p ? (party.people.get(p)?.firstName ?? null) : null;
	};

	// G-20 §3 / G-28: an invite waiting on you sits on top of the line, and opens its answer.
	// The turn on stage's too, in its intro (#5332 nit 16): no turn row, so its view is its singer and song.
	const invite = $derived(firstInvite(party.lineOrder, party.turns, party.me?.singerId, party.now));
	const inviteView = $derived.by(() => {
		// An ask on your own turn (#4515) names the one who asked.
		const singer = invite && party.personView(askerOf(invite));
		const song = invite && party.songView(invite.songId);
		return invite && singer && song ? { id: invite.id, singer, song } : null;
	});
	// AT-W-19: on the canvas the invite is answered in place, as the sheet answers it (answer.ts).
	let answering = $state(false);
	function accept(): void {
		const v = inviteView;
		if (!v || answering) return;
		answering = true;
		acceptInvite(v.id, v.song.title, v.singer.firstName, {
			expired: () => {},
			settled: () => (answering = false)
		});
	}

	// ENC-NGW-005 (AT-W-17): host mode is the wide Line on the host's phone: its switches, and grips shown at rest.
	const hostMode = $derived(wide && !!party.me?.isHost);
	// ENC-NGW-005 (AT-W-18): the label over the first row. Last call counts what Discover's last-call line counts
	// (`songsLeft`), so the two never disagree; the lock is the room's to say, to everyone the host locked out.
	const firstLabel = $derived(
		party.room?.lastCall
			? { text: t.wide.lastCall(songsLeft(party.lineOrder.length, !!party.now)), warn: true }
			: lockedBy
				? { text: t.wide.lockedLine(lockedBy), warn: true }
				: { text: t.wide.thisRound, warn: false }
	);
	/** The song on stage, heading the Line: it stays when the line is empty (wide.md §4 Host). While it's yours (you're
	 *  up, singing or retrying) the row is lit as yours and its second line repeats the band (ENC-NGW-004). */
	const live = $derived.by(() => {
		const now = party.now;
		const song = now && party.songView(now.songId);
		if (!now || !song) return null;
		const mine = wide ? stageHeadOf(myTurnScreen()) : null;
		if (mine) {
			const who = mine === 'up' ? t.turn.up.label : mine === 'failed' ? t.wide.turn.failed : t.wide.turn.youSinging;
			return { title: song.title, who, mine: true };
		}
		const names = [now.singer, now.partner].flatMap((p) => (p ? [party.personView(p.singerId)?.firstName ?? ''] : []));
		return { title: song.title, who: names.filter(Boolean).join(' + '), mine: false };
	});
	const sub = (id: TurnId) => {
		const turn = party.turns.get(id);
		return turn ? mineSubOf(turn, firstRound, partnerOf(id)) : undefined;
	};

	/** A change to the line order, applied at once, whose rollback keeps other phones' changes (line.ts). */
	const reorderTo = (next: TurnId[], ids: TurnId[]) => reorderLine(party, next, ids);

	// H-06 §6: a change to someone else's song says what the TV says about it; your own moves tell no one (D-04).
	const meId = $derived(party.me?.singerId);
	const myName = $derived((meId && party.people.get(meId)?.firstName) || t.state.someone);
	const whoOf = (turn: TurnView) =>
		turn.partner ? t.cheer.names(turn.singer.firstName, turn.partner.firstName) : turn.singer.firstName;
	const tvLine = (id: TurnId, what: 'move' | 'remove' | 'play-next') => {
		const turn = party.turnView(id);
		// A duet you joined is still its singer's: the server tells the room, so your toast does too (#5311).
		return turn && turn.singer.id !== meId ? { tv: t.notice.line({ by: myName, what, name: whoOf(turn) }) } : {};
	};

	// G-20 §6 (DL-BLD-192): the line's one polite region. The grips' steps go here, and a move's answer: the new order
	// saved (naming who's up next when that changed), or put back.
	let said = $state('');
	const settled = (first: () => TurnId | undefined) => {
		const was = first();
		return (ok: boolean) => {
			const now = first();
			said = !ok ? t.line.sr.orderBack : now && now !== was ? t.line.sr.savedNext(titleOf(now)) : t.line.sr.saved;
		};
	};
	const say = (s: string) => (said = s);

	function move(id: TurnId, to: number): void {
		ops()?.run(
			{ op: 'line.move', turnId: id, toIndex: to },
			{
				apply: reorderTo(movedLine(party.lineOrder, everyoneIds, id, to), [id]),
				message: t.toast.lineMoved,
				onSettled: settled(() => everyoneIds[0]),
				...tvLine(id, 'move')
			}
		);
	}

	/** H-07 §6: Play next puts the turn first among the waiting ones, at once; behind someone else's On deck row, which
	 *  keeps its spot (proposal 14), as the server places it. */
	function playNext(id: TurnId): void {
		// Held for its singer only, as the server checks it (a duet's partner can't jump it).
		const heldSinger = held !== null && held !== id ? party.turns.get(held)?.singer.singerId : undefined;
		const behind = heldSinger && heldSinger !== meId ? party.turnView(held!) : undefined;
		// As the server counts it: the slot right behind the held row, once this one is out of the line.
		const at = behind ? everyoneIds.indexOf(behind.id) : -1;
		const to = at < 0 ? 0 : everyoneIds.indexOf(id) < at ? at : at + 1;
		ops()?.run(
			{ op: 'line.play-next', turnId: id },
			{
				apply: reorderTo(movedLine(party.lineOrder, everyoneIds, id, to), [id]),
				message: behind ? t.toast.playsAfter(titleOf(id), whoOf(behind)) : t.toast.playNext(titleOf(id)),
				...tvLine(id, 'play-next')
			}
		);
	}

	function moveMine(id: TurnId, to: number): void {
		const title = titleOf(id);
		// D-38: your places in the line stay; which of your songs fills them is the server's answer, so the sentence is
		// read once its deltas are in.
		ops()?.run(
			{ op: 'line.move-mine', turnId: id, toMineIndex: to },
			{
				message: () => t.toast.mineMoved(title, titleOf(party.myTurns[0] ?? '')),
				onSettled: settled(() => party.myTurns[0])
			}
		);
	}

	/** AT-NOW-06: on Now, with the line not open to you, your own song in Everyone still has its grip, and a drop swaps
	 *  it among your own places (`line.move-mine`), as Mine's grip does; only who may move the line moves anyone. */
	const ownOnly = (turn: TurnView) =>
		now && online && caps.line !== 'yes' && turn.singer.id === meId && !party.turns.get(turn.id)?.out;
	function moveOwn(id: TurnId, to: number): void {
		const from = everyoneIds.indexOf(id);
		const own = mineIds.filter((m) => !party.turns.get(m)?.out);
		// Your places before the drop, not counting this one: where it lands among your own.
		const before = own.filter((m) => m !== id && everyoneIds.indexOf(m) < (to > from ? to + 1 : to)).length;
		if (before !== own.indexOf(id)) moveMine(id, before);
	}

	// G-20 §6: after a removal focus moves to the next row's ⋯, else the previous row's, else the line's heading.
	let rowsEl = $state<HTMLElement | null>(null);
	function focusAfterRemoval(at: number): void {
		const list = rowsEl;
		void tick().then(() => {
			const rows = list?.querySelectorAll<HTMLElement>(':scope > li:not([data-rmk])') ?? [];
			const menu = (li: HTMLElement | undefined) => li?.querySelector<HTMLElement>('button[aria-haspopup="menu"]');
			const target = menu(rows[at]) ?? menu(rows[at - 1]);
			if (target) target.focus();
			// The last row gone takes its list with it, so the heading is found from the page.
			else document.querySelector<HTMLElement>('[data-region="line"] h3')?.focus();
		});
	}

	function remove(id: TurnId, context: 'everyone' | 'mine'): void {
		const turn = party.turnView(id);
		if (!turn) return;
		const at = (context === 'mine' ? mineIds : everyoneIds).indexOf(id);
		const title = turn.song.title;
		const message =
			context === 'mine'
				? t.toast.mineRemoved(title)
				: turn.mine
					? t.line.removedYours(title)
					: t.line.removed(turn.singer.firstName, title);
		ops()?.run(
			{ op: 'line.remove', turnId: id },
			{
				apply: reorderTo(
					party.lineOrder.filter((o) => o !== id),
					[id]
				),
				message,
				icon: Minus,
				// H-06 §11: someone removed it first, so `stale` rolls back silently; the row is already gone.
				refusalCopy: (code) => (code === 'stale' ? null : undefined),
				...(context === 'everyone' ? tvLine(id, 'remove') : {})
			}
		);
		if (at >= 0) focusAfterRemoval(at);
	}

	/** ENC-NGNOW-005: your own song's title pushes Your song; on the canvas, as a centre page (ENC-NGW-008, r6
	 *  `spot-yoursong` from the Line's own row). */
	const yours = (turn: TurnView) =>
		turn.singer.id === meId && turn.status !== 'failed' && turn.status !== 'picking'
			? { href: resolve('/(client)/you/song/[turnId]', { turnId: turn.id }), label: t.turn.yours.open(turn.song.title) }
			: undefined;

	/** G-21: behind the next someone else's turn that can play (`letOthersFirst`, line.ts). */
	const waitATurn = (id: TurnId) =>
		void letOthersFirst(
			id,
			party,
			(op, o) => ops()?.run(op, o),
			(s) => toast.info(s)
		);

	/** "Surprise song" (#1463, a conductor ruling at G-05's switch): hidden from the room and the TV until it starts.
	 *  The label says which way a tap goes; the turn carries `surprise` on its singer's own view only. */
	function surpriseItem(id: TurnId): RowMenuItem {
		const on = !!party.turns.get(id)?.surprise;
		return {
			label: on ? t.line.menuSurpriseOff : t.line.menuSurprise,
			icon: Star,
			disabled: !online,
			act: 'surprise',
			onselect: () => void ops()?.run({ op: 'turn.surprise', turnId: id, on: !on })
		};
	}

	/** D-12 `forRoom` ("Everyone's up"): the whole room sings it, tagged Everyone on the row. Its singer's own, as the
	 *  server allows it (`forRoomOpRefusal`); a joined partner gets nothing. */
	function forRoomItems(turn: TurnView): RowMenuItem[] {
		if (turn.singer.id !== meId) return [];
		const on = !!turn.forRoom;
		const label = on ? t.line.menuForRoomOff : t.line.menuForRoom;
		const run = () => void ops()?.run({ op: 'turn.for-room', turnId: turn.id, on: !on });
		return [{ label, icon: People, disabled: !online, act: 'for-room', onselect: run }];
	}

	/** G-21 §4: Mine's own items between Move down and Remove: Swap, Save to playlist (G-15's sheet, a shallow entry
	 *  over the line, so Back reopens it; offline too, as your playlist edits queue), and Wait a turn on your next song
	 *  in the line. Surprise song and Wait a turn are the singer's: a duet you joined has neither (#5339). */
	const mineMenu =
		(i: number) =>
		(turn: TurnView): RowMenuItem[] => [
			{
				label: t.line.menuSwap,
				icon: Restart,
				disabled: !online,
				onselect: () => void startSwap(turn.id, turn.song.title)
			},
			{ label: t.song.saveTo, icon: Heart, onselect: () => openSaveSheet(turn.song.id) },
			...(turn.singer.id === meId ? [surpriseItem(turn.id)] : []),
			...forRoomItems(turn),
			...(i === 0 && turn.place != null && turn.singer.id === meId
				? [{ label: t.line.menuLater, icon: People, disabled: !online, onselect: () => waitATurn(turn.id) }]
				: [])
		];

	// H-07 §6: Remove {name} from the room… opens S-06's confirm, which has no history entry (AR-34) and loads on the
	// tap (AR-08). On someone else's row only, when `people` is open to you (canFor).
	const confirm = lazySheet('remove-person', () => import('$lib/components/enc/sheet/Confirm.svelte'));
	let rmPerson = $state<{ id: string; name: string } | null>(null);
	let rmOpen = $state(false);
	let rmLocked = $state<'people' | 'skip'>('people');
	function askRemovePerson(turn: TurnView): void {
		rmPerson = { id: turn.singer.id, name: turn.singer.firstName };
		void confirm.load().then((c) => c && (rmOpen = true));
	}
	// H-07's parity pair (`?state=confirm-rmperson&person=<singerId>`): that person's confirm open on load.
	let rmOnLoad = $state(fixtureState('confirm-rmperson') ? page.url.searchParams.get('person') : null);
	$effect(() => {
		const turn = rmOnLoad && everyone.find((v) => v.singer.id === rmOnLoad && !v.mine);
		if (!turn) return;
		rmOnLoad = null;
		askRemovePerson(turn);
	});
	// Your own row in Everyone has your song's own item instead (Everyone sings).
	const personMenu = (turn: TurnView): RowMenuItem[] =>
		turn.mine
			? forRoomItems(turn)
			: [
					{
						label: t.line.menuRemovePerson(turn.singer.firstName),
						icon: People,
						apart: true,
						onselect: () => askRemovePerson(turn)
					}
				];

	// H-07 §5: the deep link's row sheet (`/line?row=<turnId>`, a shallow entry over the drawer). A turn no longer
	// waiting is its gone state, once the room has loaded. Someone else's row with the line locked opens C-24 instead.
	const rowSheet = lazySheet('row', () => import('./RowSheet.svelte'));
	const rowId = $derived(page.state.sheet === 'row' ? (page.state.row ?? null) : null);
	const rowAt = $derived(rowId ? everyone.findIndex((v) => v.id === rowId) : -1);
	// Remove person takes the row out of the line before the answer: until the sheet closes it stays that row, not the
	// gone state (#5084). A refusal puts the row back, so the sheet reads it again.
	let removing = $state<{ turn: TurnView; place: number } | null>(null);
	$effect(() => {
		if (removing && removing.turn.id !== rowId) removing = null;
	});
	const rowTurn = $derived(rowAt >= 0 ? everyone[rowAt]! : removing?.turn.id === rowId && rowId ? removing.turn : null);
	const rowPlace = $derived(rowAt >= 0 ? rowAt + 1 : (removing?.place ?? 0));
	$effect(() => {
		if (rowId) void rowSheet.load();
	});
	$effect(() => {
		if (rowTurn && !rowTurn.mine && caps.line === 'locked') {
			closeRoomSheet();
			openLocked('line');
		}
	});
	/** A row sheet button: the op as the menu's, and the sheet closes (§6). */
	const fromSheet = (op: () => void) => () => {
		op();
		closeRoomSheet();
	};

	/** S-10 §1: your held pick's "Held" line opens Can't make songs right now over the line (a shallow state, AR-33). */
	const openCantMake = (): void => pushState('', { sheet: 'cantmake' });

	/** D-24: their songs leave the line at once; the toast's Undo restores the person and their songs. A refusal puts
	 *  the songs back and is the confirm's to answer (C-24 for `locked`, closing for one already gone). */
	async function removePerson(): Promise<void> {
		const who = rmPerson;
		if (!who) return;
		const theirs = party.lineOrder.filter((id) => party.turns.get(id)?.singer.singerId === who.id);
		if (rowTurn) removing = { turn: rowTurn, place: rowPlace };
		const rollback = reorderTo(
			party.lineOrder.filter((id) => !theirs.includes(id)),
			theirs
		)();
		const singing = party.now?.singer.singerId === who.id;
		const res = await api.post<{ undo: string }>(`/api/room/people/${encodeURIComponent(who.id)}/remove`);
		if (!res.ok) {
			rollback();
			removing = null;
			// Removing the person singing skips their song first (D-24), so that skip's own refusals are the answer.
			if (res.code === 'not_yours') return void toast.info(t.toast.skipRule);
			rmLocked = singing && caps.people === 'yes' ? 'skip' : 'people';
			throw { code: res.code };
		}
		toast.undo(
			t.toast.removedPerson(who.name),
			{ kind: 'person', id: who.id, undo: res.data.undo },
			{ tv: t.notice.person({ by: myName, name: who.name }) }
		);
		// From the row sheet: its song has gone with them, so the sheet goes too.
		if (rowId) closeRoomSheet();
	}

	function stepIn(): void {
		ops()?.run(
			{ op: 'line.step-in' },
			{ message: () => t.toast.mineBack(party.turns.get(party.myTurns[0] ?? '')?.place ?? 1) }
		);
	}

	// #1535: with nobody in line, the room's Up for grabs songs start the night from here; a tap adds one as yours.
	const GRABS_SHOWN = 3;
	const grabs = $derived((party.room?.upForGrabs ?? []).slice(0, GRABS_SHOWN));
	const adder = new AddSong();

	// The drawer's entry is replaced, so Back from Discover goes to the page under the drawer.
	const findSong = () => void goto(resolve('/'), { replaceState: true });
	const onlocked = () => openLocked('line');
</script>

{#snippet hostSwitches()}<LineHostSwitches />{/snippet}
{#snippet wideInvite()}
	{#if inviteView}
		<div class="wv" data-region="duet-invite-banner">
			<p>
				<b>{t.line.invite(inviteView.singer.firstName)}</b><small
					>{t.wide.inviteSub(inviteView.song.title, party.turnView(inviteView.id)?.etaMin ?? null)}</small
				>
			</p>
			<!-- `px-md!`: the base's `px-xl` outlasts `tap`, and the pair would stack at 820 (one row, RoT §3.9.8). -->
			<Button
				variant="secondary"
				size="tap"
				class="px-md!"
				offline={!online}
				onclick={() => declineInvite(inviteView.id, inviteView.singer.firstName)}>{t.wide.decline}</Button
			>
			<Button variant="primary" size="tap" class="px-md!" offline={!online} loading={answering} onclick={accept}
				>{t.host.invite.accept}</Button
			>
		</div>
	{/if}
{/snippet}

<TheLine
	mineCount={mineIds.length}
	everyoneCount={everyone.length}
	wide={wide}
	now={now}
	tools={hostMode ? hostSwitches : undefined}
	lead={wide && inviteView ? wideInvite : undefined}
	lockedBy={lockedBy}
	onlocked={onlocked}
	tvDown={online && party.tv !== 'ok'}
>
	<Loading pending={party.room === null} label={t.state.loading.generic} shape="rows" count={4}>
		{#if inviteView && !wide}
			<button
				type="button"
				class="invite"
				data-region="duet-invite-banner"
				onclick={() => openInviteSheet(inviteView.song.id, inviteView.id)}
			>
				<Duet aria-hidden="true" />
				<span
					><b>{t.line.invite(inviteView.singer.firstName)}</b><small>{t.line.inviteSub(inviteView.song.title)}</small
					></span
				>
				<span class="chev" aria-hidden="true"></span>
			</button>
		{/if}
		{#if layout.lineView === 'everyone'}
			{#if flat && live}
				{#if now}<h4 class="lbl head">{t.turn.waiting.nowSinging}</h4>{/if}
				<p
					class="live"
					class:now={now}
					class:me={wide && live.mine}
					data-region="line-live-song"
					data-mine={wide && live.mine ? '' : undefined}
				>
					<Mic aria-hidden="true" /><span><b>{live.title}</b><small>{live.who}</small></span>
				</p>
			{/if}
			{#if wide && everyone.length}
				<p class="rl" class:warn={firstLabel.warn} data-region="line-label">{firstLabel.text}</p>
			{/if}
			{#if everyone.length}
				<ol class="rows" class:flat={flat} class:now={now} data-view="everyone" bind:this={rowsEl}>
					{#each items as item (item.key)}
						<li
							animate:flip={{ duration: motion.ms('ui') }}
							role={'round' in item ? 'none' : undefined}
							data-rmk={'round' in item ? '' : undefined}
							data-fresh={'turn' in item && fresh.has(item.key) ? '' : undefined}
						>
							{#if 'round' in item && item.label}
								<!-- ENC-NGNOW-003 (now.md §6): on Now the round labels are headings. -->
								<h4 class="lbl">{item.label}</h4>
							{:else if 'round' in item}
								<!-- G-20 §3: a light rule, not a heading or a stop for focus. -->
								<div class="rmk" role="separator" aria-label={t.line.round(item.round)}>
									<span aria-hidden="true">{t.line.round(item.round)}</span>
								</div>
								{#if hint && item.key === firstMarker}<p class="rhint">{t.line.roundHint}</p>{/if}
							{:else}
								{@const turn = item.turn}
								{@const i = item.i}
								<LineRow
									words={LINE_ROW_WORDS}
									turn={turn}
									me={party.me?.singerId}
									context="everyone"
									can={ownOnly(turn)
										? { ...canFor(turn.mine, caps, online, turn.id === held, true), reorder: 'yes' }
										: canFor(turn.mine, caps, online, turn.id === held, turn.singer.id === meId)}
									lock={lock}
									index={i}
									count={everyone.length}
									min={heldAt >= 0 && i > heldAt ? heldAt + 1 : 0}
									grips={online && (caps.line === 'yes' || (now && mineIds.length > 0))}
									onmove={ownOnly(turn) ? moveOwn : move}
									onsay={say}
									roundOf={roundOfMove(turn.id)}
									songLink={yours(turn)}
									flat={flat}
									now={now}
									away={turn.mine ? awayAt(i) : undefined}
									gripShown={hostMode}
									onremove={(id) => remove(id, 'everyone')}
									onplaynext={playNext}
									onmenu={personMenu}
									onswap={(id) => void startSwap(id, turn.song.title)}
									onretry={() => void remake(turn.song.id)}
									onheld={openCantMake}
								/>
							{/if}
						</li>
					{/each}
				</ol>
			{:else}
				<div class="empty" class:flat={flat}>
					{#if !grabs.length}
						<p>{t.line.empty}</p>
						<!-- The prototype's empty line offers a song while one plays or before the night starts; with nothing
						  on, the Now card above offers it instead. -->
						{#if party.now || party.room?.started === false}
							<Button variant="primary" size="action" block={!wide} onclick={findSong}
								><Browse aria-hidden="true" />{t.line.findSong}</Button
							>
						{/if}
					{:else}
						<section class="grabs" data-region="line-grabs" aria-labelledby="line-grabs-h">
							<h4 id="line-grabs-h">{t.room.turns.grabs.label}</h4>
							<ul>
								{#each grabs as song (song.songId)}
									<li>
										<button
											type="button"
											aria-label={t.line.grabAria(song.title)}
											disabled={!online}
											onclick={() => adder.add({ id: song.songId, title: song.title, state: 'ready' })}
										>
											<span data-song-meta
												><b>{song.title}</b>{#if song.artist}<small>{song.artist}</small>{/if}</span
											>
											<Plus aria-hidden="true" />
										</button>
									</li>
								{/each}
							</ul>
						</section>
					{/if}
				</div>
			{/if}
		{:else if mine.length}
			{#if outN && (lined || !outShown)}
				<div class="out" data-region="line-out">
					{#if lined}
						<p><b>{t.line.outSome(outN)}</b></p>
					{:else}
						<p><b>{t.line.out}</b> {t.line.outKept}</p>
					{/if}
					<span
						><Button variant="secondary" size="tap" offline={!online} onclick={stepIn}>{t.line.getBackIn}</Button></span
					>
				</div>
			{/if}
			<ol class="rows" class:flat={now} class:now={now} data-view="mine" bind:this={rowsEl}>
				{#each mine as turn, i (turn.id)}
					<li>
						<LineRow
							words={LINE_ROW_WORDS}
							turn={turn}
							me={party.me?.singerId}
							context="mine"
							can={canMine(online, !!party.turns.get(turn.id)?.out, turn.singer.id !== meId)}
							laterLabel={now ? nowSub(turn.id) : sub(turn.id)}
							flat={flat}
							now={now}
							gripShown={hostMode}
							index={i}
							count={lined}
							onmove={moveMine}
							onsay={say}
							songLink={yours(turn)}
							onremove={(id) => remove(id, 'mine')}
							onmenu={mineMenu(i)}
							onswap={(id) => void startSwap(id, turn.song.title)}
							onretry={() =>
								// #5328: a turn whose song failed on stage tries it again as G-25 does; one that can't be made remakes it.
								turn.status === 'picking'
									? void ops()?.run({ op: 'turn.retry', turnId: turn.id })
									: void remake(turn.song.id)}
							onheld={openCantMake}
						/>
					</li>
				{/each}
			</ol>
			<!-- app.js's `.btn.btn-ghost.btn-block`: the action height, as the drawer's other block buttons. -->
			<Button variant="secondary" block onclick={findSong}><Plus aria-hidden="true" />{t.line.addAnother}</Button>
		{:else}
			<div class="empty">
				<p>{t.line.mineEmpty}</p>
				<span><Button variant="primary" size="action" onclick={findSong}>{t.line.findSong}</Button></span>
			</div>
		{/if}
	</Loading>
	<p class="vh" aria-live="polite" data-region="line-live">{said}</p>
</TheLine>

{#if rowSheet.component && rowId && party.room !== null}
	<rowSheet.component
		open={true}
		turn={rowTurn}
		place={rowPlace}
		first={heldAt >= 0 && rowAt > heldAt ? heldAt + 2 : 1}
		can={rowTurn
			? canFor(rowTurn.mine, caps, online, rowTurn.id === held, rowTurn.singer.id === meId)
			: canMine(online)}
		meId={meId}
		onplaynext={fromSheet(() => rowTurn && playNext(rowTurn.id))}
		onremove={fromSheet(() => rowTurn && remove(rowTurn.id, 'everyone'))}
		onremoveperson={() => rowTurn && askRemovePerson(rowTurn)}
		onlocked={() => openLocked('people')}
		onclose={closeRoomSheet}
	/>
{/if}

{#if confirm.component && rmPerson}
	<confirm.component
		bind:open={rmOpen}
		title={t.line.rmPersonTitle(rmPerson.name)}
		body={t.line.rmPersonBody(rmPerson.name)}
		confirmLabel={t.line.menuRemove}
		icon={Close}
		offline={!online}
		onconfirm={removePerson}
		oncancel={() => (rmOpen = false)}
		onlocked={() => openLocked(rmLocked)}
	/>
{/if}

<style>
	/* A swiped row's Remove is clipped at the list's edge, with room for its glow (G-20 §3). */
	.rows {
		display: grid;
		gap: var(--enc-space-2xs);
		margin: 0;
		padding: 0;
		list-style: none;
		overflow-x: clip;
		overflow-clip-margin: var(--enc-space-2xs);
	}
	/* G-20 §3 round marker (#5675): "Round 2" at the place column's edge, then a hairline; no fill, no icon. */
	.rmk {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		min-height: var(--enc-space-lg);
		padding: 0 var(--enc-space-3xs) 0 var(--enc-space-sm);
		font-size: var(--enc-font-size-phone-min);
		font-weight: var(--enc-font-weight-semibold);
		color: var(--enc-color-text-secondary);
		white-space: nowrap;
	}
	.rmk::after {
		content: '';
		flex: 1;
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.rhint {
		margin: calc(var(--enc-space-2xs) * -1) 0 0;
		padding: 0 var(--enc-space-3xs) 0 var(--enc-space-sm);
		font-size: var(--enc-font-size-phone-min);
		color: var(--enc-color-text-secondary);
	}
	/* G-20 §9: a new pick rises in, with the add ring for 2 s, gone with no fade; under reduced motion, the ring only. */
	[data-fresh] :global([data-line-row]) {
		box-shadow: 0 0 0 var(--enc-border-line) var(--enc-color-accent-add);
		animation: slot-in var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	@keyframes slot-in {
		from {
			opacity: 0;
			transform: translateY(var(--enc-space-base));
		}
	}
	@media (prefers-reduced-motion: reduce) {
		[data-fresh] :global([data-line-row]) {
			animation: none;
		}
	}
	:global(html[data-motion='reduce']) [data-fresh] :global([data-line-row]) {
		animation: none;
	}
	.empty,
	.out {
		display: grid;
		gap: var(--enc-space-md);
		padding: var(--enc-space-xl);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-sunken);
		color: var(--enc-color-text-secondary);
	}
	.out {
		padding: var(--enc-space-md);
		border: 0;
	}
	.empty p,
	.out p {
		margin: 0;
	}
	/* G-20 §3: the invite banner, full width over the rows, in the ok plate. */
	.invite {
		appearance: none;
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		width: 100%;
		min-height: var(--enc-size-row);
		margin-bottom: var(--enc-space-2xs);
		padding: var(--enc-space-md);
		border: var(--enc-border-line) solid var(--enc-color-status-ok-fg);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-status-ok-plate);
		color: var(--enc-color-text-primary);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.invite > span:not(.chev) {
		display: grid;
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.invite small {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.invite :global(svg) {
		flex: none;
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		color: var(--enc-color-status-ok-fg);
	}
	/* The › is drawn, not written, as RoomRow's; in the box of the prototype's small icon, so the text wraps as its. */
	.chev {
		flex: none;
		width: var(--enc-space-xs);
		height: var(--enc-space-xs);
		margin-inline: calc((var(--enc-size-icon-sm) - var(--enc-space-xs)) / 2);
		border-top: var(--enc-border-tube) solid currentColor;
		border-right: var(--enc-border-tube) solid currentColor;
		transform: rotate(45deg);
	}
	.out b {
		color: var(--enc-color-text-primary);
	}
	/* Wide (r6 `.line`): the song on stage with its pink edge, then small-caps labels with no rule; the invite a raised
	   plate whose two answers share a row. */
	.live,
	.wv p {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		margin: 0;
	}
	.live {
		min-height: var(--enc-size-row);
		padding: var(--enc-space-3xs) var(--enc-space-sm);
		border-radius: var(--enc-radius-row);
		box-shadow: inset var(--enc-border-tube-lit) 0 0 var(--enc-color-accent-primary);
	}
	/* Yours on stage: lit as your rows are (LineRow's `.row.flat.mine`). */
	.live.me {
		background: var(--enc-color-surface-pressed);
	}
	.live :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-accent-primary-tube);
	}
	.live span,
	.wv p {
		display: grid;
		min-width: 0;
	}
	.live small,
	.wv small {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.rl,
	.rows.flat .rmk {
		margin: 0;
		padding: 0 var(--enc-space-sm);
		font-size: var(--enc-font-size-phone-min);
		font-weight: var(--enc-font-weight-regular);
		letter-spacing: var(--enc-font-tracking-caps);
		text-transform: uppercase;
		color: var(--enc-color-text-secondary);
	}
	.rows.flat .rmk {
		padding-top: var(--enc-space-sm);
	}
	.rows.flat .rmk::after {
		content: none;
	}
	.rl.warn {
		color: var(--enc-color-status-warn-fg);
	}
	/* Now (ENC-NGNOW-003, the prototype's `.rows`): the rows run to the page's edges, a hairline between them and none
	   under a label; the labels in the sign face's small caps, dim. */
	.rows.now {
		gap: 0;
		margin-inline: calc(-1 * var(--enc-space-base));
	}
	.rows.now > li + li:not(:has(.lbl)) {
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.rows.now > li:has(.lbl) + li {
		border-top: 0;
	}
	.lbl {
		margin: 0;
		padding: var(--enc-space-md) var(--enc-space-base) var(--enc-space-3xs);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-caps);
		font-weight: var(--enc-font-weight-regular);
		letter-spacing: var(--enc-font-tracking-caps);
		text-transform: uppercase;
		color: var(--enc-color-text-dim);
	}
	.rows.now > li:first-child .lbl,
	.lbl.head {
		padding-top: var(--enc-space-2xs);
	}
	/* Over the song on stage, in the page's own padding. */
	.lbl.head {
		padding-inline: 0;
	}
	.live.now {
		margin-inline: calc(-1 * var(--enc-space-base));
		padding-inline: var(--enc-space-base);
		border-radius: 0;
	}
	.wv {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--enc-space-xs);
		padding: var(--enc-space-sm);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-raised);
	}
	.wv p {
		grid-column: 1 / -1;
		font-size: var(--enc-font-size-phone-small);
	}
	.wv small {
		font-size: var(--enc-font-size-phone-min);
	}
	.wv > :global(*:not(p)) {
		min-width: 0;
	}
	.empty.flat {
		justify-items: start;
		padding: var(--enc-space-md) var(--enc-space-sm);
		border: 0;
		background: none;
		color: var(--enc-color-text-primary);
	}
	/* #1535's Up for grabs: up to three songs, one tap each. */
	.grabs {
		display: grid;
		gap: var(--enc-space-xs);
	}
	.grabs h4 {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.grabs ul {
		display: grid;
		gap: var(--enc-space-2xs);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.grabs button {
		appearance: none;
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		width: 100%;
		min-height: var(--enc-size-row);
		padding: var(--enc-space-sm) var(--enc-space-md);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.grabs button:disabled {
		cursor: not-allowed;
		opacity: var(--enc-opacity-muted);
	}
	.grabs button > span {
		display: grid;
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.grabs small {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.grabs :global(svg) {
		flex: none;
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
	}
</style>
