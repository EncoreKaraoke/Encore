<!-- 00-shell §6 TrendColumns (A-23 §4): songs per day as columns, made solid and not made striped, with a legend that
  pairs each colour with a word (DS-06). The columns are enc's Columns: one `role="img"` whose label says every day. -->
<script lang="ts">
	import { t } from '$lib/copy/en-admin';
	import Columns from '$lib/components/enc/columns/Columns.svelte';

	interface Props {
		/** `date` is the day's ISO date (YYYY-MM-DD). */
		days: { date: string; made: number; failed: number }[];
	}
	let { days }: Props = $props();
	const tr = t.admin.metrics.trend;

	const long = $derived(days.length > 7);
	// A date as its weekday where it is a calendar day: no time zone moves it to another day.
	const dayOf = (iso: string) => new Date(`${iso}T12:00:00`);
	const weekday = (iso: string) => dayOf(iso).toLocaleDateString(undefined, { weekday: 'short' });
	const label = $derived(`${tr.title}. ${days.map((d) => tr.day(weekday(d.date), d.made, d.failed)).join('; ')}`);
	// A long range names every fifth day and the last, with its date, so the names fit.
	const axis = (iso: string, i: number) =>
		!long ? weekday(iso) : i % 5 === 0 || i === days.length - 1 ? `${weekday(iso)} ${dayOf(iso).getDate()}` : '';
	const cols = $derived(days.map((d, i) => ({ key: d.date, solid: d.made, striped: d.failed, axis: axis(d.date, i) })));
</script>

<div class="trend" data-part="trend-columns">
	<ul class="legend">
		<li><span class="sw" data-k="made"></span>{tr.made}</li>
		<li><span class="sw" data-k="failed"></span>{tr.notMade}</li>
	</ul>
	<Columns cols={cols} label={label} />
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
</style>
