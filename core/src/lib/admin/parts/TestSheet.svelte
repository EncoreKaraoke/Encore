<!-- A-10 Test this worker: a sheet over A-08. Start POSTs `…/test`, then the steps are read back from `…/test/{testId}`
  each second until core runs none. Closing never stops a test: its id stays in `testing`, so reopening picks it up
  and A-08 shows "Testing…" beside the worker's status.
  shortcut: polled, as the route is, until the admin socket carries `admin.test` deltas (ENC-API-092). -->
<script module lang="ts">
	/** The running test per worker id, kept across the sheet's close (A-10 §6). */
	export const testing = $state<Record<string, string>>({});
</script>

<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { t } from '$lib/copy/en-admin';
	import { t as shared } from '$lib/copy';
	import type { WorkerTest } from '$lib/contract/admin-http';
	import type { JobType } from '$lib/contract/state';
	import type { ApiResult } from '$lib/party/api';
	import { dur } from '$lib/admin/format';
	import { DROPPED, spentOnClose, testOutcome, testRows } from '$lib/admin/test';
	import ErrorLine from './ErrorLine.svelte';
	import { ticking } from './clock.svelte';
	import StatusChip from './StatusChip.svelte';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import SheetActions from '$lib/components/enc/sheet/SheetActions.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';

	interface Props {
		open: boolean;
		workerId: string;
		name: string;
		does: Partial<Record<JobType, boolean>>;
		/** The page's admin request (a lost session goes to sign-in). */
		call: <T>(path: string, init?: RequestInit) => Promise<ApiResult<T>>;
		/** Why Start can't be pressed now (the admin socket is down), or undefined. */
		disabledReason?: string;
		onclose: () => void;
		onchangemodel: () => void;
	}
	let { open, workerId, name, does, call, disabledReason, onclose, onchangemodel }: Props = $props();

	const x = t.admin.test;
	const POLL_MS = 1000;
	let view = $state<WorkerTest | null>(null);
	/** Why Start didn't start one; `final` refusals end with Done, the rest keep Start. */
	let cantStart = $state<{ text: string; final: boolean } | null>(null);
	let starting = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;

	const base = $derived(`/api/admin/workers/${encodeURIComponent(workerId)}/test`);
	const rows = $derived(testRows(does, view));
	const outcome = $derived(testOutcome(view));
	const running = $derived(starting || Boolean(testing[workerId]) || (view !== null && !outcome));
	const nothingOn = $derived(rows.length === 0);

	async function poll(testId: string) {
		clearTimeout(timer);
		const res = await call<WorkerTest>(`${base}/${encodeURIComponent(testId)}`);
		// Left A-08 while this was on its way: no new timer. `testing` keeps the id, so the page's next mount reads on.
		if (destroyed) return;
		// Read on whether the sheet is open or not (A-10 §6), but only for the test still running: a Run again started
		// while this was on its way has its own chain.
		if (testing[workerId] !== testId) return;
		if (!res.ok && res.code === 'not_found') {
			// Gone (core restarted, or another worker's id): the sheet starts over.
			delete testing[workerId];
			view = null;
			return;
		}
		if (!res.ok) {
			// A dropped network or a core hiccup is not the test ending (A-10 §5 Offline, #4894): the steps it hasn't
			// reported stay Waiting, and the next read catches up.
			timer = setTimeout(() => void poll(testId), POLL_MS);
			return;
		}
		view = res.data;
		if (testOutcome(res.data)) delete testing[workerId];
		else timer = setTimeout(() => void poll(testId), POLL_MS);
	}

	async function start() {
		cantStart = null;
		view = null;
		starting = true;
		const res = await call<{ testId: string }>(base, { method: 'POST' });
		starting = false;
		if (!res.ok) {
			const detail = 'detail' in res ? res.detail : undefined;
			// A test already running is followed: its id comes with the 409 (A-10 §11, #5284).
			if (res.code === 'stale' && detail?.testId) testing[workerId] = detail.testId;
			cantStart =
				res.code === 'stale'
					? { text: detail?.reason === 'busy' ? x.cantStart.making(name) : x.cantStart.busy(name), final: true }
					: res.code === 'not_found'
						? { text: x.cantStart.offline(name), final: true }
						: // Only a worker that isn't connected is offline; anything else keeps Start (#5285).
							{ text: res.code === 'rate_limited' ? shared.errors.rate_limited : x.cantStart.failed, final: false };
			return;
		}
		testing[workerId] = res.data.testId;
	}
	// The refusal line stands until the followed test ends; then its result does.
	const refusal = $derived(outcome ? null : cantStart);

	// A finished test, or a refusal, is spent once the sheet closes on it (#4993): the next open is Ready to start. A
	// test still running keeps its steps, and one that ends while closed shows its result on the next open.
	let wasOpen = false;
	$effect(() => {
		const now = open;
		untrack(() => {
			if (spentOnClose(wasOpen, now, Boolean(testing[workerId]))) {
				view = null;
				cantStart = null;
			}
			wasOpen = now;
		});
	});

	// One read chain per running test, started here (by Start, or a test this page finds running), and kept going while
	// the sheet is closed: reopening shows its live state, and A-08's "Testing…" chip ends when the test does (#4860).
	$effect(() => {
		const id = testing[workerId];
		if (id) untrack(() => void poll(id));
	});
	let destroyed = false;
	onDestroy(() => {
		destroyed = true;
		clearTimeout(timer);
	});

	// §11 `runningFor`: the running step counts from its 10th second, on any worker (#4868). Core sends no start, so it
	// is when this page first saw the step run; a reopen mid-step counts from then.
	const RUN_SHOWN_S = 10;
	let runStart = $state<{ job: JobType; at: number } | null>(null);
	$effect(() => {
		const job = view?.running ?? null;
		untrack(() => {
			if (!job) runStart = null;
			else if (runStart?.job !== job) runStart = { job, at: Date.now() };
		});
	});
	const clock = ticking(1000);
	const runFor = $derived(runStart ? Math.floor((clock.now - runStart.at) / 1000) : 0);

	const errorText = (e: string) => (e === DROPPED ? x.droppedOff(name) : e);
</script>

<ResponsiveSheet open={open} title={x.title(name)} onclose={onclose}>
	{#if nothingOn}
		<p class="lead">{x.nothingOn}</p>
	{:else}
		<p class="lead">{x.body}</p>
		<ol class="steps">
			{#each rows as r (r.job)}
				<li class:no={r.state === 'no'}>
					<b>{x.step[r.job]}</b>
					{#if r.state === 'ok'}
						<StatusChip kind="ok" text={x.pass(dur((r.ms ?? 0) / 1000))} />
					{:else if r.state === 'no'}
						<StatusChip kind="no" text={x.fail} />
					{:else if r.state === 'run'}
						<StatusChip kind="info" text={runFor >= RUN_SHOWN_S ? x.runningFor(dur(runFor)) : x.running} spinner />
					{:else}
						<StatusChip kind="off" text={x.waiting} />
					{/if}
					{#if r.error}<div class="errw"><ErrorLine id="test-{r.job}-err" text={errorText(r.error)} /></div>{/if}
				</li>
			{/each}
		</ol>
	{/if}
	<p class="result" role="status" aria-live="polite">
		{#if refusal}
			<StatusChip kind="no" text={refusal.text} />
		{:else if outcome?.ok}
			<StatusChip kind="ok" text={x.passed} />
		{:else if outcome?.failed}
			<StatusChip kind="no" text={x.failedAt(x.step[outcome.failed])} />
		{/if}
	</p>

	{#snippet footer()}
		{#if nothingOn || refusal?.final || outcome?.ok}
			<SheetActions primary={{ label: x.done, onclick: onclose }} />
		{:else if outcome}
			<!-- Try again first and outlined; Change model is the filled one. -->
			<SheetActions
				primary={{
					label: x.again,
					variant: 'secondary',
					disabled: Boolean(disabledReason),
					disabledReason,
					onclick: () => void start()
				}}
				secondary={{ label: x.changeModel, variant: 'primary', onclick: onchangemodel }}
			/>
		{:else}
			<SheetActions
				primary={{
					label: x.start,
					icon: Check,
					loading: running,
					loadingLabel: x.testing,
					disabled: running || Boolean(disabledReason),
					disabledReason,
					onclick: () => void start()
				}}
			/>
		{/if}
	{/snippet}
</ResponsiveSheet>

<style>
	.steps {
		display: grid;
		gap: var(--enc-space-xs);
		margin: var(--enc-space-sm) 0 0;
		padding: 0;
		list-style: none;
	}
	.steps li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--enc-space-2xs) var(--enc-space-sm);
		padding: var(--enc-space-sm) var(--enc-space-md);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-raised);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	/* The prototype's sheet reads its line and its steps at full ink, not the sheet body's secondary. */
	.lead,
	.steps b {
		color: var(--enc-color-text-primary);
	}
	.steps li.no {
		background: var(--enc-color-status-error-plate);
		border-color: var(--enc-color-status-error-fg);
	}
	.errw {
		flex-basis: 100%;
		min-width: 0;
	}
	/* Empty until the test ends, and then as tall as its line: the prototype's `#tres` holds no room for it. */
	.result {
		margin: var(--enc-space-sm) 0 0;
	}
</style>
