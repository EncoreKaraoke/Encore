<!-- A-23 §3 Where the time goes: the typical song and the last 8, as stacked bars on one scale (each opens its log),
  and what workers report inside each step. -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import type { Metrics, StageSplit } from '$lib/contract';
	import { t } from '$lib/copy/en-admin';
	import StackBar, { type StackPart } from '../parts/StackBar.svelte';
	import MetricsTable from '../parts/MetricsTable.svelte';
	import { dur } from '../format';

	let { m, onnavigate }: { m: Metrics; onnavigate?: () => void } = $props();
	const tm = t.admin.metrics.time;
	const legend = t.admin.metrics.legend;

	const KEYS = ['wait', 'fetch', 'stems', 'lyrics'] as const;
	type Col = 'step' | 'part' | 'runs' | 'avg';
	const logHref = (id: string) => resolve('/admin/[...rest]', { rest: `metrics/${id}` });
	const parts = (s: StageSplit): StackPart[] => [
		{ id: 'wait', sec: s.waitSec },
		{ id: 'fetch', sec: s.downloadSec },
		{ id: 'stems', sec: s.stemsSec },
		{ id: 'lyrics', sec: s.lyricsSec }
	];
	const total = (s: StageSplit) => s.waitSec + s.downloadSec + s.stemsSec + s.lyricsSec;
	const scale = $derived(Math.max(total(m.timeSplit.typical), ...m.timeSplit.last8.map(total)) || 1);
	const columns = [
		{ id: 'step', label: tm.step },
		{ id: 'part', label: tm.part },
		{ id: 'runs', label: tm.runs, num: true },
		{ id: 'avg', label: tm.avg, num: true }
	];
	const rows = $derived(
		m.timeSplit.inside.map((r) => ({
			step: t.admin.jobs.name[r.jobType],
			part: r.part,
			runs: r.runs,
			avg: dur(r.avgSec)
		}))
	);
</script>

<div class="card">
	<ul class="legend">
		{#each KEYS as k (k)}
			<li><span class="sw k-{k}"></span>{legend[k]}</li>
		{/each}
	</ul>
	<!-- A link inside a sheet closes it first (A-23 §6). -->
	<ol class="bars" onclickcapture={(e) => (e.target as HTMLElement).closest('a') && onnavigate?.()}>
		<li><StackBar label={tm.typical} parts={parts(m.timeSplit.typical)} scale={scale} /></li>
		<!-- By place: a song made twice in the range (a re-make) is in the last 8 twice. -->
		{#each m.timeSplit.last8 as s, i (i)}
			<li><StackBar label={s.title} href={logHref(s.mediaId)} parts={parts(s)} scale={scale} /></li>
		{/each}
	</ol>
	<p class="note">{tm.note}</p>
	<details>
		<summary>{tm.inside}</summary>
		<MetricsTable caption={tm.inside} columns={columns} rows={rows}>
			{#snippet cell(id, row)}
				{#if id === 'part'}<code>{row.part}</code>{:else}{row[id as Col]}{/if}
			{/snippet}
		</MetricsTable>
	</details>
</div>

<style>
	.card {
		display: grid;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-md);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-base);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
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
		gap: var(--enc-space-3xs);
	}
	.sw {
		inline-size: var(--enc-size-icon-xs);
		block-size: var(--enc-size-icon-xs);
		border-radius: var(--enc-radius-sm);
	}
	/* StackBar's own segment colours. */
	.k-wait {
		background: repeating-linear-gradient(
			135deg,
			var(--enc-color-line-2) 0 0.2rem,
			var(--enc-color-surface-raised) 0.2rem 0.4rem
		);
	}
	.k-fetch {
		background: var(--enc-color-accent-add);
	}
	.k-stems {
		background: var(--enc-color-accent-primary);
	}
	.k-lyrics {
		background: var(--enc-color-accent-late);
	}
	.bars {
		display: grid;
		gap: var(--enc-space-sm);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.note {
		margin: 0;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	summary {
		cursor: pointer;
		min-block-size: var(--enc-size-tap-min);
		display: flex;
		align-items: center;
		font-weight: var(--enc-font-weight-semibold);
	}
	code {
		font-family: var(--enc-font-family-mono);
		overflow-wrap: anywhere;
	}
</style>
