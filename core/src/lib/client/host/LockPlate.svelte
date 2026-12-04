<!-- C17 lock plate (02 §7, C-22 §3, C-24): a dashed cheer plate with a lock, a bold title and a line under it. `lock`
  is who locked what (`LockView`, C13), for C-24's quiet-host line; C-22 shows the room's count in the title. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { LockView } from '$lib/party/types';
	import Lock from '$lib/components/enc/icons/Lock.svelte';

	interface Props {
		lock: LockView | null;
		title: string;
		body: string;
		action?: Snippet;
	}
	let { lock, title, body, action }: Props = $props();
</script>

<div class="plate" data-region="lock-plate" data-lock={lock ? 'by' : 'none'}>
	<Lock aria-hidden="true" />
	<p><b>{title}</b> {body}</p>
	{#if action}{@render action()}{/if}
</div>

<style>
	.plate {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-md);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-base);
		border: var(--enc-border-line) dashed var(--enc-color-accent-cheer);
	}
	.plate > :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-accent-cheer);
	}
	p {
		flex: 1;
		min-width: 0;
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
	b {
		display: block;
		color: var(--enc-color-text-primary);
	}
</style>
