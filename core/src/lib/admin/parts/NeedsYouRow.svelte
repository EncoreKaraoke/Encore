<!-- 00-shell §6 NeedsYouRow: a C12 CheckRow with the admin's states. The state word is the chip (ok "Ready", warn
  "Check", no "Not ready", info "New", off "Off"); `chip` replaces that word (A-15's "Checking…", with `spinner`),
  `tag` adds a chip after the title, `detail` sits under the line (an ErrorLine), `actions` holds its fixes. The chip
  sits beside the text and the fixes under it; under 30em all three stack, each fix still as wide as its label (A-06 §5, admin.css .ck .fx). -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { t } from '$lib/copy/en-admin';
	import StatusChip from './StatusChip.svelte';

	interface NeedsYouRowProps {
		level: 'ok' | 'warn' | 'no' | 'info' | 'off';
		title: string;
		line: string;
		chip?: string;
		spinner?: boolean;
		tag?: Snippet;
		detail?: Snippet;
		actions?: Snippet;
	}
	let { level, title, line, chip, spinner = false, tag, detail, actions }: NeedsYouRowProps = $props();
</script>

<li class="row" data-level={level}>
	<StatusChip kind={level} text={chip ?? t.admin.parts.needsYou[level]} spinner={spinner} />
	<div class="bd">
		<strong class="title">{title}</strong>
		{#if tag}<span class="tag">{@render tag()}</span>{/if}
		{#if line}<p class="line">{line}</p>{/if}
		{#if detail}{@render detail()}{/if}
	</div>
	{#if actions}<div class="actions">{@render actions()}</div>{/if}
</li>

<style>
	/* The prototype's `.ck`: the chip beside the words, above them in a phone's width. */
	.row {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: var(--enc-space-3xs) var(--enc-space-md);
		align-items: start;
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
		border-color: var(--enc-color-status-warn-fg);
	}
	.bd {
		display: grid;
		gap: var(--enc-space-3xs);
		min-width: 0;
	}
	/* Flex, as the prototype's `.bd > .tag` is the chip itself: a block's line box would add to its height. */
	.tag {
		display: flex;
		justify-self: start;
	}
	.title {
		font-size: var(--enc-font-size-phone-body);
		font-weight: var(--enc-font-weight-bold);
		color: var(--enc-color-text-primary);
		overflow-wrap: anywhere;
	}
	/* DL-BLD-84: the chip's column is as wide as the widest state word's chip ("Not ready", 5.9em in the sign face), so
	   every row's title starts at the same x. A wider word (A-15's "Checking…") still widens its own row. */
	.row > :global(.chip) {
		min-inline-size: 6em;
	}
	/* `.ck .stt`: the state word in the sign face, black. */
	.row > :global(.chip .tag) {
		gap: var(--enc-space-2xs);
		padding: var(--enc-space-3xs) var(--enc-space-sm);
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-black);
	}
	/* `.ck p`, a reading measure as every prototype `p`. */
	.line {
		max-width: var(--enc-size-measure);
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
		overflow-wrap: anywhere;
	}
	.actions {
		grid-column: 2;
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-2xs);
		margin-top: var(--enc-space-2xs);
	}
	@media (width <= 30em) {
		.row {
			grid-template-columns: minmax(0, 1fr);
		}
		.row > :global(.chip) {
			justify-self: start;
		}
		.actions {
			grid-column: 1;
		}
	}
</style>
