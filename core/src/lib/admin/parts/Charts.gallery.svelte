<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';
	// Admin-only (AR-37a): shown in an app frame only when asked for by id, never in a guest frame (#5095).
	export const meta: SectionMeta = { id: 'AdminCharts', title: 'Admin charts and tables', surfaces: ['admin'] };
</script>

<!-- 00-shell §6's metrics parts (ENC-ADMA-004 slice 2) with sample numbers: the stack bars of A-23's "Where the time
  goes", the four phone sparkline rows, a week of trend columns, and A-23's By worker and model tables. -->
<script lang="ts">
	import type { Metrics } from '$lib/contract';
	import { t } from '$lib/copy/en-admin';
	import StackBar, { type StackPart } from './StackBar.svelte';
	import SparkRow from './SparkRow.svelte';
	import TrendColumns from './TrendColumns.svelte';
	import WhoTables from '../metrics/WhoTables.svelte';
	import { dur } from '../format';

	const legend = t.admin.metrics.legend;
	const sp = t.admin.metrics.spark;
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
		{ date: '2026-11-28', made: 4, failed: 0, p50ReadySec: 250 },
		{ date: '2026-11-29', made: 9, failed: 1, p50ReadySec: 310 },
		{ date: '2026-11-30', made: 2, failed: 0, p50ReadySec: 190 },
		{ date: '2026-12-01', made: 0, failed: 0, p50ReadySec: null },
		{ date: '2026-12-02', made: 6, failed: 2, p50ReadySec: 420 },
		{ date: '2026-12-03', made: 11, failed: 1, p50ReadySec: 280 },
		{ date: '2026-12-04', made: 7, failed: 0, p50ReadySec: 240 }
	];
	// What A-23's By worker and model section reads from the metrics answer.
	const who = {
		gpuVsCpu: { gpu: 0.31, cpu: 0.98 },
		byWorker: [
			{
				workerId: 'w1',
				name: 'Stage GPU',
				device: 'gpu',
				jobs: 41,
				downloadSec: 22,
				stemsSec: 80,
				lyricsSec: 48,
				stemsSpeed: 0.31,
				failed: 1
			},
			{
				workerId: 'w2',
				name: 'Kitchen laptop',
				device: 'cpu',
				jobs: 12,
				downloadSec: 30,
				stemsSec: 245,
				lyricsSec: 75,
				stemsSpeed: 0.98,
				failed: 0
			}
		],
		byModel: [
			{ model: 'bs_roformer', label: 'BS-RoFormer', runs: 41, avgSec: 80, speed: 0.31, on: ['Stage GPU'] },
			{ model: 'htdemucs', label: 'HTDemucs', runs: 12, avgSec: 245, speed: 0.98, on: ['Kitchen laptop'] }
		],
		byAsr: [
			{
				model: 'large-v3',
				label: 'large-v3',
				aligner: 'wav2vec2_base',
				runs: 53,
				avgSec: 52,
				speed: 0.2,
				on: ['Stage GPU', 'Kitchen laptop']
			}
		]
	} satisfies Pick<Metrics, 'gpuVsCpu' | 'byWorker' | 'byModel' | 'byAsr'>;
	const made = week.map((d) => d.made);
	const failed = week.map((d) => d.failed);
	// The four rows as A-23's phone charts card draws them.
	const sparks = [
		{
			title: sp.trend,
			now: sp.trendNow(7, 39),
			kind: 'ok',
			series: made,
			words: sp.perDay(made.join(', ')),
			chart: 'trend'
		},
		{
			title: sp.time,
			now: sp.timeNow(dur(270)),
			kind: 'info',
			series: week.map((d) => d.p50ReadySec ?? 0),
			words: sp.medianDay(week.map((d) => d.p50ReadySec ?? sp.noneDay).join(', ')),
			chart: 'time'
		},
		{
			title: sp.fails,
			now: sp.failsNow(0, 4),
			kind: 'no',
			series: failed,
			words: sp.perDay(failed.join(', ')),
			chart: 'fails'
		},
		{
			title: sp.who,
			now: sp.whoNow((0.98 / 0.31).toFixed(1)),
			kind: 'bars',
			series: who.byWorker.map((w) => w.jobs),
			words: sp.perWorker,
			chart: 'who'
		}
	] as const;
	const noop = () => {};
</script>

<div class="charts">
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

	<WhoTables m={who as Metrics} />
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
