<!-- 00-shell §6 TrendColumns (A-23 §4): songs per day as columns, made solid and not made striped, with a legend that
  pairs each colour with a word (DS-06). The columns are one `role="img"` whose label says every day; the day names
  under them are decorative. -->
<script lang="ts">
	import { t } from '$lib/copy/en-admin';

	interface Props {
		/** `date` is the day's ISO date (YYYY-MM-DD). */
		days: { date: string; made: number; failed: number }[];
	}
	let { days }: Props = $props();
	const tr = t.admin.metrics.trend;

	const long = $derived(days.length > 7);
	const max = $derived(Math.max(...days.map((d) => d.made + d.failed), 0) || 1);
	// A date as its weekday where it is a calendar day: no time zone moves it to another day.
	const dayOf = (iso: string) => new Date(`${iso}T12:00:00`);
	const weekday = (iso: string) => dayOf(iso).toLocaleDateString(undefined, { weekday: 'short' });
	const label = $derived(`${tr.title}. ${days.map((d) => tr.day(weekday(d.date), d.made, d.failed)).join('; ')}`);
	// A long range names every fifth day and the last, with its date, so the names fit.
	const axis = (iso: string, i: number) =>
		!long ? weekday(iso) : i % 5 === 0 || i === days.length - 1 ? `${weekday(iso)} ${dayOf(iso).getDate()}` : '';
</script>

<div class="trend" data-part="trend-columns">
	<ul class="legend">
		<li><span class="sw" data-k="made"></span>{tr.made}</li>
		<li><span class="sw" data-k="failed"></span>{tr.notMade}</li>
	</ul>
	<div class="cols" role="img" aria-label={label}>
		{#each days as d (d.date)}
			{@const total = d.made + d.failed}
			<div class="col">
				<span data-k="made" style:height="{((d.made / max) * 100).toFixed(1)}%"></span>
				<span data-k="failed" style:height="{((d.failed / max) * 100).toFixed(1)}%"></span>
				{#if total && (!long || total === max)}
					<i style:bottom="calc({((total / max) * 100).toFixed(1)}% + 0.1rem)">{total}</i>
				{/if}
			</div>
		{/each}
	</div>
	<div class="xax" aria-hidden="true">
		{#each days as d, i (d.date)}<span>{axis(d.date, i)}</span>{/each}
	</div>
</div>

<style>
	.trend {
		display: grid;
		gap: var(--enc-space-sm);
		min-width: 0;
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-2xs) var(--enc-space-md);
		margin: 0;
		padding: 0;
		list-style: none;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	.legend li {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-2xs);
	}
	.sw {
		display: inline-block;
		width: var(--enc-space-base);
		height: var(--enc-space-base);
		border: var(--enc-border-hairline) solid var(--enc-color-border-strong);
		border-radius: var(--enc-radius-xs);
	}
	[data-k='made'] {
		background: var(--enc-color-accent-add);
	}
	[data-k='failed'] {
		background: repeating-linear-gradient(
			135deg,
			var(--enc-color-status-error-fg) 0 0.2rem,
			var(--enc-color-status-error-plate) 0.2rem 0.4rem
		);
	}
	.cols {
		display: flex;
		align-items: flex-end;
		gap: 1px;
		min-width: 0;
		height: calc(var(--enc-size-tile) * 0.9);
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
