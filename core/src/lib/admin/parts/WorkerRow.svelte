<!-- 00-shell §6 / A-07 §4 WorkerRow: one worker as a link to its page. Device badge, name and id, its status, what
  it's doing now, the jobs it does, and the changed-settings badge; the machine facts are its page's (R5-99). The end and the chevron
  sit at the row's end, wrapping to their own line when the text needs the width. `compact` is the drawer's. -->
<script lang="ts">
	import type { JobType, Worker } from '$lib/contract/state';
	import { t } from '$lib/copy/en-admin';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import DeviceBadge from './DeviceBadge.svelte';
	import StatusChip, { type StatusKind } from './StatusChip.svelte';
	import { agoText } from './ago';

	interface WorkerRowProps {
		worker: Worker;
		differs: number;
		modelMissing: boolean;
		compact?: boolean;
		href: string;
		/** The clock "last seen" is read against; the page passes its own. */
		now?: number;
	}
	let { worker, differs, modelMissing, compact = false, href, now = Date.now() }: WorkerRowProps = $props();

	const w = t.admin.workers;
	const JOBS: readonly JobType[] = ['fetch', 'stems', 'align'];
	const baseJob = (kind: string): JobType =>
		kind.startsWith('align') ? 'align' : kind === 'fetch' ? 'fetch' : 'stems';

	// A-07 § Status words: Working is `ok`, a problem `warn`.
	const status = $derived.by((): { kind: StatusKind; text: string } => {
		if (modelMissing) return { kind: 'warn', text: w.status.missing };
		if (worker.status === 'problem') return { kind: 'warn', text: w.status.problem(worker.problem ?? '') };
		if (worker.status === 'offline') return { kind: 'off', text: w.status.offline(agoText(worker.lastSeen, now)) };
		if (worker.status === 'working') return { kind: 'ok', text: w.status.working };
		return { kind: 'ok', text: w.status.idle };
	});
	const doing = $derived(worker.now ? w.doing[baseJob(worker.now.kind)] : null);
	const offline = $derived(worker.status === 'offline');
</script>

<li class="worker" data-status={worker.status} data-compact={compact ? '' : undefined}>
	<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the page passes a resolved href -->
	<a class="link" href={href} data-worker={worker.id}>
		<DeviceBadge kind={worker.device.kind} />
		<span class="body">
			<!-- The id only when it says something the name doesn't (#5202). -->
			<span class="who"
				><b class="name">{worker.name}</b>{#if worker.id !== worker.name}
					<small class="id">{worker.id}</small>{/if}</span
			>
			<span class="state"><StatusChip {...status} /></span>
			<!-- w.now's words, the song's title in italics as the prototype's `<i>`. -->
			{#if doing && worker.now && !compact}<span class="now"
					>{w.nowLead(doing)}<i>{worker.now.title}</i>{w.nowPct(worker.now.pct)}</span
				>{/if}
			{#if !compact}
				<span class="jobs">
					{#each JOBS as job (job)}
						{@const label = w.job[job]}
						{#if !worker.does[job]}
							<Tag icon={Close} label={w.jobOff(label)} />
						{:else if offline}
							<Tag icon={Clock} label={w.jobWhenBack(label)} />
						{:else}
							<Tag variant="ok" icon={Check} label={label} />
						{/if}
					{/each}
				</span>
			{/if}
		</span>
		<span class="end">
			{#if worker.outdated}<Tag variant="warn" label={w.badge.outdated} />{/if}
			{#if differs > 0}<Tag variant="info" label={w.badge.changed(differs)} />{/if}
			<span class="chev" aria-hidden="true"><Back /></span>
		</span>
	</a>
</li>

<style>
	.worker {
		list-style: none;
		min-width: 0;
	}
	/* The prototype's list `.item`: badge, the text, then the end, centred; the end wraps last when the text needs
	   the width (admin.css `.item`). The list's card and dividers are the page's. */
	.link {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-md);
		min-width: 0;
		min-block-size: var(--enc-size-row);
		padding: var(--enc-space-sm) var(--enc-space-base);
		color: var(--enc-color-text-primary);
		text-decoration: none;
	}
	.worker[data-status='offline'] .link,
	.worker[data-status='offline'] .name {
		color: var(--enc-color-text-secondary);
	}
	.body {
		display: grid;
		flex: 1 1 calc(var(--enc-size-tile) * 1.4);
		gap: var(--enc-space-3xs);
		min-width: 0;
	}
	.who {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.name {
		font-weight: var(--enc-font-weight-bold);
	}
	/* The id breaks at its own `-` first, and anywhere only when one part alone is wider than the row (A-07 §5). */
	.id {
		overflow-wrap: break-word;
		font-family: var(--enc-font-family-mono);
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	/* Flex, so the row is the chip's height, with no line box under it. */
	.state {
		display: flex;
		justify-self: start;
	}
	.end {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
		margin-left: auto;
	}
	.chev {
		display: inline-flex;
		color: var(--enc-color-text-secondary);
		transform: scaleX(-1);
	}
	.chev :global(svg) {
		inline-size: var(--enc-size-icon-sm);
		block-size: var(--enc-size-icon-sm);
	}
	.now {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
		overflow-wrap: anywhere;
	}
	.jobs {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-2xs);
	}
	/* 320 px at 130 %: a badge wraps inside the row rather than push it wider. */
	.end :global(.tag),
	.jobs :global(.tag) {
		white-space: normal;
		max-inline-size: 100%;
	}
</style>
