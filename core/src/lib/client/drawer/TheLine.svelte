<!-- C1b part 2, The line (02 C1b, G-20 §3): a sticky heading with the locked note and the Everyone · Mine toggle, the
  notes under it, then the rows the caller draws (PartyLine for the room, the gallery's own). The view is layout state,
  not a prop (C-DRW-06): switching it adds no history entry. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { layout } from '$lib/client/layout.svelte';
	import { t } from '$lib/copy';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import Wifi from '$lib/components/enc/icons/Wifi.svelte';

	let {
		mineCount,
		lockedBy = null,
		onlocked,
		offline = false,
		tvDown = false,
		children
	}: {
		mineCount: number;
		/** The host who locked the line: the note "{host}'s line", which opens C-24. */
		lockedBy?: string | null;
		onlocked?: () => void;
		offline?: boolean;
		tvDown?: boolean;
		children: Snippet;
	} = $props();

	// G-20 §3: `#ds-line`, the heading the drawer focuses when it opens at The line (one per page).
	const headingId = 'ds-line';
</script>

<section class="line" aria-labelledby={headingId} data-region="line">
	<div class="head">
		<h3 id={headingId} tabindex="-1">{t.line.title}</h3>
		{#if lockedBy}
			<button type="button" class="lk" aria-label={t.line.lockedAria(lockedBy)} onclick={() => onlocked?.()}
				><Lock aria-hidden="true" />{t.line.locked(lockedBy)}</button
			>
		{/if}
		<div class="seg" role="group" aria-label={t.line.show}>
			<button type="button" aria-pressed={layout.lineView === 'everyone'} onclick={() => (layout.lineView = 'everyone')}
				>{t.line.everyone}</button
			>
			<button type="button" aria-pressed={layout.lineView === 'mine'} onclick={() => (layout.lineView = 'mine')}
				>{t.line.mine(mineCount)}</button
			>
		</div>
	</div>
	{#if offline}
		<p class="note off" data-note="offline"><Wifi aria-hidden="true" />{t.line.offlineNote}</p>
	{:else if tvDown}
		<p class="note" data-note="tv">{t.line.tvDown}</p>
	{/if}
	{@render children()}
</section>

<style>
	.line {
		display: grid;
		gap: var(--enc-space-sm);
		min-width: 0;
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
		font-weight: 700;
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
		font-weight: 600;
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
		font-weight: 700;
		font-stretch: condensed;
	}
	.seg button[aria-pressed='true'] {
		background: var(--enc-color-accent-late);
		color: var(--enc-color-text-on-neon);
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
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
	}
	.note.off :global(svg) {
		color: var(--enc-color-status-warn-fg);
	}
</style>
