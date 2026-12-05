<!-- A-23 §3 By worker and by model: how much faster the GPU splits stems, then per worker, per stem model and per lyrics
  reader. Each table scrolls inside its card, never the page. -->
<script lang="ts">
	import type { Metrics } from '$lib/contract';
	import { t } from '$lib/copy/en-admin';
	import Bolt from '$lib/components/enc/icons/Bolt.svelte';
	import MetricsTable from '../parts/MetricsTable.svelte';
	import StatusChip from '../parts/StatusChip.svelte';
	import { dur } from '../format';

	let { m }: { m: Metrics } = $props();
	const w = t.admin.metrics.who;
	const dev = t.admin.parts.device;

	/** A long aligner id breaks after each `_` on a phone (A-23 §3). */
	const breaks = (id: string | null | undefined) => id?.split(/(?<=_)/) ?? [w.notRecorded];
	const x = (v: number | null) => (v === null ? dur(null) : w.xSong(v.toFixed(2)));
	const gpu = $derived(m.gpuVsCpu.gpu > 0 && m.gpuVsCpu.cpu > 0 ? m.gpuVsCpu : null);
	const workerCols = [
		{ id: 'name', label: w.worker },
		{ id: 'device', label: w.device },
		{ id: 'jobs', label: w.jobs, num: true },
		{ id: 'download', label: w.download, num: true },
		{ id: 'stems', label: w.stems, num: true },
		{ id: 'lyrics', label: w.lyrics, num: true },
		{ id: 'speed', label: w.speed, num: true },
		{ id: 'failed', label: w.failures, num: true }
	];
	const workers = $derived(
		m.byWorker.map((r) => ({
			name: r.name,
			device: dev[r.device],
			jobs: r.jobs,
			download: dur(r.downloadSec),
			stems: dur(r.stemsSec),
			lyrics: dur(r.lyricsSec),
			speed: x(r.stemsSpeed),
			failed: r.failed
		}))
	);
	const modelCols = [
		{ id: 'label', label: w.model },
		{ id: 'runs', label: w.runs, num: true },
		{ id: 'avg', label: w.avg, num: true },
		{ id: 'speed', label: w.modelSpeed, num: true },
		{ id: 'on', label: w.on, wide: true }
	];
	const stems = $derived(
		m.byModel.map((r) => ({ label: r.label, runs: r.runs, avg: dur(r.avgSec), speed: x(r.speed), on: r.on.join(', ') }))
	);
	const readers = $derived(
		m.byAsr.map((r) => ({
			label: w.whisper(r.label),
			aligner: r.aligner,
			runs: r.runs,
			avg: dur(r.avgSec),
			speed: x(r.speed),
			on: r.on.join(', ')
		}))
	);
</script>

{#if gpu}
	<div class="banner" role="note">
		<Bolt aria-hidden="true" />
		<div>
			<b>{w.gpuBanner((gpu.cpu / gpu.gpu).toFixed(1))}</b>
			<p>{w.gpuLine(gpu.gpu.toFixed(2), gpu.cpu.toFixed(2))}</p>
		</div>
	</div>
{/if}
<div class="card scroll">
	<MetricsTable caption={w.perWorker} columns={workerCols} rows={workers}>
		{#snippet cell(id, row)}
			{#if id === 'failed'}
				<StatusChip kind={row.failed ? 'no' : 'ok'} text={row.failed ? w.failedN(row.failed) : w.none} />
			{:else}{row[id as keyof typeof row]}{/if}
		{/snippet}
	</MetricsTable>
</div>
<div class="grid2">
	<div class="card scroll">
		<h3>{w.stemModels}</h3>
		<MetricsTable caption={w.stemModels} columns={modelCols} rows={stems} />
	</div>
	<div class="card scroll">
		<h3>{w.readers}</h3>
		<MetricsTable caption={w.readers} columns={modelCols} rows={readers}>
			{#snippet cell(id, row)}
				{#if id === 'label'}
					{row.label}<br />
					<code>
						{#each breaks(row.aligner) as p, i (i)}{#if i}<wbr />{/if}{p}{/each}
					</code>
				{:else}{row[id as keyof typeof row]}{/if}
			{/snippet}
		</MetricsTable>
	</div>
</div>

<style>
	.banner {
		display: flex;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-md);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-status-info-plate);
		border: var(--enc-border-hairline) solid var(--enc-color-status-info-fg);
	}
	.banner :global(svg) {
		flex: none;
		inline-size: var(--enc-size-icon-sm);
		block-size: var(--enc-size-icon-sm);
		color: var(--enc-color-status-info-fg);
	}
	.banner p {
		margin: var(--enc-space-3xs) 0 0;
	}
	.card {
		display: grid;
		gap: var(--enc-space-xs);
		padding: var(--enc-space-md);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-base);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		min-width: 0;
	}
	.scroll {
		overflow-x: auto;
	}
	h3 {
		margin: 0;
		font-size: var(--enc-font-size-phone-body);
	}
	/* Side by side while each gets 400 px (A-23 §3). */
	.grid2 {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(var(--enc-size-phone) * 1.03)), 1fr));
		gap: var(--enc-space-md);
	}
	code {
		font-family: var(--enc-font-family-mono);
		font-size: var(--enc-font-size-phone-min);
		color: var(--enc-color-text-secondary);
	}
</style>
