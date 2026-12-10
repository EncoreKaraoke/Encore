<!-- FilterBar (00-shell §6, A-23 §3): a list's filter card. The primary filter always shows; the rest sit inline on a
  laptop and fold into "More filters" on the phone. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';

	interface Props {
		id: string;
		title: string;
		/** The count beside the title ("{n} attempts"). */
		count?: string;
		/** The phone's summary for the folded filters ("More filters (2 on)"). */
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
	{#if more && laptop.current}
		<!-- A-23 §3: below 70em the primary filter has a row of its own; from 70em the rest follow it in that row. -->
		<div class="row">
			<div class="primary">{@render primary()}</div>
			<div class="more">{@render more()}</div>
		</div>
	{:else}
		{@render primary()}
		{#if more}
			<details bind:open={moreOpen}>
				<summary>{moreLabel}</summary>
				<div class="more">{@render more()}</div>
			</details>
		{/if}
	{/if}
</section>

<style>
	/* The prototype's admin `.card` (admin.css). */
	.bar {
		display: grid;
		gap: var(--enc-space-md);
		margin: 0;
		padding: var(--enc-space-base);
		border-radius: var(--enc-radius-md);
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
	/* The prototype's `summary.lnk`: More filters reads as a link (#4333). */
	summary {
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		min-block-size: var(--enc-size-tap-min);
		color: var(--enc-color-accent-add);
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
	/* The prototype's `.filters`: one grid of the primary filter and the rest; below 70em the primary has a row of
	  its own. */
	.row {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(var(--enc-size-tile) * 1.05)), 1fr));
		gap: var(--enc-space-sm);
		align-items: end;
	}
	.row > .primary {
		display: grid;
		min-width: calc(var(--enc-size-tile) * 1.45);
	}
	.row > .more {
		display: contents;
	}
	@media (width < 70em) {
		.row > .primary {
			grid-column: 1 / -1;
		}
	}
	/* #4730: from 70em the primary shares the row, so its track is at least its own min-width; an auto-fit track
	  alone was narrower and the primary ran under the next field. */
	@media (width >= 70em) {
		.row {
			grid-template-columns:
				minmax(calc(var(--enc-size-tile) * 1.45), max-content)
				repeat(auto-fit, minmax(min(100%, calc(var(--enc-size-tile) * 1.05)), 1fr));
		}
	}
	/* The prototype's `.mfmore`: the fold sits a little apart from the primary filter. */
	details {
		margin-block-start: var(--enc-space-xs);
	}
	details > .more {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(var(--enc-size-phone) * 0.55)), 1fr));
		gap: var(--enc-space-sm) var(--enc-space-md);
		align-items: end;
	}
</style>
