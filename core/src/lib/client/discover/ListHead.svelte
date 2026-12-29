<!-- ENC-NGRM-002 (F-13, F-14; list-shelf, list-crate): a phone list's head. Back alone in the top row, the record
  banner, the kicker ("Shelf", "Crate · from Maya"), the title, its meta line, anything the page adds (a crate's Edit
  crate), then Search across the column. The canvas keeps its own title row. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { Button } from '$lib/components/ui/button';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Search from '$lib/components/enc/icons/Search.svelte';

	let {
		kicker,
		title,
		meta,
		backLabel,
		onback,
		region,
		children
	}: {
		kicker: string;
		title: string;
		meta?: string;
		backLabel: string;
		onback: () => void;
		/** The head's own region, as the canvas row's (`browse-head`, `crate-head`). */
		region: string;
		children?: Snippet;
	} = $props();
</script>

<div class="lh" data-region={region}>
	<div class="top">
		<Button variant="secondary" size="icon" aria-label={backLabel} onclick={onback}><Back aria-hidden="true" /></Button>
	</div>
	<div class="banner" aria-hidden="true"></div>
	<p class="mut">{kicker}</p>
	<h1 class="big" tabindex="-1">{title}</h1>
	{#if meta}<p class="mut" data-region="list-meta">{meta}</p>{/if}
	{@render children?.()}
	<Button variant="secondary" size="tap" block href={resolve('/search')}
		><Search aria-hidden="true" />{t.browse.search}</Button
	>
</div>

<style>
	.lh {
		display: grid;
		gap: var(--enc-space-2xs);
		min-width: 0;
	}
	.top {
		display: flex;
		align-items: center;
		min-height: var(--enc-size-tap);
	}
	/* The prototype's art box: the grooved record, across the column. */
	.banner {
		aspect-ratio: 2.8;
		margin: var(--enc-space-xs) 0 var(--enc-space-sm);
		border-radius: var(--enc-radius-row);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		background: var(--enc-pattern-record);
	}
	.mut {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	/* The name wraps, never truncates. */
	.big {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-page-title);
		line-height: var(--enc-font-line-height-tight);
		text-wrap: balance;
		overflow-wrap: break-word;
		outline: none;
	}
	.lh > :global(:last-child) {
		margin-top: var(--enc-space-sm);
	}
</style>
