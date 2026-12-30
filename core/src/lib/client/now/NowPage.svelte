<!-- ENC-NGNOW-001 (next-gen now.md, layout B, NG-035): Now, the page the mini-player pushes. ⌄ top-left closes it (no
  grabber, no swipe-down: NG-023), then the song on stage as an unboxed block with its transport, and Key and Guide
  (ENC-NGNOW-002), then the whole line (ENC-NGNOW-003) and the Room row.
  ENC-NGNOW-004 (#5906): when you're next, up after this, up, after your song, or your song couldn't play, your turn
  leads (NowTurn); out of the line, Get back in follows the song. -->

<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import PartyNowCard from '$lib/client/drawer/PartyNowCard.svelte';
	import PartyLine from '$lib/client/drawer/PartyLine.svelte';
	import PartyRoom from '$lib/client/drawer/PartyRoom.svelte';
	import { party } from '$lib/party/store.svelte';
	import { resolveTurnScreen } from '$lib/client/turn/turnState';
	import { allOut, followYourRow, mineIdsOf } from '$lib/client/drawer/line';
	import { nowFinds } from '$lib/client/shell/history.svelte';
	import { bandShapeOf } from '$lib/client/wide/band-shape';
	import { playheadSec } from '$lib/playhead';
	import { nowTurnCard, nowTurnOf, upAfterLeft } from './now-turn';
	import NowTurn from './NowTurn.svelte';
	import NowReport from './NowReport.svelte';
	import { justSangOf } from '$lib/client/nowbar/PartyNowBar.svelte';
	import { Button } from '$lib/components/ui/button';
	import { ops } from '$lib/client/shell/session';

	// ENC-NGNOW-004 (#5906): your turn's state, as the band and /turn find it, and the server's up-after (#6237).
	const screen = $derived(
		resolveTurnScreen({
			me: party.me?.singerId,
			now: party.now,
			turns: party.turns,
			lineOrder: party.lineOrder,
			people: party.people,
			nextUp: party.nextUp,
			myTurns: party.myTurns,
			afterSong: false
		})
	);
	// A tick a second while told, so the card turns "You're up after this" in the song's last seconds.
	let nowMs = $state(party.serverNow());
	$effect(() => {
		if (!party.me?.upAfter) return;
		const id = setInterval(() => (nowMs = party.serverNow()), 1_000);
		return () => clearInterval(id);
	});
	const upAfterSec = $derived(
		party.now ? upAfterLeft(party.me?.upAfter, party.now, party.now.durationSec - playheadSec(party.now, nowMs)) : null
	);
	const yours = $derived(
		!!party.now &&
			!!party.me &&
			(party.now.singer.singerId === party.me.singerId || party.now.partner?.singerId === party.me.singerId)
	);
	const shape = $derived(
		nowTurnOf(
			bandShapeOf({
				screen,
				preparing: screen === 'deck' && party.turns.get(party.nextUp?.turnId ?? '')?.status === 'preparing',
				// NG-037's "Nice one": the song after your own, as the mini-player tracks it (#5906).
				justSang: justSangOf(party.now?.turnId ?? null, yours),
				// Out only with every song out: one still in the line is a place, and Mine's own strip brings the rest back.
				out: allOut(mineIdsOf(party.lineOrder, party.turns), party.turns)
			}),
			upAfterSec
		)
	);

	function stepIn(): void {
		ops()?.run(
			{ op: 'line.step-in' },
			{ message: () => t.toast.mineBack(party.turns.get(party.myTurns[0] ?? '')?.place ?? 1) }
		);
	}

	// Asked for the line (`openDrawer('line')`): your row in view once the line is in, as the drawer at the line did.
	let linePart = $state<HTMLElement | null>(null);
	$effect(() => {
		const box = document.scrollingElement as HTMLElement | null;
		if (nowFinds.yourRow && linePart && box) return followYourRow(box, linePart, () => (nowFinds.yourRow = false));
	});

	function close() {
		if (hasAppEntryBefore()) history.back();
		else void goto(resolve('/'), { replaceState: true });
	}
</script>

<main class="now" data-region="now-page">
	<div class="top">
		<button type="button" class="close" aria-label={t.state.close} onclick={close}><Back aria-hidden="true" /></button>
	</div>
	<!-- S-01 §3: `/now`, `/line` and `/now/deck` draw the banner in their own column (OWN_BANNER). -->
	<ScreenBanner />
	<h1 class="vh" tabindex="-1">{t.drawer.nowPlayingVh}</h1>
	<!-- P22's CLS 0 (#5936): nothing under the banner until the socket's first snapshot, so a cold load never draws
	  "Nobody's singing" and then your turn's card over it, pushing the line down. -->
	<Loading pending={party.room === null} label={t.state.loading.generic} shape="rows" count={4}>
		<div class="lead" data-region="song-card">
			{#if nowTurnCard(shape)}<NowTurn shape={shape} screen={screen} />{:else}<PartyNowCard page />{/if}
			{#if shape === 'singing'}<NowReport />{/if}
			<!-- now-left-line: out of the line, songs kept, and the way back in (`line.step-in`, as the line's own strip). -->
			{#if shape === 'out'}
				<p class="out" data-region="now-out">
					{t.nowbar.outKept}<Button variant="quiet" size="tap" offline={party.connection !== 'online'} onclick={stepIn}
						>{t.line.getBackIn}</Button
					>
				</p>
			{/if}
		</div>
		<div data-part="line" bind:this={linePart}><PartyLine now outShown={shape === 'out'} /></div>
		<PartyRoom />
	</Loading>
</main>

<style>
	/* The prototype's `.now`: the page's own padding, an `lg` between the block and what follows. */
	.now {
		display: grid;
		align-content: start;
		gap: var(--enc-space-lg);
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-xl);
		min-width: 0;
	}
	/* Another song's row over your turn's card (now-b-upafter): `md` apart, as the prototype's. */
	.lead {
		display: grid;
		gap: var(--enc-space-md);
		min-width: 0;
	}
	/* now-left-line's `.turn`: the line, then Get back in beside it. */
	.out {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs) var(--enc-space-sm);
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
	.top {
		display: flex;
		min-height: var(--enc-size-tap);
		align-items: center;
	}
	/* The prototype's ⌄: Back's chevron turned down, a bare 44 px target. */
	.close {
		appearance: none;
		display: grid;
		place-items: center;
		width: var(--enc-size-tap);
		height: var(--enc-size-tap);
		margin-inline-start: calc(-1 * var(--enc-space-xs));
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: transparent;
		color: var(--enc-color-text-primary);
		cursor: pointer;
	}
	.close :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		transform: rotate(-90deg);
	}
</style>
