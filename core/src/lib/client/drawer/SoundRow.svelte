<!-- H-05's Key and guide row (DL-BLD-184, C1f look): under the playback row, the song on stage's key and guide
  ("−1 · Low"), opening G-26. Locked (C-24 shape E): the Locked tag, still focusable, opening C-24. Offline it waits:
  the playback row's note already says why. -->
<script lang="ts">
	import type { Capability, LockView } from '$lib/party/types';
	import { t } from '$lib/copy';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Guide from '$lib/components/enc/icons/Guide.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';

	interface Props {
		/** `turn.sound.rowValue`: "−1 · Low", or the key alone with no guide track. */
		value: string;
		can: Capability;
		lock?: LockView | null;
		onopen: () => void;
		onlocked: () => void;
	}
	let { value, can, lock = null, onopen, onlocked }: Props = $props();

	const label = t.turn.sound.title;
	const locked = $derived(can === 'locked');
	const host = $derived(lock?.by.firstName);
	const name = $derived(
		locked
			? host
				? t.room.playback.lockedAria(label, host)
				: t.room.playback.lockedAriaNoHost(label)
			: `${label}, ${value}`
	);
</script>

<button
	type="button"
	class="sound"
	class:lk={locked}
	aria-haspopup="dialog"
	aria-label={name}
	disabled={can === 'offline' || can === 'none'}
	onclick={() => (locked ? onlocked() : onopen())}
	data-region="sound-row"
>
	<Guide aria-hidden="true" />
	<span class="label">{label}</span>
	{#if locked}
		<span class="end"><Tag label={t.host.locked.tag} icon={Lock} /></span>
	{:else}
		<span class="end val">{value}</span>
		<Back class="chev" aria-hidden="true" />
	{/if}
</button>

<style>
	/* RoomRow's look (C1f): a hairline above, the guide wave, the value at the end. */
	.sound {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-sm);
		width: 100%;
		min-height: var(--enc-size-tap);
		padding: 0 var(--enc-space-2xs);
		border: 0;
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		background: transparent;
		color: var(--enc-color-text-primary);
		font-weight: var(--enc-font-weight-semibold);
		text-align: start;
		cursor: pointer;
	}
	.sound:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.sound.lk {
		color: var(--enc-color-text-secondary);
	}
	.sound > :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	.end {
		margin-left: auto;
	}
	.val {
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-variant-numeric: tabular-nums;
		color: var(--enc-color-text-secondary);
	}
	.lk .end :global(svg) {
		color: var(--enc-color-accent-cheer);
	}
	.sound > :global(.chev) {
		transform: scaleX(-1);
	}
</style>
