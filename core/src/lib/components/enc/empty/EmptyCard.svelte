<script lang="ts">
	// EmptyCard (02 C16): a list or search with nothing in it, inside a page that stays intact.
	import type { Component, Snippet } from 'svelte';

	interface EmptyCardProps {
		icon?: Component;
		title: string;
		body?: string;
		/** Buttons (C8) or chips; two at most. */
		actions?: Snippet;
	}

	let { icon: Icon, title, body, actions }: EmptyCardProps = $props();
</script>

<div class="empty">
	{#if Icon}<span class="icon" aria-hidden="true"><Icon /></span>{/if}
	<h3>{title}</h3>
	{#if body}<p>{body}</p>{/if}
	{#if actions}<div class="actions">{@render actions()}</div>{/if}
</div>

<style>
	.empty {
		display: grid;
		gap: var(--enc-space-md);
		padding: var(--enc-space-xl);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-sunken);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		text-align: left;
	}
	.icon {
		display: inline-flex;
		width: var(--enc-size-avatar-lg);
		height: var(--enc-size-avatar-lg);
		color: var(--enc-color-accent-add);
	}
	.icon :global(svg) {
		width: 100%;
		height: 100%;
	}
	h3 {
		margin: 0;
		font-size: var(--enc-font-size-phone-title);
		overflow-wrap: anywhere;
	}
	p {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-sm);
	}
</style>
