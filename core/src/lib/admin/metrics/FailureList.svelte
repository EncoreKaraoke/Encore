<!-- A-23 §5 Failures: each failed or retried attempt, newest first, with its worker's error line and Re-make. A title
  opens the song's log (A-24). -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import type { AttemptRow } from '$lib/contract';
	import { t } from '$lib/copy/en-admin';
	import { Button } from '$lib/components/ui/button';
	import ErrorLine from '../parts/ErrorLine.svelte';
	import StatusChip from '../parts/StatusChip.svelte';
	import { whenText } from '../format';

	interface Props {
		rows: AttemptRow[];
		now: number;
		/** Songs whose Re-make is queued, or on its way. */
		queued: ReadonlySet<string>;
		offReason?: string;
		onremake: (row: AttemptRow) => void;
		/** Inside a sheet, where a link closes it first. */
		onnavigate?: () => void;
	}
	let { rows, now, queued, offReason, onremake, onnavigate }: Props = $props();
	const f = t.admin.metrics.fails;
	const jobName = t.admin.jobs.name;
	const dev = t.admin.metrics.filter;
	const logHref = (id: string) => resolve('/admin/[...rest]', { rest: `metrics/${id}` });
	const where = (r: AttemptRow) =>
		`${r.workerName} ${r.device === 'gpu' ? dev.gpu : dev.cpu} · ${r.finishedAt ? whenText(r.finishedAt, now) : ''}`;
	const chip = (r: AttemptRow) =>
		r.outcome === 'retried'
			? ({ kind: 'warn', text: f.retried } as const)
			: ({ kind: 'no', text: f.failedChip } as const);
</script>

{#if rows.length}
	<ul class="list" data-part="failures">
		{#each rows as r (r.id)}
			<li>
				<span class="tx">
					<b><a href={logHref(r.mediaId)} onclick={onnavigate}>{r.title}</a>{f.step(jobName[r.kind], r.attempt)}</b>
					<small>{where(r)}</small>
					{#if r.error}<ErrorLine id="fe-{r.id}" text={r.error} />{/if}
				</span>
				<span class="end">
					<StatusChip {...chip(r)} />
					<Button
						variant="secondary"
						size="tap"
						disabled={queued.has(r.mediaId) || Boolean(offReason)}
						disabledReason={offReason}
						onclick={() => onremake(r)}>{queued.has(r.mediaId) ? f.queued : f.remake}</Button
					>
				</span>
			</li>
		{/each}
	</ul>
{:else}
	<p class="card"><StatusChip kind="ok" text={f.none} /></p>
{/if}

<style>
	.list {
		display: grid;
		margin: 0;
		padding: 0;
		list-style: none;
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-base);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	li {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: center;
		gap: var(--enc-space-xs) var(--enc-space-md);
		padding: var(--enc-space-sm) var(--enc-space-md);
		border-block-start: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	li:first-child {
		border-block-start: none;
	}
	.tx {
		display: grid;
		gap: var(--enc-space-3xs);
		flex: 1 1 calc(var(--enc-size-phone) * 0.6);
		min-width: 0;
	}
	.tx b {
		overflow-wrap: anywhere;
	}
	.tx a {
		color: inherit;
	}
	.tx small {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	.end {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
	}
	.card {
		margin: 0;
		padding: var(--enc-space-md);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-base);
	}
</style>
