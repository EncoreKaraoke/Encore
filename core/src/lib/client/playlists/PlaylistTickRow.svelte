<!-- G-15's tick row (C-SET-05, screen-local): one list, name over count, and a tick box. Multi-select, so a pressed
  button rather than a C13 settings row; ticked is shape and fill, never colour alone (DS-06). -->
<script lang="ts">
	import { t } from '$lib/copy';
	import type { PlaylistSummary } from '$lib/contract';
	import Check from '$lib/components/enc/icons/Check.svelte';

	let {
		playlist,
		on,
		busy = false,
		offline = false,
		describedby,
		ontoggle
	}: {
		playlist: PlaylistSummary;
		on: boolean;
		busy?: boolean;
		/** Lean P3, as C8's `offline`: dimmed but focusable, and a tap says "Reconnecting… try again in a moment". */
		offline?: boolean;
		describedby?: string;
		ontoggle: () => void;
	} = $props();

	function tap(): void {
		// Loaded on the tap, as C8's Button does, so the toast stays out of a sheet that is only drawn.
		if (!offline) return void (busy || ontoggle());
		const now = Date.now();
		void import('$lib/components/enc/disclosure/reason').then((r) => r.tapOffline(now));
	}
</script>

<button
	type="button"
	class="pick"
	aria-pressed={on}
	aria-busy={busy || undefined}
	aria-label={`${playlist.name}, ${t.playlist.count(playlist.count)}`}
	aria-describedby={describedby}
	aria-disabled={offline || undefined}
	onclick={tap}
>
	<span class="tx" aria-hidden="true">
		<b>{playlist.name}</b>
		<span class="n">{t.playlist.count(playlist.count)}</span>
	</span>
	<span class="box" aria-hidden="true"
		>{#if on}<Check />{/if}</span
	>
</button>

<style>
	.pick {
		appearance: none;
		display: flex;
		align-items: center;
		/* app.css `.pick`: the name close to the left edge, the box md from the right. */
		gap: var(--enc-space-sm);
		width: 100%;
		min-height: var(--enc-size-row);
		padding: var(--enc-space-2xs) var(--enc-space-md) var(--enc-space-2xs) var(--enc-space-2xs);
		border-radius: var(--enc-radius-row);
		border: var(--enc-border-line) solid var(--enc-color-border-subtle);
		background: var(--enc-color-surface-raised);
		color: var(--enc-color-text-primary);
		font: inherit;
		text-align: left;
		cursor: pointer;
		transition:
			background var(--enc-motion-duration-tap) var(--enc-motion-easing-out),
			border-color var(--enc-motion-duration-tap) var(--enc-motion-easing-out);
	}
	.pick[aria-pressed='true'] {
		border-color: var(--enc-color-accent-add);
		background: var(--enc-color-surface-pressed);
	}
	.pick[aria-disabled='true'] {
		cursor: not-allowed;
		color: var(--enc-color-text-dim);
	}
	/* app.css: the name inline, the count a block under it. */
	.tx {
		flex: 1;
		min-width: 0;
	}
	b {
		overflow-wrap: anywhere;
	}
	.n {
		display: block;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.box {
		flex: none;
		display: grid;
		place-items: center;
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		border-radius: var(--enc-radius-xs);
		border: var(--enc-border-tube) solid var(--enc-color-border-strong);
		color: var(--enc-color-text-on-neon);
		transition: background var(--enc-motion-duration-tap) var(--enc-motion-easing-out);
	}
	.pick[aria-pressed='true'] .box {
		border-color: var(--enc-color-accent-add);
		background: var(--enc-color-accent-add);
	}
	.box :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
	}
	@media (prefers-reduced-motion: reduce) {
		.pick,
		.box {
			transition: none;
		}
	}
</style>
