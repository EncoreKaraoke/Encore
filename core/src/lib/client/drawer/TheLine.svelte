<!-- C1b part 2, The line (02 C1b, G-20 §3): a sticky heading with the locked note and the Everyone · Mine toggle, the
  notes under it, then the rows the caller draws (PartyLine for the room, the gallery's own). The view is layout state,
  not a prop (C-DRW-06): switching it adds no history entry, and on `/line` it is written to `?view` in place.
  `wide` (ENC-NGW-005, AT-W-16): the Line pane's head, the heading for screen readers only, the host's switches over a
  full-width "Everyone N | Mine M" that never wraps; the locked note is the Line's round label there. `now` (the phone's
  Now, ENC-NGNOW-003): "Line" in small caps over the same full-width switch, read "Everyone · N | Mine · M". -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { layout } from '$lib/client/layout.svelte';
	import { t } from '$lib/copy';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import Browse from '$lib/components/enc/icons/Browse.svelte';
	import { showLineView } from '$lib/client/shell/history.svelte';

	let {
		mineCount,
		everyoneCount = 0,
		wide = false,
		now = false,
		tools,
		lead,
		lockedBy = null,
		onlocked,
		tvDown = false,
		children
	}: {
		mineCount: number;
		everyoneCount?: number;
		wide?: boolean;
		/** Now (ENC-NGNOW-003): "Line" in small caps over a full-width "Everyone · N | Mine · M". */
		now?: boolean;
		/** Wide: the host's switches, a row over the switch. */
		tools?: Snippet;
		/** Wide: what heads the Line, over its head (the duet invite, AT-W-19). */
		lead?: Snippet;
		/** The host who locked the line: the note "{host}'s line", which opens C-24. */
		lockedBy?: string | null;
		onlocked?: () => void;
		tvDown?: boolean;
		children: Snippet;
	} = $props();

	// G-20 §3: `#ds-line`, the heading the drawer focuses when it opens at The line (one per page).
	const headingId = 'ds-line';
	// #5158 (SC 2.4.11): a row that takes focus scrolls clear of the sticky head above it, which wraps at 320.
	// Focus alone doesn't scroll a control that is in the scroller, even under the head, so it is brought out here.
	// Listened on the section itself: the drawer is portalled out of the root Svelte delegates `focusin` to.
	let headHeight = $state(0);
	let head = $state<HTMLElement | null>(null);
	let section = $state<HTMLElement | null>(null);
	$effect(() => {
		const el = section;
		if (!el) return;
		const clear = (e: FocusEvent) => {
			const to = e.target as HTMLElement;
			if (!head || head.contains(to)) return;
			// `start`, with the head's height as its scroll margin: `nearest` leaves a control the head half covers.
			if (to.getBoundingClientRect().top < head.getBoundingClientRect().bottom) to.scrollIntoView({ block: 'start' });
		};
		el.addEventListener('focusin', clear);
		return () => el.removeEventListener('focusin', clear);
	});
</script>

<section
	class="line"
	aria-labelledby={headingId}
	data-region="line"
	style:--line-head="{headHeight}px"
	bind:this={section}
>
	{#if lead}<div class="lead">{@render lead()}</div>{/if}
	<div class="head" class:wide={wide || now} class:now={now} bind:this={head} bind:offsetHeight={headHeight}>
		<h3 id={headingId} tabindex="-1" class:vh={wide}>{now ? t.wide.line : t.host.control.line.label}</h3>
		{#if lockedBy && !wide}
			<button type="button" class="lk" aria-label={t.line.lockedAria(lockedBy)} onclick={() => onlocked?.()}
				><Lock aria-hidden="true" />{t.line.locked(lockedBy)}</button
			>
		{/if}
		{@render tools?.()}
		<div class="seg" role="group" aria-label={t.chips.filter.label}>
			<button type="button" aria-pressed={layout.lineView === 'everyone'} onclick={() => showLineView('everyone')}
				>{#if now}{t.line.everyoneN(everyoneCount)}{:else}{t.line.everyone}{#if wide}<b>{` ${everyoneCount}`}</b
						>{/if}{/if}</button
			>
			<button type="button" aria-pressed={layout.lineView === 'mine'} onclick={() => showLineView('mine')}
				>{#if now}{t.line.mineN(mineCount)}{:else if wide}{t.wide.mine}<b>{` ${mineCount}`}</b>{:else}{t.line.mine(
						mineCount
					)}{/if}</button
			>
		</div>
	</div>
	<!-- Offline, no note: S-01's banner is the one place that says it (G-20 §5, #5348). -->
	{#if tvDown}
		<p class="note" data-note="tv"><Browse aria-hidden="true" />{t.nowbar.tvReconnecting}</p>
	{/if}
	{@render children()}
</section>

<style>
	.line {
		display: grid;
		gap: var(--enc-space-sm);
		min-width: 0;
	}
	/* On the controls: focus scrolls the one it lands on. */
	.line :global(li :is(button, a[href], [tabindex])) {
		scroll-margin-top: var(--line-head);
	}
	/* Sticks to the drawer's top while the line scrolls (C-DRW-04, R3-11). */
	.head {
		position: sticky;
		top: 0;
		z-index: 4;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs) var(--enc-space-sm);
		padding-block: var(--enc-space-3xs);
		/* As the prototype's `.dline .lhd`: the padding backs the sticky head; it adds no space above or below it. */
		margin-block: calc(var(--enc-space-3xs) * -1);
		background: var(--enc-color-surface-base);
	}
	h3 {
		margin-right: auto;
		font-size: var(--enc-font-size-phone-title);
		font-weight: var(--enc-font-weight-bold);
	}
	h3:focus-visible {
		outline: none;
	}
	.lk {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-3xs);
		min-height: var(--enc-size-tap-min);
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--enc-color-text-secondary);
		font: inherit;
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-semibold);
	}
	.lk :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
		color: var(--enc-color-accent-cheer);
	}
	.seg {
		display: flex;
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-surface-base);
	}
	.seg button {
		min-width: var(--enc-size-tap-min);
		min-height: var(--enc-size-tap-min);
		padding: 0 var(--enc-space-md);
		border: 0;
		border-radius: var(--enc-radius-pill);
		background: transparent;
		color: var(--enc-color-text-secondary);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
	}
	.seg button[aria-pressed='true'] {
		background: var(--enc-color-accent-late);
		color: var(--enc-color-text-on-neon);
	}
	/* Wide (r6 `.line .seg`): one row each, the switch the pane's width; the counts dim, the pressed one's lighter. */
	.vh {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
	}
	/* The pane's fold chevron sits at the top right: the first row clears it, and the rows under it take the width. */
	.lead,
	.head.wide:not(.now):first-child > :global(:nth-child(2)) {
		margin-right: var(--enc-size-tap);
	}
	/* The pane's rows scroll with their head, on the pane's own gradient (r6 has no plate). */
	.head.wide {
		position: static;
		flex-direction: column;
		flex-wrap: nowrap;
		align-items: stretch;
		gap: var(--enc-space-sm);
		background: none;
	}
	.wide .seg {
		padding: var(--enc-space-3xs);
		border-width: var(--enc-border-line);
		white-space: nowrap;
	}
	.wide .seg button {
		flex: 1;
		font-family: inherit;
		font-stretch: normal;
		font-weight: var(--enc-font-weight-semibold);
	}
	.wide .seg button[aria-pressed='true'] {
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
		box-shadow: inset 0 0 0 var(--enc-border-hairline) var(--enc-color-border-strong);
	}
	.wide .seg b {
		white-space: pre;
		font-weight: var(--enc-font-weight-regular);
		color: var(--enc-color-text-dim);
		font-variant-numeric: tabular-nums;
	}
	.wide .seg [aria-pressed='true'] b {
		color: var(--enc-color-text-secondary);
	}
	/* Now (the prototype's `h2` and `.seg`): "Line" in the sign face's small caps; the switch's words in the sign face. */
	.now h3 {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-min);
		font-weight: var(--enc-font-weight-regular);
		letter-spacing: var(--enc-font-tracking-caps);
		text-transform: uppercase;
		color: var(--enc-color-text-secondary);
	}
	.now .seg button {
		font-family: var(--enc-font-family-sign);
	}
	.note {
		display: flex;
		align-items: center;
		gap: var(--enc-space-2xs);
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.note :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
</style>
