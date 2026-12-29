<!-- ENC-NGW-004 (wide.md "The band is the turn", AT-W-11 to AT-W-14): the band's turn shapes' head and actions, where
  the phone opens /turn. The ops are /turn's and On deck's own: I'm ready is `turn.ready`, Not yet waits a turn
  (`letOthersFirst`), Sing another and Pick another are the swap, Start now is `play.resume`, End it is
  `play.end-mine` (asked in the band, not a sheet), Try again is `turn.retry` (or a remake when the song can't be
  made). The head opens Now in place, as the band's song does. ENC-NGNOW-004 (#5906): on Now (`on="now"`) the same
  head is the page's turn heading and the actions sit under it, the first one full width; Now's rows below have Let
  others go first, so Not yet is the band's alone. `upafter` (#6237) is "You're up after this" and the song's time
  left, with no actions. After your song on Now (now-b-after): Find a song, then Save to a playlist for it. Partner
  not ready on Now (now-up-partner): the song with the other singer, "<name> isn't ready.", Start anyway and Move us
  later. Ready on Now (now-next-ready): "Ready. Waiting for <singer on stage>." and /turn's I'm not ready after all. -->
<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import { formatClock } from '$lib/clock';
	import { playheadSec } from '$lib/playhead';
	import { countdownFor } from '$lib/client/turn/countdown';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { Button } from '$lib/components/ui/button';
	import { ops } from '$lib/client/shell/session';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { openNowInPlace, openSaveSheet } from '$lib/client/shell/history.svelte';
	import { connectionBanner } from '$lib/client/state/useConnectionBanner.svelte';
	import { deckTurnId } from '$lib/client/turn/PartyDeck.svelte';
	import { letOthersFirst } from '$lib/client/drawer/line';
	import { startSwap, startTurnSwap } from '$lib/client/songs/swap.svelte';
	import { failedTurnOf, nextReadyOf, singInstead } from '$lib/client/turn/failed';
	import { cantTurnOf, otherSinger, type TurnScreen } from '$lib/client/turn/turnState';
	import { markEndedMine, unmarkEndedMine } from '$lib/client/turn/handoff';
	import { remake } from '$lib/client/song/remake';
	import type { ErrorCode } from '$lib/party/phone-view';
	import type { NowTurn } from '$lib/client/now/now-turn';

	let {
		shape,
		screen,
		asking = false,
		onkeep,
		on = 'band',
		children
	}: {
		/** The band's controls between the head and the actions (You're up's and On deck's Key and Guide); on Now, what
		 *  follows the actions (your song). */
		children?: Snippet;
		shape: NowTurn;
		on?: 'band' | 'now';
		screen: TurnScreen;
		/** Singing's Skip asked: "End <song>? · It still counts", Keep singing / End it. */
		asking?: boolean;
		onkeep: () => void;
	} = $props();

	const w = t.wide.turn;
	const offline = $derived(connectionBanner.showFor === 'offline');
	const quietStale = (code: ErrorCode) => (code === 'stale' ? null : undefined);
	const now = $derived(party.now);
	const live = $derived((now && party.songView(now.songId)?.title) ?? '');

	const onNow = $derived(on === 'now');
	// Up after this (#6237): the song on stage's time left, a tick a second while it shows.
	let nowMs = $state(party.serverNow());
	$effect(() => {
		if (shape !== 'upafter') return;
		const id = setInterval(() => (nowMs = party.serverNow()), 1_000);
		return () => clearInterval(id);
	});
	const leftClock = $derived(now ? formatClock(Math.max(0, now.durationSec - playheadSec(now, nowMs))) : '');

	// On deck (G-23's turn).
	const deckId = $derived(shape === 'next' || shape === 'prep' ? (deckTurnId() ?? undefined) : undefined);
	const deckTurn = $derived(deckId ? party.turns.get(deckId) : undefined);
	const deckTitle = $derived((deckId && party.turnView(deckId)?.song.title) || '');
	/** The one op in flight, so its own button shows it (G-25 §4's `pending`). */
	let pending = $state<'ready' | 'later' | 'start' | 'retry' | 'swap' | null>(null);
	function setReady(ready: boolean): void {
		if (!deckId || pending) return;
		pending = 'ready';
		const id = deckId;
		const sent = ops()?.run(
			{ op: 'turn.ready', turnId: id, ready },
			{
				apply: () => party.patchTurn(id, { ready }),
				...(ready ? { message: t.chips.tag.ready } : {}),
				onSettled: () => void (pending = null)
			}
		);
		if (!sent) pending = null;
	}
	// Ready, waiting on Now (now-next-ready): /turn's ready tag, who it waits for being the singer on stage (else the TV).
	const readyOnNow = $derived(onNow && shape === 'next' && !!deckTurn?.ready);
	const stageName = $derived((now && party.personView(now.singer.singerId)?.firstName) || '');
	function notYet(): void {
		if (!deckId || pending) return;
		pending = 'later';
		const sent = letOthersFirst(
			deckId,
			party,
			(op, o) => ops()?.run(op, o),
			(s) => toast.info(s),
			() => void (pending = null)
		);
		if (!sent) pending = null;
	}

	// You're up: /turn's count for the turn (countdownFor keeps one per turn), caught up to the server's `introUntil`,
	// and its one Start at 0. Start now is not optimistic: the band changes with the `playback` delta.
	const count = $derived(
		shape === 'up' && now && now.state === 'intro'
			? countdownFor(now.turnId, party.room?.settings?.autoStartSec ?? 5)
			: null
	);
	let left = $state<number | null>(null);
	$effect(() => {
		const c = count;
		left = c?.left ?? null;
		if (!c) return;
		const catchUp = () => {
			const until = party.now?.introUntil;
			if (until) c.catchUp(Math.ceil((Date.parse(until) - party.serverNow()) / 1000), until);
			left = c.left;
		};
		untrack(catchUp);
		const id = setInterval(() => {
			const due = c.step({ offline, other: screen === 'partner' || document.hidden });
			catchUp();
			if (due && party.connection === 'online') start();
		}, 1_000);
		return () => clearInterval(id);
	});
	function start(): void {
		if (pending || offline) return;
		pending = 'start';
		const sent = ops()?.run({ op: 'play.resume' }, { refusalCopy: quietStale, onSettled: () => void (pending = null) });
		if (!sent) pending = null;
	}

	// Partner not ready on Now (now-up-partner): the other singer isn't here. Start anyway is Start now; Move us later
	// is /turn's (`line.let-others-first`, not optimistic), and Now follows the line.
	const partnerOut = $derived(onNow && shape === 'up' && screen === 'partner');
	const mate = $derived.by(() => {
		if (!partnerOut || !now) return null;
		const singer = party.personView(now.singer.singerId);
		const partner = now.partner ? party.personView(now.partner.singerId) : null;
		return otherSinger(singer, partner, party.me?.singerId);
	});
	function later(): void {
		if (!now || pending) return;
		pending = 'later';
		const sent = ops()?.run(
			{ op: 'line.let-others-first', turnId: now.turnId },
			{ message: t.toast.duetLater, onSettled: () => void (pending = null) }
		);
		if (!sent) pending = null;
	}

	// Singing's Skip, asked in the band: the after-song says "ended early", so it's marked on send (SingingHost's).
	function endMine(): void {
		onkeep();
		if (!now) return;
		const id = now.turnId;
		markEndedMine(id);
		ops()?.run(
			{ op: 'play.end-mine', turnId: id },
			{ refusalCopy: quietStale, onSettled: (ok) => void (ok || unmarkEndedMine(id)) }
		);
	}

	// Couldn't play (G-25): the failed turn, as /turn finds it, another ready song of yours, and the one retry.
	const failId = $derived(
		shape !== 'failed'
			? null
			: screen === 'cant'
				? cantTurnOf({ now: party.now, turns: party.turns, lineOrder: party.lineOrder })
				: failedTurnOf(screen === 'failed' ? (now?.turnId ?? null) : null, party.lineOrder, party.turns)
	);
	const failSongId = $derived(screen === 'failed' ? now?.songId : failId ? party.turns.get(failId)?.songId : undefined);
	const failTitle = $derived((failSongId && party.songView(failSongId)?.title) || '');
	const cant = $derived(screen === 'cant');
	const failNext = $derived.by(() => {
		if (!failId || !failSongId) return null;
		const later = nextReadyOf(
			{ turnId: failId, songId: failSongId },
			party.lineOrder,
			party.turns,
			(s) => party.songView(s)?.state === 'ready'
		);
		const title = later && party.songView(later.songId)?.title;
		return later && title ? { ...later, title } : null;
	});
	const canRetry = $derived(
		cant ? party.turns.get(failId ?? '')?.status !== 'held' : (party.turns.get(failId ?? '')?.retries ?? 0) < 1
	);
	function retry(): void {
		if (!failId || pending) return;
		if (cant) return void (failSongId && remake(failSongId));
		pending = 'retry';
		const sent = ops()?.run(
			{ op: 'turn.retry', turnId: failId },
			{ refusalCopy: quietStale, onSettled: () => void (pending = null) }
		);
		if (!sent) pending = null;
	}
	function swapNext(): void {
		const q = ops();
		if (!failId || !failNext || pending || !q) return;
		pending = 'swap';
		const sent = singInstead(
			(op, o) => q.run(op, o),
			failId,
			failNext,
			() => void (pending = null)
		);
		if (!sent) pending = null;
	}
	function pick(): void {
		if (!failId) return;
		void (cant ? startSwap(failId, failTitle) : startTurnSwap(failId, failTitle));
	}

	// After your song: its title and cheers from your songs tonight (D-17).
	const last = $derived(party.me?.tonight[0]);

	const head = $derived.by((): { big: string; st: string } => {
		if (asking) return { big: w.endAsk(live), st: w.stillCounts };
		switch (shape) {
			// Now's lines leave out the song playing: its row is just above (now.md's now-b-next, -up).
			case 'next':
				return {
					big: t.nowbar.youreNext,
					st: onNow ? w.next('', '', deckTurn?.etaMin ?? null) : w.next(deckTitle, live, deckTurn?.etaMin ?? null)
				};
			case 'prep':
				return { big: t.nowbar.youreNext, st: onNow ? w.stillMaking : w.prep(deckTitle, live) };
			case 'upafter':
				return { big: w.upAfter, st: live ? w.endsIn(live, leftClock) : '' };
			case 'up':
				if (partnerOut && mate) return { big: t.turn.up.label, st: `${live} ${t.turn.up.withMate(mate.firstName)}` };
				return {
					big: t.turn.up.label,
					st: left === null ? (onNow ? '' : live) : onNow ? w.startsSoon : w.startsIn(live)
				};
			case 'failed':
				return { big: w.failed, st: w.keptSpot(failTitle) };
			default:
				return { big: t.nowbar.niceOne(''), st: w.cheers(last?.song.title ?? '', last?.cheers ?? 0) };
		}
	});
	const label = $derived(shape === 'after' ? t.turn.after.label : t.turn.waiting.label);
</script>

{#snippet lines()}
	<span class="big">{head.big}</span>
	<span class="st"
		>{head.st}{#if shape === 'up' && !asking && !partnerOut && left !== null}<b>{left}</b>{/if}</span
	>
{/snippet}

{#if onNow}
	<!-- now.md's `.turn`: the page's turn heading in the sign's lit pink, its line under it. -->
	<h2 class="nturn" data-now-turn={partnerOut ? 'partner' : shape}>{@render lines()}</h2>
	{#if partnerOut && mate}
		<p class="plate" data-region="turn-partner" role="status">{t.turn.up.partnerTitle(mate.firstName)}</p>
	{:else if readyOnNow}
		<p class="plate" data-region="turn-ready" role="status">
			{stageName ? t.turn.deck.readyTag(stageName) : t.turn.deck.readyTagTv}
		</p>
	{/if}
{:else}
	<button type="button" class="bturn" data-band-song aria-label={t.wide.bandSong(head.big)} onclick={openNowInPlace}>
		{@render lines()}
	</button>
	{@render children?.()}
{/if}
<div
	class="bact"
	class:now={onNow}
	class:solo={shape === 'after'}
	role="group"
	aria-label={label}
	hidden={shape === 'upafter'}
>
	{#if asking}
		<Button variant="secondary" size="tap" onclick={onkeep}>{w.keepSinging}</Button>
		<Button variant="danger" size="tap" offline={offline} onclick={endMine}>{w.endIt}</Button>
	{:else if readyOnNow}
		<!-- The plate says ready; the one way back is /turn's own (G-23). -->
		<Button
			variant="secondary"
			size="tap"
			loading={pending === 'ready'}
			offline={offline}
			onclick={() => setReady(false)}>{t.turn.notReady}</Button
		>
	{:else if shape === 'next'}
		<Button
			variant={deckTurn?.ready ? 'secondary' : 'primary'}
			size="tap"
			aria-pressed={!!deckTurn?.ready}
			loading={pending === 'ready'}
			offline={offline}
			onclick={() => setReady(!deckTurn?.ready)}>{t.turn.imReady}</Button
		>
		{#if !onNow}
			<Button variant="secondary" size="tap" loading={pending === 'later'} offline={offline} onclick={notYet}
				>{w.notYet}</Button
			>
		{/if}
	{:else if shape === 'prep' && deckId}
		<Button variant="primary" size="tap" onclick={() => deckId && void startSwap(deckId, deckTitle)}
			>{t.turn.deck.prepSingOther}</Button
		>
	{:else if partnerOut}
		<Button variant="primary" size="tap" loading={pending === 'start'} offline={offline} onclick={start}
			>{t.turn.up.startAnyway}</Button
		>
		<Button variant="secondary" size="tap" loading={pending === 'later'} offline={offline} onclick={later}
			>{t.turn.up.moveLater}</Button
		>
	{:else if shape === 'up'}
		<Button variant="primary" size="tall" loading={pending === 'start'} offline={offline} onclick={start}
			>{w.startNow}</Button
		>
	{:else if shape === 'failed' && failId}
		{#if canRetry}
			<Button variant="primary" size="tap" loading={pending === 'retry'} offline={offline} onclick={retry}
				>{t.state.tryAgain}</Button
			>
		{/if}
		{#if failNext}
			<Button variant="secondary" size="tap" loading={pending === 'swap'} offline={offline} onclick={swapNext}
				>{w.sing(failNext.title)}</Button
			>
		{/if}
		<Button variant="secondary" size="tap" onclick={pick}>{t.line.minePick}</Button>
	{:else if shape === 'after' && onNow}
		<Button variant="primary" size="tap" onclick={() => void goto(resolve('/search'))}>{t.line.findSong}</Button>
		{#if last}
			<Button variant="secondary" size="tap" offline={offline} onclick={() => openSaveSheet(last.songId)}
				>{t.turn.yours.save}</Button
			>
		{/if}
	{/if}
</div>
{#if onNow}{@render children?.()}{/if}

<style>
	.bturn {
		appearance: none;
		display: grid;
		flex: 1 1 auto;
		min-width: 0;
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.big,
	.st {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	.big {
		font-size: var(--enc-font-size-phone-title);
		font-weight: var(--enc-font-weight-bold);
	}
	.st {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.st b {
		color: var(--enc-color-text-primary);
		font-variant-numeric: tabular-nums;
	}
	.bact {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		flex: none;
	}
	/* Now (now.md's `.turn`): the sign font at the phone's heading size, lit as the sign's pink tube; the line wraps. */
	.nturn {
		display: grid;
		gap: var(--enc-space-2xs);
		margin: 0;
		font: inherit;
	}
	.nturn .big,
	.nturn .st {
		white-space: normal;
	}
	.nturn .big {
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-heading);
		letter-spacing: var(--enc-font-tracking-display);
		line-height: var(--enc-font-line-height-snug);
		font-weight: var(--enc-font-weight-regular);
		color: var(--enc-color-accent-primary-tube);
		text-shadow: 0 0 var(--enc-glow-blur-text) var(--enc-color-accent-primary);
	}
	.nturn .st {
		font-size: var(--enc-font-size-phone-body);
	}
	/* Partner not ready (now-up-partner): the wireframe's plate, in the line's out strip's sunken fill. */
	.plate {
		margin: 0;
		padding: var(--enc-space-sm) var(--enc-space-base);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-sunken);
		color: var(--enc-color-text-primary);
		font-size: var(--enc-font-size-phone-body);
	}
	/* Up after this has no action of its own. */
	.bact[hidden] {
		display: none;
	}
	/* The first action full width (I'm ready, Start now, Try again); the others side by side under it. */
	.bact.now {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}
	.bact.now > :global(:first-child),
	.bact.now.solo > :global(*) {
		grid-column: 1 / -1;
	}
</style>
