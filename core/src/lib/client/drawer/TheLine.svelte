<!-- C1b part 2, The line (02 C1b, G-20 §3): a sticky heading with the Everyone · Mine toggle over the rows. The view
  is layout state, not a prop (C-DRW-06). shortcut: placeholder rows until C6 LineRow lands (ENC-DS-110, DL-BLD-14),
  which takes their place with no change here beyond the row markup. -->
<script lang="ts" module>
	export interface PlaceholderRow {
		id: string;
		place: number;
		title: string;
		names: string;
		mine: boolean;
	}
</script>

<script lang="ts">
	import { layout } from '$lib/client/layout.svelte';
	import { t } from '$lib/copy';

	let { rows }: { rows: PlaceholderRow[] } = $props();

	const headingId = $props.id();
	const mine = $derived(rows.filter((r) => r.mine));
	const shown = $derived(layout.lineView === 'mine' ? mine : rows);
</script>

<section class="line" aria-labelledby={headingId} data-region="line">
	<div class="head">
		<h3 id={headingId} tabindex="-1">{t.line.title}</h3>
		<div class="seg" role="group" aria-label={t.line.show}>
			<button type="button" aria-pressed={layout.lineView === 'everyone'} onclick={() => (layout.lineView = 'everyone')}
				>{t.line.everyone}</button
			>
			<button type="button" aria-pressed={layout.lineView === 'mine'} onclick={() => (layout.lineView = 'mine')}
				>{t.line.mine(mine.length)}</button
			>
		</div>
	</div>
	{#if shown.length}
		<ol class="rows">
			{#each shown as r (r.id)}
				<li class="row" data-mine={r.mine ? '' : undefined} aria-label={t.line.rowLabel(r.title, r.names)}>
					<span class="place">{r.place}</span>
					<span class="text">
						<b>{r.title}</b>
						<span class="who">{r.names}</span>
					</span>
				</li>
			{/each}
		</ol>
	{:else}
		<p class="empty">{layout.lineView === 'mine' ? t.line.mineEmpty : t.line.empty}</p>
	{/if}
</section>

<style>
	.line {
		display: grid;
		gap: var(--enc-space-2xs);
	}
	/* Sticks to the drawer's top while the line scrolls (C-DRW-04, R3-11). */
	.head {
		position: sticky;
		top: 0;
		z-index: 1;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs) var(--enc-space-sm);
		padding-block: var(--enc-space-3xs);
		background: var(--enc-color-surface-base);
	}
	h3 {
		margin-right: auto;
		font-size: var(--enc-font-size-phone-title);
		font-weight: 700;
	}
	h3:focus-visible {
		outline: none;
	}
	.seg {
		display: flex;
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-surface-base);
	}
	.seg button {
		min-width: var(--enc-size-tap-min);
		min-height: var(--enc-size-tap-min);
		padding: 0 var(--enc-space-md);
		border: 0;
		border-radius: var(--enc-radius-pill);
		background: transparent;
		color: var(--enc-color-text-secondary);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-small);
		font-weight: 700;
		font-stretch: condensed;
	}
	.seg button[aria-pressed='true'] {
		background: var(--enc-color-accent-late);
		color: var(--enc-color-text-on-neon);
	}
	.rows {
		display: grid;
		gap: var(--enc-space-2xs);
		padding: 0;
		list-style: none;
	}
	.row {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
		padding: var(--enc-space-2xs) var(--enc-space-3xs) var(--enc-space-2xs) var(--enc-space-sm);
		border: var(--enc-border-hairline) solid transparent;
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-base);
	}
	.row[data-mine] {
		background: var(--enc-color-surface-raised);
		border-color: var(--enc-color-border-strong);
	}
	.place {
		flex: none;
		width: var(--enc-size-avatar);
		text-align: center;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-label);
		color: var(--enc-color-text-secondary);
		font-variant-numeric: tabular-nums;
	}
	.text {
		display: grid;
		flex: 1;
		min-width: 0;
	}
	/* One line each, full text in the row's name (DL-BLD-12). */
	.text b,
	.who {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	.who {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-primary);
	}
	.empty {
		padding: var(--enc-space-xl);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-sunken);
		color: var(--enc-color-text-secondary);
	}
</style>
