<!-- 00-shell §6's columns, drawn for A-23's TrendColumns and The room loves' weeks (#2881): each a solid part with an
  optional striped one stacked on it. One `role="img"` whose label says every column; the axis under them is
  decorative, and left out when no column names itself. -->
<script lang="ts">
	interface Props {
		cols: { key: string; solid: number; striped?: number; axis?: string }[];
		label: string;
	}
	let { cols, label }: Props = $props();

	const long = $derived(cols.length > 7);
	const max = $derived(Math.max(...cols.map((c) => c.solid + (c.striped ?? 0)), 0) || 1);
	const pct = (n: number) => `${((n / max) * 100).toFixed(1)}%`;
</script>

<div class="cols" role="img" aria-label={label}>
	{#each cols as c (c.key)}
		{@const total = c.solid + (c.striped ?? 0)}
		<div class="col">
			<span data-k="solid" style:height={pct(c.solid)}></span>
			{#if c.striped !== undefined}<span data-k="striped" style:height={pct(c.striped)}></span>{/if}
			<!-- A long run numbers only its tallest column, so the numbers fit. -->
			{#if total && (!long || total === max)}
				<i style:bottom="calc({pct(total)} + 0.1rem)">{total}</i>
			{/if}
		</div>
	{/each}
</div>
{#if cols.some((c) => c.axis)}
	<div class="xax" aria-hidden="true">
		{#each cols as c (c.key)}<span>{c.axis ?? ''}</span>{/each}
	</div>
{/if}

<style>
	.cols {
		display: flex;
		align-items: flex-end;
		gap: 1px;
		min-width: 0;
		height: var(--cols-h, calc(var(--enc-size-tile) * 0.9));
		padding-top: var(--enc-space-lg);
		border-bottom: var(--enc-border-hairline) solid var(--enc-color-border-strong);
	}
	.col {
		position: relative;
		display: flex;
		flex: 1 1 0;
		flex-direction: column-reverse;
		min-width: 0;
		height: 100%;
	}
	.col > span {
		display: block;
		min-height: 0;
	}
	[data-k='solid'] {
		background: var(--enc-color-accent-add);
	}
	[data-k='striped'] {
		background: repeating-linear-gradient(
			135deg,
			var(--enc-color-status-error-fg) 0 0.2rem,
			var(--enc-color-status-error-plate) 0.2rem 0.4rem
		);
	}
	i {
		position: absolute;
		inset-inline: 0;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-min);
		font-style: normal;
		font-variant-numeric: tabular-nums;
		text-align: center;
	}
	.xax {
		display: flex;
		gap: 1px;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-min);
	}
	.xax > span {
		flex: 1 1 0;
		min-width: 0;
		overflow: hidden;
		text-align: center;
		white-space: nowrap;
	}
</style>
