<!-- A-07 Workers (#2082): every worker the box knows, from the admin store (the channel's snapshot and deltas). With
  none, the one command that starts one. The worker token is only ever its last 4 characters (`box.workerTokenTail`). -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy/en-admin';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import CommandBlock from '$lib/admin/parts/CommandBlock.svelte';
	import WorkerRow from '$lib/admin/parts/WorkerRow.svelte';
	import { adminStore as s } from '$lib/admin/store.svelte';
	import { missingModel } from '$lib/admin/pulse';
	import { sortWorkers, workerCoreUrl, workersSummary } from '$lib/admin/workers';

	const w = t.admin.workers;
	const list = $derived(sortWorkers(s.workerList));
	const sub = $derived(list.length ? workersSummary(list, s.queue) : w.intro);
	const blocked = $derived(s.blocked.map((j) => t.admin.queue.jobs[j]).join(w.blocked.or));
	const url = $derived(workerCoreUrl(s.box?.joinUrl ?? ''));
	const tail = $derived(s.box?.workerTokenTail ?? null);
	const note = $derived(tail ? w.empty.note(url, tail) : w.empty.noteNoToken(url));
</script>

<AdminPage title={w.title} sub={sub}>
	{#if s.ready}
		<!-- With no worker at all the pill already says so; the banner is for workers that don't cover a job. -->
		{#if s.blocked.length && list.length}
			<div class="banner" role="status">
				<Alert aria-hidden="true" />
				<div>
					<b>{w.blocked.title(blocked)}</b>
					<p>{w.blocked.line}</p>
				</div>
			</div>
		{/if}
		{#if list.length}
			<ul class="list">
				{#each list as worker (worker.id)}
					<WorkerRow
						worker={worker}
						differs={worker.differs}
						modelMissing={missingModel(worker)}
						href={resolve('/admin/[...rest]', { rest: `workers/${worker.id}` })}
					/>
				{/each}
			</ul>
		{:else}
			<section class="card" aria-labelledby="w-empty">
				<h2 id="w-empty">{w.empty.title}</h2>
				<p>{w.empty.line}</p>
				<CommandBlock id="w-cmd" text={w.empty.cmd} />
				<!-- Odd parts are the {code} ones: the address, the variable's name and the masked token. -->
				<p class="note">
					{#each note as part, i (i)}{#if i % 2}<code>{part}</code>{:else}{part}{/if}{/each}
				</p>
			</section>
		{/if}
	{/if}
</AdminPage>

<style>
	/* The prototype's `.list`: one card, a hairline between rows. */
	.list {
		display: grid;
		min-width: 0;
		margin: 0;
		padding: 0;
		overflow: hidden;
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
	}
	.list > :global(* + *) {
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.banner {
		display: flex;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-md);
		border: var(--enc-border-line) solid var(--enc-color-status-error-fg);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-status-error-plate);
	}
	.banner :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-status-error-text);
	}
	.banner p {
		margin: var(--enc-space-3xs) 0 0;
		font-size: var(--enc-font-size-phone-small);
	}
	.card {
		display: grid;
		gap: var(--enc-space-md);
		padding: var(--enc-space-base);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.card h2,
	.card p {
		margin: 0;
	}
	/* The admin's h2 (admin/admin.css): a label, not a sign. */
	.card h2 {
		font-size: var(--enc-font-size-phone-label);
		font-weight: var(--enc-font-weight-bold);
		color: var(--enc-color-text-secondary);
	}
	.note {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
		overflow-wrap: anywhere;
	}
</style>
