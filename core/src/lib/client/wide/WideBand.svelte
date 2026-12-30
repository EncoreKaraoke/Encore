<!-- ENC-NGW-003 (wide.md "The band is the turn", AT-W-08): the band at rest along the canvas's foot. The live song and
  your status (pill()'s two lines, so the wording is tested once), then Pause · Key · Guide · Clap and ⌃. The song and
  ⌃ grow Now in place. Under 64em it is two rows, Guide one pill. A hairline along its top edge is the song's
  progress. ENC-NGW-004: the band is the turn, too (band-shape.ts): On deck, You're up (taller, lit), Singing (its Skip
  asks in the band), After, Couldn't play and Out, where the phone opens /turn. WideTurn has their heads and actions;
  On deck's Key and Guide are DeckSound's, for your next turn. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { formatClock, progressFraction } from '$lib/clock';
	import { layout } from '$lib/client/layout.svelte';
	import { togglePause } from '$lib/client/shell/pause';
	import { openNowInPlace } from '$lib/client/shell/history.svelte';
	import { capOf } from '$lib/client/drawer/controls';
	import { lockViewOf } from '$lib/client/host/lock';
	import { openLocked } from '$lib/client/host/locked.svelte';
	import { pill } from '$lib/client/nowbar/pill';
	import type { NowPillProps } from '$lib/client/nowbar/NowPill.svelte';
	import NowSound from '$lib/client/now/NowSound.svelte';
	import RangeMeter from '$lib/client/now/RangeMeter.svelte';
	import { rangeMeter } from '$lib/client/now/range';
	import CheerButton from '$lib/client/cheer/CheerButton.svelte';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import Pause from '$lib/components/enc/icons/Pause.svelte';
	import Play from '$lib/components/enc/icons/Play.svelte';
	import Up from '$lib/components/enc/icons/Up.svelte';
	import Skip from '$lib/components/enc/icons/Skip.svelte';
	import { Button } from '$lib/components/ui/button';
	import { ops } from '$lib/client/shell/session';
	import { isOut, mineIdsOf } from '$lib/client/drawer/line';
	import { bandShapeOf, turnHead } from './band-shape';
	import WideTurn from './WideTurn.svelte';
	import DeckSound from './DeckSound.svelte';
	import { bandStatus, myTurnScreen } from './band-status.svelte';
	import { deckTurnId } from '$lib/client/turn/PartyDeck.svelte';
	import { dismissInfo } from '$lib/components/enc/toast/toast';
	import { untrack } from 'svelte';

	let { p }: { p: NowPillProps } = $props();

	const screen = $derived(myTurnScreen());
	const shape = $derived(
		bandShapeOf({
			screen,
			preparing: screen === 'deck' && party.turns.get(party.nextUp?.turnId ?? '')?.status === 'preparing',
			justSang: !!p.justSang,
			out: isOut(mineIdsOf(party.lineOrder, party.turns), party.turns)
		})
	);
	// Singing's Skip asks in the band; the song leaving the stage takes the question with it.
	let asking = $state(false);
	$effect(() => {
		if (shape !== 'singing') asking = false;
	});
	// #5150, as /turn's mount: the band grown to your turn takes the phone over, so a word left from before goes.
	$effect(() => {
		if (shape === 'up') untrack(dismissInfo);
	});
	const lit = $derived(shape === 'next' || shape === 'prep' || shape === 'up');
	// On deck's Key and Guide set your next turn (r6 spot-ondeck, spot-prep).
	const deckId = $derived(shape === 'next' || shape === 'prep' ? (deckTurnId() ?? undefined) : undefined);
	function stepIn(): void {
		ops()?.run(
			{ op: 'line.step-in' },
			{ message: () => t.toast.mineBack(party.turns.get(party.myTurns[0] ?? '')?.place ?? 1) }
		);
	}

	const v = $derived(
		pill({
			now: p.now,
			me: p.me,
			meId: p.meId,
			room: p.room,
			paused: p.paused,
			connection: p.connection,
			tv: p.tv,
			reactions: p.reactions ?? true,
			getReady: false,
			...(p.mySong !== undefined && { mySong: p.mySong }),
			justSang: !!p.justSang
		})
	);
	// Out, the line is your status alone, with no singer before it (r6 spot-out, #6349).
	const status = $derived(
		shape === 'singing'
			? t.wide.turn.singingLeft(formatClock(p.me.leftSec ?? 0))
			: shape === 'out'
				? v.line2.status
				: v.line2.lead + v.line2.status
	);
	// Now in place's line under the byline: the status alone, the byline naming the singer already.
	$effect(() => {
		bandStatus.line = v.line2.status;
		return () => (bandStatus.line = '');
	});
	const frac = $derived(p.now && p.room.started ? progressFraction(p.elapsedSec ?? 0, p.now.durationSec) : null);
	const two = $derived(layout.size !== 'wide');

	// Pause and Key/Guide as the room allows them, as Now's own (PartyNowCard's `cap`).
	const meId = $derived(party.me?.singerId);
	const part = $derived(
		!meId || !party.now
			? null
			: party.now.singer.singerId === meId
				? 'singer'
				: party.now.partner?.singerId === meId
					? 'partner'
					: null
	);
	const cap = (control: 'playback' | 'sound') =>
		capOf(control, {
			online: party.connection === 'online',
			playing: !!party.now,
			started: party.room?.started !== false,
			part,
			caps: party.me?.capabilities ?? {}
		});
	const lock = $derived(lockViewOf(party.room?.host ?? null, (id) => party.personView(id), party.serverNow()));
	const playback = $derived(cap('playback'));
	// NEW-02: the live song's range at the key the room set; shown from 73.75em (CSS), absent with no data.
	const range = $derived(party.now ? rangeMeter(party.songs.get(party.now.songId)?.range, party.now.keyShift) : null);

	let said = $state('');
	function clap(n: number) {
		p.oncheer(n);
		said = t.cheer.sent(t.cheer.clap);
	}
</script>

{#snippet sound()}
	<NowSound cap={cap('sound')} lock={lock} band {...two ? { onpill: openNowInPlace } : {}} />
{/snippet}

<div
	class="band"
	class:two={two}
	class:lit={lit}
	class:grow={shape === 'up'}
	class:deck={!!deckId}
	class:out={shape === 'out'}
	data-region="band"
	data-band={asking ? 'ask' : shape}
>
	{#if frac !== null && shape !== 'up'}<i class="bprog" style:--p={frac.toFixed(3)} aria-hidden="true"></i>{/if}
	{#if turnHead(shape) || asking}
		<WideTurn shape={shape} screen={screen} asking={asking} onkeep={() => (asking = false)}>
			{#if shape === 'up' && !asking}<div class="bctl">{@render sound()}</div>
			{:else if deckId}<div class="bctl"><DeckSound turnId={deckId} two={two} /></div>{/if}
		</WideTurn>
	{:else}
		<button
			type="button"
			class="bsong"
			data-band-song
			aria-label={p.now ? t.wide.bandSong(p.now.song.title) : t.wide.now}
			onclick={openNowInPlace}
		>
			{#if p.now}<SongArt song={p.now.song} size="row" />{/if}
			<span class="tx">
				<b data-song-meta>{v.line1}</b>
				{#if status}<span class="st">{status}</span>{/if}
			</span>
		</button>
	{/if}
	{#if p.now && p.room.started && !turnHead(shape) && !asking}
		<div class="bctl">
			{#if playback !== 'none'}
				<button
					type="button"
					class="round"
					aria-label={p.paused ? t.room.playback.resume : t.room.playback.pause}
					disabled={playback === 'offline'}
					onclick={() => (playback === 'locked' ? openLocked('playback') : togglePause())}
				>
					{#if p.paused}<Play aria-hidden="true" />{:else}<Pause aria-hidden="true" />{/if}
				</button>
			{/if}
			{#if shape === 'singing'}
				<button type="button" class="round" aria-label={t.wide.turn.skip} onclick={() => (asking = true)}>
					<Skip aria-hidden="true" />
				</button>
			{/if}
			{@render sound()}
			{#if range && !two}
				<button
					type="button"
					class="brng"
					data-band-range
					aria-label={t.wide.rangeOpen(range.low, range.high)}
					onclick={openNowInPlace}><RangeMeter m={range} /></button
				>
			{/if}
			{#if v.action === 'clap'}
				<span class="clap"><CheerButton name={v.singer} onsend={clap} /></span>
				<p class="vh" role="status">{said}</p>
			{/if}
		</div>
	{/if}
	{#if shape === 'out'}
		<span class="bact"><Button variant="secondary" size="tap" onclick={stepIn}>{t.line.getBackIn}</Button></span>
	{/if}
	<button type="button" class="round up" aria-label={t.wide.now} aria-expanded="false" onclick={openNowInPlace}>
		<Up aria-hidden="true" />
	</button>
</div>

<style>
	/* r6 `.band`: one row, the song at the left, the controls, ⌃ at the end. */
	.band {
		position: relative;
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		min-height: calc(var(--enc-size-tap) + 2 * var(--enc-space-sm));
		padding: var(--enc-space-sm) var(--enc-space-sm) var(--enc-space-sm) var(--enc-space-base);
	}
	.bprog {
		position: absolute;
		inset: calc(-1 * var(--enc-border-hairline)) 0 auto;
		height: var(--enc-border-line);
		background: var(--enc-color-border-subtle);
	}
	.bprog::before {
		content: '';
		display: block;
		width: calc(var(--p) * 100%);
		height: 100%;
		background: var(--enc-color-accent-primary);
	}
	.bsong {
		appearance: none;
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		flex: 1 1 auto;
		min-width: 0;
		/* A tap target with no art beside it too ("Nobody's singing"). */
		min-height: var(--enc-size-tap);
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.tx {
		display: grid;
		min-width: 0;
	}
	.tx b,
	.st {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	.tx b {
		font-weight: var(--enc-font-weight-semibold);
	}
	.st {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.bctl {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		flex: none;
	}
	.round {
		appearance: none;
		display: grid;
		place-items: center;
		flex: none;
		width: var(--enc-size-tap);
		height: var(--enc-size-tap);
		padding: 0;
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: 50%;
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
		cursor: pointer;
	}
	.round :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	/* r6 `.brng`: Range's mini bar and readout, from 73.75em only (wide.md §2); under it Range is on Now alone. */
	.brng {
		appearance: none;
		display: none;
		align-items: center;
		gap: var(--enc-space-xs);
		min-height: var(--enc-size-tap);
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		font-size: var(--enc-font-size-phone-small);
		cursor: pointer;
	}
	.brng :global(.mbar) {
		flex: none;
		width: 3.5rem;
	}
	@media (width >= 73.75em) {
		.brng {
			display: inline-flex;
		}
	}
	/* Out, Get back in takes Range's room and the gaps close up, so the song and its status stay whole (#6349); Range
	   is on Now. */
	.out .brng {
		display: none;
	}
	.out:not(.two),
	.out:not(.two) .bctl {
		gap: var(--enc-space-sm);
	}
	/* Two rows under 64em: the song and ⌃, then Pause · Key · Guide · Clap across. */
	.two {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		grid-template-areas: 'song up' 'ctl ctl';
		row-gap: var(--enc-space-xs);
	}
	.two .bsong {
		grid-area: song;
	}
	.two .up {
		grid-area: up;
	}
	.two .bctl {
		grid-area: ctl;
		justify-content: space-between;
	}
	/* ENC-NGW-004: your turn lights the band; You're up grows it to 7rem and glows (r6 `.band.ondeck`, `.band.up`). */
	.lit {
		--enc-glow-color: var(--enc-color-accent-primary);
		background: var(--enc-color-surface-raised);
		border-top: var(--enc-border-line) solid var(--enc-color-accent-primary);
	}
	.grow {
		min-height: 7rem;
		box-shadow: var(--enc-glow-md);
	}
	.bact {
		display: flex;
		flex: none;
	}
	.two > :global(.bturn) {
		grid-area: song;
	}
	/* A row of its own only when there are actions: an empty named row would still take its gap. */
	.two > :global(.bact) {
		grid-column: 1 / -1;
	}
	/* On deck under 64em (r6 spot-ondeck 820): Key and the Guide pill, then the actions, on one row under the head. */
	.two.deck {
		grid-template-columns: auto minmax(0, 1fr) auto;
		grid-template-areas: 'song song up' 'ctl . act';
	}
	.two.deck .up {
		justify-self: end;
	}
	.two.deck > :global(.bact) {
		grid-area: act;
	}
	/* Out under 64em (r6 spot-out 820, #6349): Get back in ends the controls' row, so the band keeps its two rows. */
	.two.out {
		grid-template-areas: 'song up' 'ctl act';
	}
	.two.out > :global(.bact) {
		grid-area: act;
	}
	.two.out .up {
		justify-self: end;
	}
</style>
