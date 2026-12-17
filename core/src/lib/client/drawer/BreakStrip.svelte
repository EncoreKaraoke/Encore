<!-- H-05 §3 Instrumental strip (#5676, DL-BLD-196): under the playback row, so no fixed row moves when it comes and
  goes. The break's line (icon, word, count to the next line or the song's end) and, while it is offered, Skip intro,
  solo or outro, which rides the `skip` lock: locked, it takes C-24's dashed shape and opens "Skip is locked". At 130 %
  or 320 the button wraps under the line. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { mmss } from '$lib/copy/format';
	import type { Capability, LockView } from '$lib/party/types';
	import { Button } from '$lib/components/ui/button';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import Music from '$lib/components/enc/icons/Music.svelte';
	import Skip from '$lib/components/enc/icons/Skip.svelte';
	import type { GapView } from '$lib/client/turn/breaks';

	interface Props {
		gap: GapView;
		/** `cap('skip')`, the same value as the row's Skip. */
		canSkip: Capability;
		lock?: LockView | null;
		onskip: (gap: GapView) => void;
		onlocked: () => void;
	}
	let { gap, canSkip, lock = null, onskip, onlocked }: Props = $props();

	const label = $derived(t.turn.gap.skip[gap.part]);
	const host = $derived(lock?.by.firstName);
	let box = $state<HTMLElement | null>(null);
	// §6: when Skip goes from under focus, focus moves to the strip, never to the body.
	$effect.pre(() => {
		if (!gap.skippable && box?.contains(document.activeElement)) box.focus({ preventScroll: true });
	});
</script>

<div class="strip" data-region="break" tabindex="-1" bind:this={box}>
	<p class="ln">
		<Music aria-hidden="true" /><span class="w">{t.turn.gap.instrumental}</span>
		<span class="n" data-mask="time">{mmss(gap.left)}</span>
	</p>
	{#if gap.skippable}
		{#if canSkip === 'locked'}
			<button
				type="button"
				class="lk"
				aria-label={host ? t.room.playback.lockedAria(label, host) : t.room.playback.lockedAriaNoHost(label)}
				onclick={onlocked}><Lock aria-hidden="true" />{label}</button
			>
		{:else}
			<Button variant="secondary" size="mini" offline={canSkip === 'offline'} onclick={() => onskip(gap)}
				><Skip aria-hidden="true" />{label}</Button
			>
		{/if}
	{/if}
</div>

<style>
	.strip {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap-min);
		padding: var(--enc-space-2xs) var(--enc-space-2xs) var(--enc-space-2xs) var(--enc-space-md);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-sunken);
	}
	.strip:focus {
		outline: none;
	}
	.ln {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		margin: 0;
		font-size: var(--enc-font-size-phone-label);
		font-weight: var(--enc-font-weight-bold);
	}
	.ln :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		flex: none;
		color: var(--enc-color-accent-late);
	}
	.n {
		color: var(--enc-color-text-secondary);
		font-variant-numeric: tabular-nums;
	}
	/* C-24 shape B: dashed, the lock in the cheer colour; still focusable, it opens "Skip is locked". */
	.lk {
		appearance: none;
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-xs);
		min-height: var(--enc-size-tap-min);
		padding: 0 var(--enc-space-md);
		border: var(--enc-border-hairline) dashed var(--enc-color-border-strong);
		border-radius: var(--enc-radius-pill);
		background: transparent;
		color: var(--enc-color-text-secondary);
		font: inherit;
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-bold);
		cursor: pointer;
	}
	.lk :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-accent-cheer);
	}
</style>
