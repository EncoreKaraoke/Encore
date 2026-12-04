<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';
	export const meta: SectionMeta = { id: 'AdminCharts', title: 'Admin charts and tables', surfaces: ['app'] };
</script>

<!-- 00-shell §6's metrics parts (ENC-ADMA-004 slice 2) with sample numbers: the stack bars of A-23's "Where the time
  goes", the four phone sparkline rows, a week of trend columns, and the per-worker table. -->
<script lang="ts">
	import { t } from '$lib/copy/en-admin';
	import StackBar, { type StackPart } from './StackBar.svelte';
	import SparkRow from './SparkRow.svelte';
	import TrendColumns from './TrendColumns.svelte';
	import MetricsTable from './MetricsTable.svelte';

	const legend = t.admin.metrics.legend;
	const bars: { label: string; parts: StackPart[] }[] = [
		{
			label: 'Typical song',
			parts: [
				{ id: 'wait', sec: 40 },
				{ id: 'fetch', sec: 25 },
				{ id: 'stems', sec: 140 },
				{ id: 'lyrics', sec: 55 }
			]
		},
		{
			label: 'Valerie',
			parts: [
				{ id: 'wait', sec: 210 },
				{ id: 'fetch', sec: 30 },
				{ id: 'stems', sec: 165 },
				{ id: 'lyrics', sec: 60 }
			]
		},
		{
			label: 'Dancing Queen',
			parts: [
				{ id: 'wait', sec: 5 },
				{ id: 'fetch', sec: 20 },
				{ id: 'stems', sec: 95 },
				{ id: 'lyrics', sec: 40 }
			]
		}
	];
	const scale = Math.max(...bars.map((b) => b.parts.reduce((n, p) => n + p.sec, 0)));
	const week = [
		{ date: '2026-11-28', made: 4, failed: 0 },
		{ date: '2026-11-29', made: 9, failed: 1 },
		{ date: '2026-11-30', made: 2, failed: 0 },
		{ date: '2026-12-01', made: 0, failed: 0 },
		{ date: '2026-12-02', made: 6, failed: 2 },
		{ date: '2026-12-03', made: 11, failed: 1 },
		{ date: '2026-12-04', made: 7, failed: 0 }
	];
	// A-23's stem models table. (The per-worker one says "Worker", which the gallery's guest copy check refuses.)
	const columns = [
		{ id: 'model', label: 'Model' },
		{ id: 'runs', label: 'Runs', num: true },
		{ id: 'avg', label: 'Average', num: true },
		{ id: 'speed', label: 'Speed', num: true },
		{ id: 'on', label: 'On', wide: true }
	];
	const rows = [
		{ model: 'BS-RoFormer', runs: 41, avg: '1 min 20 s', speed: '0.31× song', on: 'Stage GPU' },
		{ model: 'HTDemucs', runs: 12, avg: '4 min 5 s', speed: '0.98× song', on: 'Kitchen laptop' }
	];
	const sparks = [
		{
			title: 'Songs made per day',
			now: '7 today · 39 in this filter',
			kind: 'ok' as const,
			series: week.map((d) => d.made),
			words: 'Per day: 4, 9, 2, 0, 6, 11, 7',
			chart: 'trend' as const
		},
		{
			title: 'Failed or retried',
			now: '0 today · 4 in this filter',
			kind: 'no' as const,
			series: week.map((d) => d.failed),
			words: 'Per day: 0, 1, 0, 0, 2, 1, 0',
			chart: 'fails' as const
		}
	];
	const noop = () => {};
</script>

<div class="charts" data-ui="enc">
	<ul class="legend">
		<li>{legend.wait}</li>
		<li>{legend.fetch}</li>
		<li>{legend.stems}</li>
		<li>{legend.lyrics}</li>
	</ul>
	<ul class="bars">
		{#each bars as b (b.label)}<li><StackBar label={b.label} parts={b.parts} scale={scale} /></li>{/each}
	</ul>

	<div class="card">
		{#each sparks as sp (sp.chart)}<SparkRow {...sp} onopen={noop} />{/each}
	</div>

	<TrendColumns days={week} />

	<MetricsTable caption="Stem models" columns={columns} rows={rows} />
</div>

<style>
	.charts {
		display: grid;
		gap: var(--enc-space-lg);
		max-width: calc(var(--enc-size-phone) * 2.3);
	}
	.legend,
	.bars {
		display: grid;
		gap: var(--enc-space-sm);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-md);
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	.card {
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
	}
</style>
