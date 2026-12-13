<!-- 00-shell §5.3: "The box right now", the pill's sheet (C9 ResponsiveSheet, tall, no drag). It reads the AdminStore
  and keeps no copy. A link inside replaces the drawer's history entry, so it closes as the page changes.
  shortcut: no Guests asked section (a NeedsYouItem `ask` carries no asker's name yet), no failed-today rows
  (`failedToday.newest` is untyped until D-46 fills it); add each as it lands. The Admin key section links to A-20
  rather than holding its AdminLinkRow, which needs the page load's masked link and fetchLink, not the store. -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import Tag, { type TagVariant } from '$lib/components/enc/tag/Tag.svelte';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import { t } from '$lib/copy/en-admin';
	import { adminStore as s } from '../store.svelte';
	import { missingModel, queueLine, type Pulse, type QueueLine } from '../pulse';
	import type { Worker } from '$lib/contract/state';
	import { ticking } from '../parts/clock.svelte';

	interface Props {
		open: boolean;
		pulse: Pulse;
		onclose: () => void;
	}
	let { open, pulse: p, onclose }: Props = $props();
	const d = t.admin.drawer;

	const jobs = $derived([...s.queue.running, ...s.queue.waiting]);
	const chip: Record<QueueLine['chip']['kind'], TagVariant> = { warn: 'warn', info: 'info', no: 'no', off: 'neutral' };

	const clock = ticking();
	const ws = t.admin.workers.status;
	function statusOf(w: Worker): { variant: TagVariant; text: string } {
		if (missingModel(w)) return { variant: 'warn', text: d.status.problem };
		if (w.status === 'problem') return { variant: 'warn', text: ws.problem(w.problem ?? '') };
		if (w.status === 'offline') return { variant: 'warn', text: d.status.offline };
		return { variant: 'ok', text: w.status === 'working' ? ws.working : ws.idle };
	}

	/** An admin page that has no route of its own yet goes through the gated catch-all. */
	const at = (rest: string) => resolve('/admin/[...rest]', { rest });

	function go(e: MouseEvent & { currentTarget: HTMLAnchorElement }) {
		if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
		e.preventDefault();
		// Over the drawer's own entry, so Back from the page doesn't reopen it. The href is the link's, from resolve().
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		void goto(e.currentTarget.href, { replaceState: true });
	}
</script>

<ResponsiveSheet open={open} title={d.title} size="tall" onclose={onclose} data-region="box-drawer">
	<section aria-labelledby="dw-w">
		<h2 id="dw-w">{d.workers(p.up, p.all)}</h2>
		{#if s.workerList.length}
			<ul>
				{#each s.workerList as w (w.id)}
					<!-- A-07's status words, Working and Idle too (#4868). -->
					{@const word = statusOf(w)}
					<li>
						<a class="item" class:off={w.status === 'offline'} href={at(`workers/${w.id}`)} onclick={go}>
							<span class="dev" aria-hidden="true">{d.device[w.device.kind]}</span>
							<span class="tx"><b>{w.name}</b></span>
							<Tag variant={word.variant} label={word.text} />
							<span class="chev"><Back aria-hidden="true" /></span>
						</a>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="card"><Tag variant="no" icon={Alert} label={t.admin.pulse.noWorker} /></p>
		{/if}
	</section>

	{#if s.blocked.length && s.workerList.length}
		<div class="banner" role="status">
			<Alert aria-hidden="true" />
			<div><b>{d.blocked(s.blocked)}</b></div>
		</div>
	{/if}

	<section aria-labelledby="dw-q">
		<h2 id="dw-q">{d.making(p.running, p.waiting)}</h2>
		{#if jobs.length}
			<ul>
				{#each jobs as j (j.jobId)}
					{@const line = queueLine(j, s.workerList, s.blocked, clock.now)}
					<li>
						<a class="item" href={at(`metrics/${j.mediaId}`)} onclick={go}>
							<span class="tx">
								<b>{j.title}</b>
								<small>{line.sub}</small>
								{#if line.running && j.pct}
									<span class="meter" role="img" aria-label={d.pct(j.pct)}
										><span style:width={d.pct(j.pct)}></span></span
									>
								{:else if line.running}
									<!-- No progress from the worker yet: a moving bar, not a 0 % that reads as stuck (#5202). -->
									<span class="meter busy" aria-hidden="true"><span></span></span>
								{/if}
							</span>
							<Tag variant={chip[line.chip.kind]} label={line.chip.text} />
						</a>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="card"><Tag variant="ok" label={d.nothingMade} /></p>
		{/if}
	</section>

	<section aria-labelledby="dw-f">
		<header>
			<h2 id="dw-f">{d.failed(s.failedToday.attempts)}</h2>
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve()'s path plus A-23's #fails -->
			<a class="lnk" href={`${at('metrics')}#fails`} onclick={go}>{d.allFailures}</a>
		</header>
		{#if !s.failedToday.attempts}<p class="card"><Tag variant="ok" label={d.nothingFailed} /></p>{/if}
	</section>

	<section aria-labelledby="dw-k">
		<h2 id="dw-k">{d.key}</h2>
		<a class="item" href={resolve('/admin/access')} onclick={go}>
			<Lock aria-hidden="true" />
			<span class="tx"><b>{d.access}</b></span>
			<span class="chev"><Back aria-hidden="true" /></span>
		</a>
	</section>
</ResponsiveSheet>

<style>
	section {
		display: grid;
		gap: var(--enc-space-xs);
		margin-bottom: var(--enc-space-lg);
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--enc-space-sm);
	}
	h2 {
		margin: 0;
		font-size: var(--enc-font-size-phone-label);
	}
	ul {
		display: grid;
		gap: var(--enc-space-2xs);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.item {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
		padding: var(--enc-space-xs) var(--enc-space-sm);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		text-decoration: none;
	}
	.item.off {
		color: var(--enc-color-text-secondary);
	}
	.item > :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-text-secondary);
	}
	.tx {
		display: grid;
		flex: 1 1 auto;
		gap: var(--enc-space-3xs);
		min-width: 0;
	}
	small {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	.dev {
		display: grid;
		place-items: center;
		flex: none;
		width: var(--enc-size-icon-lg);
		height: var(--enc-size-icon-lg);
		border-radius: var(--enc-radius-sm);
		background: var(--enc-color-ink-1);
		font-size: var(--enc-font-size-phone-min);
		font-weight: var(--enc-font-weight-bold);
	}
	.chev {
		display: flex;
		flex: none;
		transform: rotate(180deg);
		color: var(--enc-color-text-secondary);
	}
	.chev :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	.meter {
		display: block;
		height: var(--enc-space-3xs);
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-ink-1);
		overflow: hidden;
	}
	.meter span {
		display: block;
		height: 100%;
		background: var(--enc-color-accent-add);
	}
	.meter.busy span {
		width: 30%;
		animation: busy 1.6s ease-in-out infinite alternate;
	}
	@keyframes busy {
		to {
			transform: translateX(233%);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.meter.busy span {
			animation: none;
			width: 100%;
			opacity: 0.4;
		}
	}
	.card {
		margin: 0;
		padding: var(--enc-space-sm);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-base);
	}
	.banner {
		display: flex;
		gap: var(--enc-space-sm);
		margin-bottom: var(--enc-space-lg);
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
	.lnk {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: var(--enc-size-tap-min);
		min-height: var(--enc-size-tap-min);
		color: var(--enc-color-text-primary);
		font-size: var(--enc-font-size-phone-small);
	}
</style>
