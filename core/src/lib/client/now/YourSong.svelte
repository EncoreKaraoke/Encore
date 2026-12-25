<!-- ENC-NGNOW-005 (now.md yoursong-*, NG-025): your song's block, for Your song's page and for Now's turn card
  (ENC-NGNOW-004, #5906). The song with its You tag, Key and Guide set ahead for it (`turn.prefs`, "Saved for when
  your song plays"), or the caller's `sound` for your song on stage (You're up: the block only, its turn has left the
  line), its Range (NEW-02), then its actions: Sing it with
  someone (G-28's Who with, on this turn), Let others go first (G-21), Swap (G-21), Save to a playlist (G-15) and
  Remove from the line, whose toast has Undo. `brief` (Now's up-after and You're up) keeps Let others go first, Swap
  and Remove. On the canvas (ENC-NGW-008, AT-W-24) it also offers Leave the line, and Remove and Leave ask in place
  (ConfirmPair, F-102). Your songs only: a turn that isn't yours, or is gone, says so. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { SongView } from '$lib/party/types';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { ops } from '$lib/client/shell/session';
	import { openDuetSheet, openSaveSheet } from '$lib/client/shell/history.svelte';
	import { connectionBanner } from '$lib/client/state/useConnectionBanner.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import Minus from '$lib/components/enc/icons/Minus.svelte';
	import { letOthersFirst, reorderLine } from '$lib/client/drawer/line';
	import { startSwap } from '$lib/client/songs/swap.svelte';
	import KeyStepper from '$lib/client/turn/KeyStepper.svelte';
	import GuideSwitch from '$lib/client/turn/GuideSwitch.svelte';
	import { guideName } from '$lib/client/turn/turnState';
	import { GUIDE_LEVEL, noGuideOf } from '$lib/client/turn/deck';
	import { TurnPrefs } from '$lib/client/turn/prefs.svelte';
	import NowRange from './NowRange.svelte';
	import { inCanvas } from '$lib/components/enc/canvas';
	import ConfirmPair from '$lib/components/enc/confirm/ConfirmPair.svelte';

	let {
		turnId,
		heading = 'h1',
		brief = false,
		sound,
		onremoved
	}: {
		turnId: string;
		/** Your song's page leads with the title; on Now the turn's line is the heading and the title is text under it. */
		heading?: 'h1' | 'p';
		/** No Sing it with someone and no Save to a playlist (now.md's now-b-upafter, now-b-up). */
		brief?: boolean;
		/** The song on stage's own Key and Guide in place of the ones set ahead (You're up). */
		sound?: Snippet;
		/** Removed: the page goes back; Now stays. */
		onremoved?: () => void;
	} = $props();

	const y = t.turn.yours;
	const s = t.turn.sound;
	const online = $derived(party.connection === 'online');
	const offline = $derived(connectionBanner.showFor === 'offline');
	const turn = $derived(party.turns.get(turnId));
	const view = $derived(party.turnView(turnId));
	// Yours as its singer: a duet you joined is its singer's to move, swap or remove.
	const live = $derived(turn && view && view.singer.id === party.me?.singerId ? { turn, view } : null);
	const song = $derived(live ? party.songs.get(live.turn.songId) : undefined);
	// You're up: the turn has left the line for the stage, so the block is the song on stage's, with no rows.
	const onStage = $derived(
		!live && sound && party.now?.turnId === turnId && party.now.singer.singerId === party.me?.singerId
			? (party.songView(party.now.songId) ?? null)
			: null
	);

	const prefs = new TurnPrefs(
		() => (live && !sound ? turnId : undefined),
		() => offline
	);
	const keyWhy = $derived(party.keyChange === 'off' ? s.keyOff : undefined);
	const guideWhy = $derived(noGuideOf(song) ? s.guideOff : undefined);
	const keyId = $props.id();
	const guideId = `${keyId}-guide`;

	function later(): void {
		letOthersFirst(
			turnId,
			party,
			(op, o) => ops()?.run(op, o),
			(m) => toast.info(m)
		);
	}
	const canvas = inCanvas();
	let asking = $state<'remove' | 'leave' | null>(null);
	/** The in-place yes: busy until the server answers. A refusal is the op's own toast, so the ask just closes; an
	  op never sent (no session, or offline and not queueable) closes it at once. */
	const settled = (send: (done: () => void) => string | null | undefined): Promise<void> =>
		new Promise<void>((done) => {
			if (!send(done)) done();
		}).then(() => void (asking = null));
	const leave = (): Promise<void> =>
		settled((done) =>
			ops()?.run(
				{ op: 'line.step-out' },
				{ message: t.toast.leftLine, inverse: { op: 'line.step-in' }, onSettled: done }
			)
		);
	/** Phone: at once, and back, the toast's Undo the way back. Canvas: once asked, back when the server says yes. */
	function remove(title: string, onSettled?: (ok: boolean) => void): string | null | undefined {
		const sent = ops()?.run(
			{ op: 'line.remove', turnId },
			{
				apply: reorderLine(
					party,
					party.lineOrder.filter((o) => o !== turnId),
					[turnId]
				),
				message: t.toast.mineRemoved(title),
				icon: Minus,
				// Removed elsewhere first: the row is already gone, so `stale` says nothing (H-06 §11).
				refusalCopy: (code) => (code === 'stale' ? null : undefined),
				onSettled
			}
		);
		if (!canvas) onremoved?.();
		return sent;
	}
	const askedRemove = (title: string): Promise<void> =>
		settled((done) =>
			remove(title, (ok) => {
				done();
				if (ok) onremoved?.();
			})
		);
</script>

{#snippet block(s: Pick<SongView, 'id' | 'signColour' | 'art' | 'title' | 'artist'>)}
	<div class="song" data-region="your-song">
		<span class="art"><SongArt song={s} size="tile" /></span>
		<div class="tx">
			<svelte:element this={heading} class="h" tabindex="-1" data-song-meta
				><span class="you">{t.singer.you}</span> {s.title}</svelte:element
			>
			<p data-song-meta>{s.artist}</p>
		</div>
	</div>
{/snippet}

{#if onStage}
	{@render block(onStage)}
	{@render sound?.()}
{:else if live}
	{@const title = live.view.song.title}
	{@render block(live.view.song)}
	{#if sound}
		{@render sound()}
	{:else}
		<div class="ctl">
			<span class="k" id={keyId}>{s.key}</span>
			<KeyStepper
				bare
				value={prefs.value.keyShift}
				min={-4}
				max={4}
				onchange={(k) => prefs.set({ keyShift: k }, y.saved)}
				disabled={!!keyWhy}
				disabledReason={keyWhy}
				offline={offline && !keyWhy}
			/>
		</div>
		<div class="ctl">
			<span class="k" id={guideId}>{s.guideShort}</span>
			<GuideSwitch
				aria-labelledby={guideId}
				value={guideWhy ? 'off' : guideName(prefs.value.guideLevel)}
				onchange={(g) => prefs.set({ guideLevel: GUIDE_LEVEL[g] }, y.saved)}
				level={guideWhy ? 0 : prefs.value.guideLevel}
				onlevel={(v) => prefs.set({ guideLevel: v }, y.saved)}
				disabled={!!guideWhy}
				disabledReason={guideWhy}
				offline={offline && !guideWhy}
			/>
		</div>
		<NowRange range={song?.range} keyShift={prefs.value.keyShift} />
	{/if}
	<div class="rows" data-region="your-song-actions">
		{#if !brief && !live.turn.duet}
			<button
				type="button"
				class="row go"
				disabled={!online}
				onclick={() => openDuetSheet(live.turn.songId, true, turnId)}>{t.duet.who.label}</button
			>
		{/if}
		{#if live.turn.place != null}
			<button type="button" class="row" disabled={!online} onclick={later}>{y.later}<small>{y.laterSub}</small></button>
		{/if}
		<button type="button" class="row go" disabled={!online} onclick={() => void startSwap(turnId, title)}
			>{y.swap}<small>{y.swapSub}</small></button
		>
		{#if !brief}
			<button type="button" class="row go" disabled={!online} onclick={() => openSaveSheet(live.turn.songId)}
				>{y.save}</button
			>
		{/if}
		{#if canvas && !live.turn.out}
			{#if asking === 'leave'}
				<ConfirmPair
					question={y.leaveAsk}
					confirmLabel={t.you.home.groupLeave}
					danger={false}
					offline={!online}
					onconfirm={leave}
					oncancel={() => (asking = null)}
				/>
			{:else}
				<button type="button" class="row" disabled={!online} onclick={() => (asking = 'leave')}
					>{t.turn.leave}<small>{t.line.outKept}</small></button
				>
			{/if}
		{/if}
		{#if canvas && asking === 'remove'}
			<ConfirmPair
				question={y.removeAsk(title)}
				confirmLabel={t.line.menuRemove}
				offline={!online}
				onconfirm={() => askedRemove(title)}
				oncancel={() => (asking = null)}
			/>
		{:else}
			<button
				type="button"
				class="row danger"
				disabled={!online}
				onclick={() => (canvas ? (asking = 'remove') : remove(title))}>{t.line.menuRemoveFromLine}</button
			>
		{/if}
	</div>
{:else if party.room}
	<!-- Only once the room is in: before the first snapshot the line is empty, not gone. -->
	<p class="gone">{turn ? y.notYours : y.gone}</p>
{/if}

<style>
	/* The prototype's `[data-meta="song"]`: the art 5.5rem beside the title, `md` apart. */
	.song {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
	}
	.art {
		flex: none;
		width: 5.5rem;
	}
	.tx {
		min-width: 0;
	}
	.h {
		margin: 0;
		font-size: var(--enc-font-size-phone-title);
		overflow-wrap: anywhere;
	}
	/* On Now the title is text, not a heading, set as the page's headings are. */
	p.h {
		font-family: var(--enc-font-family-sign);
		font-stretch: condensed;
		font-weight: var(--enc-font-weight-bold);
		letter-spacing: var(--enc-font-tracking-display);
		line-height: var(--enc-font-line-height-tight);
		color: var(--enc-color-text-primary);
	}
	.tx p:not(.h),
	.gone {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
	/* The prototype's `.tag.you`: your own song's pill, in the accent's outline. */
	.you {
		display: inline-block;
		vertical-align: middle;
		padding: 0 var(--enc-space-xs);
		border: var(--enc-border-hairline) solid var(--enc-color-accent-primary);
		border-radius: var(--enc-radius-pill);
		font-size: var(--enc-font-size-phone-min);
		text-transform: uppercase;
	}
	/* `.kgrow`, as Now's: the word in a fixed column, the control beside it. */
	.ctl {
		display: grid;
		grid-template-columns: 4.5rem minmax(0, 1fr);
		align-items: center;
		gap: var(--enc-space-sm);
	}
	.k {
		font-size: var(--enc-font-size-phone-body);
		color: var(--enc-color-text-secondary);
	}
	/* `.rows`: full-bleed rows split by hairlines, a chevron on those that open something. */
	.rows {
		display: grid;
		margin-inline: calc(-1 * var(--enc-space-base));
	}
	.row {
		appearance: none;
		display: grid;
		align-content: center;
		min-height: calc(var(--enc-size-tap) + var(--enc-space-md));
		padding: var(--enc-space-sm) calc(var(--enc-space-base) + var(--enc-size-icon-sm)) var(--enc-space-sm)
			var(--enc-space-base);
		border: 0;
		border-block-end: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		background: transparent;
		color: var(--enc-color-text-primary);
		font: inherit;
		font-size: var(--enc-font-size-phone-body);
		text-align: start;
		position: relative;
		cursor: pointer;
	}
	.row:last-child {
		border-block-end: 0;
	}
	.row:disabled {
		color: var(--enc-color-text-secondary);
		cursor: default;
	}
	.row small {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.go::after {
		content: '';
		position: absolute;
		inset-inline-end: var(--enc-space-base);
		top: 50%;
		width: 0.5rem;
		height: 0.5rem;
		border-block-start: var(--enc-border-tube-pressed) solid var(--enc-color-text-secondary);
		border-inline-end: var(--enc-border-tube-pressed) solid var(--enc-color-text-secondary);
		transform: translateY(-50%) rotate(45deg);
	}
	.danger {
		color: var(--enc-color-status-error-text);
	}
</style>
