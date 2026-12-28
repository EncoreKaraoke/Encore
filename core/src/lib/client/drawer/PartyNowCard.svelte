<!-- G-27 and H-05 in the drawer's song card: NowCard wired to the party store. Reactions for everyone but the singers,
  one react op per tap; the singer's ripple; none of it when the room turned reactions off. The playback row (H-05):
  Pause/Resume, Restart and Skip as room capabilities with their toasts and Undo, End song on your own song behind
  its confirm, the "Only the singer" rule, a locked control opening C-24's sheet, and the compact card at The line. -->
<script lang="ts" module>
	import { mountTarget, NO_TARGET, observeShown, transportTarget, type TransportTarget } from '$lib/transport-target';

	/* Feature 04, one skip per tap: for a second after the song on stage changes, Skip still names the one before, so
	   the server refuses a second tap of a double tap rather than skipping the next singer (`$lib/transport-target`).
	   One for every card, so a card mounted on the change keeps the window: on Now, the song after a skip can make your
	   turn lead, and Now's row for the song (`slim`) takes over from the card the tap was on (#5906). Plain, not
	   $state: only the tap reads it. */
	let target: TransportTarget = NO_TARGET;
	/** Cards on screen, and when the last one left (`mountTarget`). */
	let cards = 0;
	let goneAt = Number.NEGATIVE_INFINITY;
</script>

<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { roomReactionOf } from '$lib/party/derive';
	import { ownsControl, type RoomControl, type RoomOp, type TurnPart } from '$lib/contract';
	import { ops } from '$lib/client/shell/session';
	import { togglePause } from '$lib/client/shell/pause';
	import { leaveDrawer } from '$lib/client/shell/history.svelte';
	import { device } from '$lib/client/device.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';
	import { nowViewOf, toFixOf } from '$lib/client/nowbar/from-party';
	import { playheadSec } from '$lib/playhead';
	import type { Reaction } from '$lib/client/cheer/ReactionsAccordion.svelte';
	import { lockViewOf } from '$lib/client/host/lock';
	import { openLocked } from '$lib/client/host/locked.svelte';
	import { staleNotice } from '$lib/phrasing/stale-phrasing';
	import { capOf, cardCompact, skipActionOf } from './controls';
	import NowCard from './NowCard.svelte';
	import { cheerRefusal } from '$lib/client/cheer/useCheerCooldown.svelte';
	import { sendCheer } from '$lib/client/cheer/send';
	import { buzzClap } from '$lib/client/turn/buzz.svelte';
	import Skip from '$lib/components/enc/icons/Skip.svelte';
	import type { Span } from '$lib/lyric-gaps';
	import { turnLyrics } from '$lib/client/turn/singing';
	import { gapAt, spansOfLines, type GapView } from '$lib/client/turn/breaks';
	import { skipGap } from '$lib/client/shell/skip-gap';
	import BreakStrip from './BreakStrip.svelte';
	import NowSound from '$lib/client/now/NowSound.svelte';
	import NowRange from '$lib/client/now/NowRange.svelte';
	import { Button } from '$lib/components/ui/button';

	/** ENC-NGNOW-001: on Now, the card is the page's unboxed block with Key and Guide (ENC-NGNOW-002). `ask`: Now in
	 *  place on the canvas (ENC-NGW-003), where Restart asks under the transport first and `status` is your line under
	 *  the byline. `slim`: on Now, the song's one row over your turn's card (ENC-NGNOW-004). */
	let {
		page: onNow = false,
		ask = false,
		slim = false,
		status
	}: { page?: boolean; ask?: boolean; slim?: boolean; status?: string } = $props();

	// One clock tick a second while visible, for the progress and the room's reaction window, on core's clock (#3586).
	let nowMs = $state(party.serverNow());
	$effect(() => {
		const id = setInterval(() => {
			if (document.visibilityState === 'visible') nowMs = party.serverNow();
		}, 1000);
		return () => clearInterval(id);
	});

	const now = $derived(
		nowViewOf(party.now, { person: (id) => party.personView(id), song: (id) => party.songView(id) })
	);
	const meId = $derived(party.me?.singerId);
	// The song on stage is this phone's singer's or their duet partner's, even when it failed (G-25: your turn waits
	// under Discover's plate): the card keeps your own song's cheers line (End song is `sings`), as the prototype's does, though
	// your status reads not singing then (G-18).
	const onStage = (id: string | undefined) =>
		!!id && !!party.now && (party.now.singer.singerId === id || party.now.partner?.singerId === id);
	const mine = $derived(onStage(meId));
	// End song and the transport are the singer's; a joined partner skips and pauses as the room does (DL-OWN-11, #5337).
	const sings = $derived(!!meId && party.now?.singer.singerId === meId);
	const part: TurnPart = $derived(sings ? 'singer' : mine ? 'partner' : null);
	const myName = $derived((meId && party.people.get(meId)?.firstName) || t.state.someone);
	const isHost = $derived(!!meId && party.room?.host?.by.singerId === meId);
	const names = $derived.by(() => {
		if (!now) return '';
		const lead = now.singer.id === meId ? t.singer.you : now.singer.firstName;
		if (!now.partner) return lead;
		return t.nowbar.duet(lead, now.partner.id === meId ? t.singer.you : now.partner.firstName);
	});
	const upNext = $derived.by(() => {
		const next = party.nextUp ? party.turns.get(party.nextUp.turnId) : null;
		if (!next) return null;
		// "You are up next.": your own turn says You, which takes "are" as two names do.
		const name = (id: string) => (id === meId ? t.singer.you : party.people.get(id)?.firstName);
		const b = next.partner ? name(next.partner.singerId) : undefined;
		const mine = next.singer.singerId === meId || next.partner?.singerId === meId;
		return { names: t.cheer.names(name(next.singer.singerId) ?? '', b), many: !!b || mine };
	});
	// #2980: an idle room with a ready turn (it waits behind a between-songs card, #5264) gets the old dock's Play: the
	// server's `play` ends the card and starts the next ready song. A turn reads `queued` only once its song is ready (`preparing`
	// while it is made, room-snapshot.ts); `Turn.ready` is the singer's "I'm ready" (D-37), not the song's.
	const canStart = $derived(!party.now && party.lineOrder.some((id) => party.turns.get(id)?.status === 'queued'));
	const cheers = $derived({
		count: party.cheers.people,
		names: party.cheers.cheering.length ? t.cheer.names(party.cheers.cheering[0]!, party.cheers.cheering[1]) : ''
	});
	const online = $derived(party.connection === 'online');
	const started = $derived(party.room?.started !== false);
	// G-27 §4 (#5133): nothing to cheer while the song waits for its singer's Start; the server refuses it too.
	const reactions = $derived<'on' | 'off' | 'offline'>(
		party.room?.settings.tvOnScreen.cheers === false || party.now?.state === 'intro' ? 'off' : online ? 'on' : 'offline'
	);
	// R3-05: no pulse while the drawer was opened at The line.
	const roomReaction = $derived(page.state.drawer === 'line' ? null : roomReactionOf(party.cheers.recent, nowMs));

	// 01 §4.5: +4 stays open or closed for the session.
	const RX_KEY = 'enc-drawer-rx';
	let rxOpen = $state(readOpen());
	function readOpen(): boolean {
		try {
			return sessionStorage.getItem(RX_KEY) === '1';
		} catch {
			return false;
		}
	}
	$effect(() => {
		try {
			sessionStorage.setItem(RX_KEY, rxOpen ? '1' : '0');
		} catch {
			// private mode: it opens closed next time
		}
	});

	// C-DRW-05: compact at The line on a short or large-text screen; ▾ opens it for this drawer only.
	let expanded = $state(false);
	let innerHeight = $state(typeof window === 'undefined' ? 800 : window.innerHeight);
	let wrap = $state<HTMLElement | null>(null);
	$effect(() => {
		if (!page.state.drawer) expanded = false;
	});
	const compact = $derived(
		!onNow &&
			cardCompact({
				at: page.state.drawer ?? 'song',
				on: !!party.now && started,
				expanded,
				innerHeight
			})
	);
	async function expand() {
		expanded = true;
		await tick();
		// §6: focus the first playback button.
		wrap?.querySelector<HTMLElement>('.pbb:not(:disabled)')?.focus();
	}

	const cap = (control: RoomControl, gap = false) =>
		capOf(control, {
			online,
			playing: !!party.now,
			started,
			part,
			caps: party.me?.capabilities ?? {},
			gap
		});

	// Without the host's row yet, the locked name reads "locked by the host" (DL-BLD-49).
	const lock = $derived(lockViewOf(party.room?.host ?? null, (id) => party.personView(id), nowMs));

	function react(kind: Reaction) {
		// D-06: one op per tap; the count is the server's, never bumped here.
		// A refusal is silent (G-27 §5, #4972); the server's cooldown rests the button too.
		if (!party.now) return;
		if (kind === 'clap') buzzClap();
		ops()?.run({ op: 'react', turnId: party.now.turnId, kind }, { refusalCopy: cheerRefusal });
	}

	/** §6: a playback op whose toast lands on the ack, with the TV's line and its Undo while the song is unchanged. */
	function play(op: RoomOp, message: string | (() => string), tv: string, inverse?: RoomOp) {
		const turnId = party.now?.turnId;
		ops()?.run(op, {
			message,
			tv,
			inverse,
			inverseWhile: () => !!turnId && party.now?.turnId === turnId
		});
	}
	// The asked song's turn: a new song on stage drops the ask.
	let asking = $state<string | null>(null);
	function restart() {
		const n = party.now;
		if (!n) return;
		if (ask && asking !== n.turnId) return void (asking = n.turnId);
		asking = null;
		const at = Math.floor(playheadSec(n, party.serverNow()));
		play({ op: 'play.restart' }, t.toast.restarted(now?.song.title ?? ''), t.notice.restart({ by: myName }), {
			op: 'play.seek',
			turnId: n.turnId,
			toSec: at
		});
	}
	// AR-08: End song's confirm loads on the tap that opens it; an event sheet, no history entry (AR-34). A locked
	// control's tap toasts who locked it (`openLocked`, AT-SET-23).
	const endSheet = lazySheet('end-song', () => import('$lib/components/enc/sheet/Confirm.svelte'));

	let endOpen = $state(false);
	$effect(() => {
		const now = untrack(() => party.now?.turnId ?? null);
		if (cards++ === 0) target = mountTarget(target, now, performance.now(), goneAt);
		return () => {
			if (--cards === 0) goneAt = performance.now();
		};
	});
	$effect(() => {
		target = observeShown(target, party.now?.turnId ?? null, performance.now());
	});
	const skipRule = () =>
		toast.action(t.toast.skipRule, {
			label: t.room.turns.title,
			onaction: () => void leaveDrawer('/room/turns')
		});
	function skip() {
		const n = party.now;
		if (!n) return;
		const turnId = transportTarget(target, performance.now()) ?? n.turnId;
		const action = skipActionOf({ mine: sings, whoCanSkip: party.room?.settings.whoCanSkip, isHost });
		if (action === 'end') void endSheet.load().then((s) => s && (endOpen = true));
		else if (action === 'rule') skipRule();
		// The Undo token comes with the ack (D-38); when your own turn starts next there is none, and no Undo.
		else
			ops()?.run(
				{ op: 'play.skip', turnId },
				{
					// A duet's toast names both singers, as its byline does (H-05 §5).
					message: t.toast.skipped(
						now?.partner ? t.nowbar.duet(now.singer.firstName, now.partner.firstName) : (now?.singer.firstName ?? ''),
						now?.song.title ?? ''
					),
					tv: t.notice.skip({ by: myName }),
					// A skip that named the last song, in the old dock's words (`staleNotice`): "Tap again to skip this
					// one", and nothing when it lands on your own new turn (IN-02; "You're up" says the rest). A rule that
					// changed under the tap is the rule's own toast, Turns and all (#5311). Read off the store as the reply
					// lands: the card tapped may be gone by then, as Now's row for a song is once your turn leads (#5906).
					refusalCopy: (code) =>
						code === 'stale'
							? staleNotice('skip', { ownTurn: onStage(party.me?.singerId), idle: !party.now })
							: code === 'not_yours'
								? (skipRule(), null)
								: undefined
				}
			);
	}
	async function endMine() {
		if (party.now) ops()?.run({ op: 'play.end-mine', turnId: party.now.turnId });
	}

	// #5676 H-05 §3: the Instrumental strip, from the doc of the song on stage, read here as the singer's phone reads it
	// (`turnLyrics`). Not for the singer, whose Skip is the Singing sheet's (G-24).
	let spans = $state.raw<Span[]>([]);
	const lyricsUrl = $derived(sings ? null : (party.now?.lyricsUrl ?? null));
	$effect(() => {
		const id = party.now?.turnId;
		spans = [];
		if (!id || !lyricsUrl) return;
		const ctl = new AbortController();
		void turnLyrics(id, ctl.signal).then((got) => {
			if (!ctl.signal.aborted) spans = spansOfLines(got);
		});
		return () => ctl.abort();
	});
	const brk = $derived(
		party.now && !compact ? gapAt(spans, party.now.durationSec, playheadSec(party.now, nowMs)) : null
	);
	// A joined partner's intro or solo skip is their own (`ownsControl`), so "Only the singer" doesn't hold it.
	const skipBreak = (v: GapView) =>
		!ownsControl('skip', part, { gap: v.part !== 'outro' }) &&
		skipActionOf({ mine: false, whoCanSkip: party.room?.settings.whoCanSkip, isHost }) === 'rule'
			? skipRule()
			: skipGap(v, (code) => (code === 'not_yours' ? (skipRule(), null) : undefined));
</script>

{#snippet strip()}
	{#if asking && asking === party.now?.turnId}
		<div class="ask" role="group" aria-label={t.room.playback.restart}>
			<p>{t.turn.singing.restartAsk(now?.song.title ?? '')}</p>
			<Button variant="secondary" size="tap" onclick={() => (asking = null)}>{t.state.cancel}</Button>
			<Button variant="secondary" size="tap" class="yes" onclick={restart}>{t.room.playback.restart}</Button>
		</div>
	{/if}
	{#if brk}
		<BreakStrip
			gap={brk}
			canSkip={cap('skip', brk.part !== 'outro')}
			lock={lock}
			onskip={skipBreak}
			onlocked={() => openLocked('skip')}
		/>
	{/if}
{/snippet}

{#snippet sound()}<NowSound cap={cap('sound')} lock={lock} />{#if party.now}<NowRange
			range={party.songs.get(party.now.songId)?.range}
			keyShift={party.now.keyShift}
		/>{/if}{/snippet}

<svelte:window bind:innerHeight={innerHeight} />

<div class="wrap" bind:this={wrap}>
	<NowCard
		now={now}
		names={names}
		elapsedSec={playheadSec(party.now, nowMs)}
		mine={mine}
		sings={sings}
		pre={party.room?.started === false}
		toFix={toFixOf(party.room, device.hiddenOn(party.room?.nightId))}
		upNext={upNext}
		compact={compact}
		cheers={cheers}
		bind:rxOpen={rxOpen}
		reactions={reactions}
		roomReaction={roomReaction}
		playback={{
			canRestart: cap('playback'),
			canPause: cap('playback'),
			// H-05 §5 Offline (#5089 item 3): your own End song waits with Restart and Pause.
			canSkip: sings ? (online ? 'yes' : 'offline') : cap('skip'),
			lock,
			// Lean: before the party the card's "Party not started" says why, so the row has no note of its own.
			// S-01 §6 (#5348): the banner says "Reconnecting…"; the row says what a tap would.
			...(!online ? { disabledReason: t.state.conn.tapToast } : {}),
			onrestart: restart,
			ontogglepause: togglePause,
			onskip: skip,
			onlocked: (c) => openLocked(c === 'skip' ? 'skip' : 'playback')
		}}
		onreact={react}
		onfind={() => void goto(resolve('/search'))}
		onsetup={() => void leaveDrawer('/room')}
		onplay={canStart && online ? () => ops()?.run({ op: 'play.resume' }) : undefined}
		onexpand={expand}
		strip={strip}
		page={onNow}
		slim={slim}
		sound={onNow ? sound : undefined}
		recentCheers={party.me?.recentCheers}
		oncheer={onNow ? sendCheer : undefined}
		onmorecheers={onNow ? () => void goto(resolve('/now/cheers')) : undefined}
		status={status}
	/>
</div>

{#if endSheet.component}
	<endSheet.component
		bind:open={endOpen}
		title={t.confirm.endSong.title}
		body={t.confirm.endSong.body(!!party.nextUp)}
		confirmLabel={t.confirm.endSong.yes}
		icon={Skip}
		offline={!online}
		onconfirm={endMine}
		oncancel={() => (endOpen = false)}
	/>
{/if}

<style>
	.wrap {
		display: contents;
	}
	/* r6's `spot-now-restart`: the ask under the transport, behind a hairline, its two buttons one height. The ask wraps,
	   never clips. */
	.ask {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-sm);
		padding-top: var(--enc-space-sm);
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.ask p {
		flex: 1 1 12rem;
		margin: 0;
	}
	.ask :global(.yes) {
		color: var(--enc-color-accent-primary);
	}
</style>
