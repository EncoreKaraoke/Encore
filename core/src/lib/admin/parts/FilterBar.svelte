<!-- FilterBar (00-shell §6, A-23 §3): a list's filter card. Its title and count on one line, the primary filter always
  visible, then the rest: inline in an auto-fit grid on a laptop, folded into "More filters" on the phone. The fields are
  the screen's own snippets; the count is `{id}-n`, for a field's aria-describedby. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';

	interface Props {
		id: string;
		title: string;
		/** The count beside the title ("{n} attempts"). */
		count?: string;
		/** The phone's summary for the folded filters ("More filters (2 on) and CSV"). */
		moreLabel: string;
		/** Whether the phone's folded filters are open. */
		moreOpen?: boolean;
		primary: Snippet;
		more?: Snippet;
	}

	let { id, title, count, moreLabel, moreOpen = $bindable(false), primary, more }: Props = $props();
	const laptop = new MediaQuery('(width >= 60em)');
</script>

<section class="bar" aria-labelledby="{id}-title" data-filter-bar={id}>
	<div class="head">
		<h2 id="{id}-title">{title}</h2>
		{#if count}<small id="{id}-n">{count}</small>{/if}
	</div>
	{@render primary()}
	{#if more}
		{#if laptop.current}
			<div class="more">{@render more()}</div>
		{:else}
			<details bind:open={moreOpen}>
				<summary>{moreLabel}</summary>
				<div class="more">{@render more()}</div>
			</details>
		{/if}
	{/if}
</section>

<style>
	.bar {
		display: grid;
		gap: var(--enc-space-sm);
		margin: 0;
		padding: var(--enc-space-md);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-base);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		min-width: 0;
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
	}
	h2 {
		margin: 0;
		font-size: var(--enc-font-size-phone-body);
	}
	small {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	summary {
		cursor: pointer;
		display: flex;
		align-items: center;
		min-block-size: var(--enc-size-tap-min);
		font-weight: var(--enc-font-weight-semibold);
	}
	.more {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(var(--enc-size-phone) * 0.55)), 1fr));
		gap: var(--enc-space-sm) var(--enc-space-md);
		align-items: end;
	}
</style>
