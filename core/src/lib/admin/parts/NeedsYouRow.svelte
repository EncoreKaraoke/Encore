<!-- 00-shell §6 NeedsYouRow: a C12 CheckRow with the admin's states. The state word is the chip (ok "Ready", warn
  "Check", no "Not ready", info "New"); `tag` adds a chip after the title, `actions` its fixes. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { t } from '$lib/copy/en-admin';
	import StatusChip from './StatusChip.svelte';

	interface NeedsYouRowProps {
		level: 'ok' | 'warn' | 'no' | 'info';
		title: string;
		line: string;
		tag?: Snippet;
		actions?: Snippet;
	}
	let { level, title, line, tag, actions }: NeedsYouRowProps = $props();
</script>

<li class="row" data-level={level}>
	<div class="head">
		<StatusChip kind={level} text={t.admin.parts.needsYou[level]} />
		<strong class="title">{title}</strong>
		{#if tag}{@render tag()}{/if}
	</div>
	<p class="line">{line}</p>
	{#if actions}<div class="actions">{@render actions()}</div>{/if}
</li>

<style>
	.row {
		display: grid;
		gap: var(--enc-space-xs);
		padding: var(--enc-space-md);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-base);
		border: var(--enc-border-line) solid var(--enc-color-border-subtle);
		list-style: none;
		min-width: 0;
	}
	.row[data-level='no'] {
		border-color: var(--enc-color-status-error-fg);
	}
	.row[data-level='warn'] {
		border-style: dashed;
		border-color: var(--enc-color-status-warn-fg);
	}
	.row[data-level='info'] {
		border-color: var(--enc-color-status-info-fg);
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
	}
	.title {
		font-size: var(--enc-font-size-phone-body);
		font-weight: var(--enc-font-weight-bold);
		color: var(--enc-color-text-primary);
		overflow-wrap: anywhere;
	}
	.line {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
		overflow-wrap: anywhere;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-xs);
	}
	.actions > :global(*) {
		flex: 1 1 10rem;
	}
</style>
