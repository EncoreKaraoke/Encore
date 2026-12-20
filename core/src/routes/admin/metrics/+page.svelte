<!-- A-23 Processing metrics (#2099): how fast songs get made, where the time goes, which worker and model did what,
  the queue right now, what failed (with Re-make) and the trend, filtered by range, worker, model and job type, with
  the filtered attempts as CSV. Numbers first on a phone (R4B-13), each chart a sparkline row opening its sheet. -->
<script lang="ts">
	import { goto, pushState, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { onMount, tick } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import type { AttemptRow, FailurePage, JobKind, Metrics } from '$lib/contract';
	import { ASR_MODELS, SEPARATOR_ENGINES } from '$lib/contract';
	import { t } from '$lib/copy/en-admin';
	import { SEP } from '$lib/copy/sep';
	import { adminRequest, expiredSignInHref } from '$lib/admin/api';
	import { adminStore as s } from '$lib/admin/store.svelte';
	import { queueLine } from '$lib/admin/pulse';
	import { dur } from '$lib/admin/format';
	import {
		apiQuery,
		csvName,
		filtersOn,
		JOB_KINDS,
		pageQuery,
		RANGES,
		readQuery,
		type MetricsQuery,
		type Range
	} from '$lib/admin/metrics';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import FilterBar from '$lib/admin/parts/FilterBar.svelte';
	import SparkRow from '$lib/admin/parts/SparkRow.svelte';
	import StatusChip from '$lib/admin/parts/StatusChip.svelte';
	import TrendColumns from '$lib/admin/parts/TrendColumns.svelte';
	import FailureList from '$lib/admin/metrics/FailureList.svelte';
	import TimeGoes from '$lib/admin/metrics/TimeGoes.svelte';
	import WhoTables from '$lib/admin/metrics/WhoTables.svelte';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Down from '$lib/components/enc/icons/Down.svelte';
	import Info from '$lib/components/enc/icons/Info.svelte';
	import { Button } from '$lib/components/ui/button';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { toast } from '$lib/components/enc/toast/toast';

	const mt = t.admin.metrics;
	const fl = mt.filter;
	const here = '/admin/metrics';
	const POLL_MS = 60_000;
	const CHARTS = ['trend', 'time', 'fails', 'who'] as const;
	type Chart = (typeof CHARTS)[number];
	const RANGE_LABEL: Record<Range, string> = { 1: fl.today, 7: fl.d7, 30: fl.d30 };
	const SHEET_TITLE: Record<Chart, string> = {
		trend: mt.spark.trend,
		time: mt.time.title,
		fails: mt.fails.title,
		who: mt.who.title
	};

	// The href is expiredSignInHref's, built from this same-origin page.
	// eslint-disable-next-line svelte/no-navigation-without-resolve
	const lost = (href: string) => void goto(href, { replaceState: true });
	const call = <T,>(path: string, init: RequestInit = {}) =>
		adminRequest<T>(path, { headers: { 'content-type': 'application/json' }, ...init }, lost, here);

	const laptop = new MediaQuery('(width >= 60em)');
	let q = $state<MetricsQuery>(readQuery(page.url.searchParams));
	let m = $state<Metrics | null>(null);
	/** The phone's charts read at least a week: Today's numbers, and a week for the sparklines. */
	let week = $state<Metrics | null>(null);
	let fails = $state<FailurePage | null>(null);
	let failedLoad = $state(false);
	let failsFailed = $state(false);
	let busy = $state(false);
	let now = $state(Date.now());
	let queued = $state(new Set<string>());
	let asking = $state(new Set<string>());
	let moreOpen = $state(false);
	let allOpen = $state(false);
	let gettingMore = $state(false);

	/** The filtered numbers and the failures, together; a filter change keeps the old ones dimmed until they land. */
	async function load() {
		if (busy) return;
		busy = true;
		const asked = q;
		const [main, wk, fp] = await Promise.all([
			call<Metrics>(`/api/admin/metrics${apiQuery(asked)}`),
			asked.days < 7 ? call<Metrics>(`/api/admin/metrics${apiQuery(asked, 7)}`) : null,
			call<FailurePage>(`/api/admin/metrics/failures${apiQuery(asked)}`)
		]);
		busy = false;
		now = Date.now();
		failedLoad = !main.ok;
		if (main.ok) {
			m = main.data;
			week = wk?.ok ? wk.data : main.data;
		}
		failsFailed = !fp.ok;
		if (fp.ok) fails = fp.data;
		// A filter that changed while this was on its way gets its own numbers.
		if (asked !== q) await load();
	}

	/** A shallow entry for this page with the filters in its query (a reload or a shared link keeps them), plus `extra`. */
	function shallow(how: typeof pushState, extra: string, state: typeof page.state) {
		how(`${resolve('/admin/metrics')}${pageQuery(q)}${extra}`, state);
	}

	function setFilter(next: Partial<MetricsQuery>) {
		q = { ...q, ...next };
		shallow(replaceState, location.hash, page.state);
		void load();
	}

	onMount(() => {
		void load().then(async () => {
			await tick();
			if (location.hash === '#fails') document.getElementById('fails')?.scrollIntoView({ block: 'start' });
		});
		const poll = setInterval(() => document.visibilityState === 'visible' && void load(), POLL_MS);
		const seen = () => document.visibilityState === 'visible' && void load();
		document.addEventListener('visibilitychange', seen);
		return () => {
			clearInterval(poll);
			document.removeEventListener('visibilitychange', seen);
		};
	});

	// A-23 §5: "No songs made yet" is a box with no job log at all; a quiet range on one with history matches nothing.
	const noData = $derived(m !== null && m.fresh);
	const noMatch = $derived(m !== null && m.n === 0 && !m.fresh);
	const days = $derived(Math.max(7, q.days));
	const daily = $derived((week ?? m)?.daily.slice(-days) ?? []);
	const last = $derived(daily.at(-1));
	const gpuX = $derived(
		m && m.gpuVsCpu.gpu > 0 && m.gpuVsCpu.cpu > 0 ? (m.gpuVsCpu.cpu / m.gpuVsCpu.gpu).toFixed(1) : null
	);
	const jobs = $derived([...s.queue.running, ...s.queue.waiting]);
	const workerOptions = $derived.by(() => {
		const live = s.workerList.map((w) => ({ id: w.id, name: w.name, gpu: w.device.kind === 'gpu' }));
		// A worker that has since gone still has its history.
		const gone = (m?.byWorker ?? [])
			.filter((w) => !live.some((l) => l.id === w.workerId))
			.map((w) => ({ id: w.workerId, name: w.name, gpu: w.device === 'gpu' }));
		return [...live, ...gone].map((w) => ({ id: w.id, label: `${w.name} ${w.gpu ? fl.gpu : fl.cpu}` }));
	});
	const stemModels = SEPARATOR_ENGINES.filter((e) => e.id !== 'audiosep').flatMap((e) => e.models);
	const modelOptions = [
		...stemModels.map((x) => ({ id: x.id, label: x.label })),
		...ASR_MODELS.map((x) => ({ id: x.id, label: mt.who.whisper(x.id) }))
	];

	const asChart = (c: string | null | undefined) =>
		(CHARTS as readonly string[]).includes(c ?? '') ? (c as Chart) : null;
	/** A link opened straight to `?chart=`: its sheet is open until closed. */
	let linked = $state(asChart(page.url.searchParams.get('chart')));
	const chart = $derived(asChart(page.state.sheet?.match(/^chart:(\w+)$/)?.[1]) ?? linked);
	// AR-32: a shallow entry, so Back closes the sheet; the linked one closes in place.
	const openChart = (c: Chart) => shallow(pushState, `&chart=${c}`, { ...page.state, sheet: `chart:${c}` });
	function closeChart() {
		if (page.state.sheet?.startsWith('chart:')) return history.back();
		linked = null;
		shallow(replaceState, '', {});
	}

	async function remake(r: AttemptRow) {
		// Busy while the request is on its way; Queued only once the box said yes.
		asking = new Set([...asking, r.mediaId]);
		const res = await call<unknown>(`/api/admin/library/${encodeURIComponent(r.mediaId)}/remake`, {
			method: 'POST',
			body: JSON.stringify({ what: 'auto', using: 'default' })
		});
		asking = new Set([...asking].filter((id) => id !== r.mediaId));
		if (res.ok) {
			queued = new Set([...queued, r.mediaId]);
			return toast.info(mt.fails.toast(r.title), { durationMs: 4000 });
		}
		// Re-make starts again from a song that was made once; a first make that failed is made again from a pick.
		toast.fail(res.code === 'not_found' ? mt.fails.neverMade(r.title) : mt.fails.failed, { durationMs: 6000 });
	}

	async function moreFailures() {
		if (!fails?.next || gettingMore) return;
		gettingMore = true;
		const cursor = encodeURIComponent(fails.next);
		const res = await call<FailurePage>(`/api/admin/metrics/failures${apiQuery(q)}&cursor=${cursor}`);
		gettingMore = false;
		if (res.ok) fails = { items: [...fails.items, ...res.data.items], next: res.data.next };
	}

	async function downloadCsv() {
		const name = csvName(q);
		const res = await fetch(`/api/admin/metrics.csv${apiQuery(q)}`).catch(() => null);
		if (res?.status === 401 || res?.status === 403) return lost(expiredSignInHref(here));
		if (!res?.ok) return void toast.fail(mt.csvFailed, { durationMs: 6000 });
		const href = URL.createObjectURL(await res.blob());
		const a = Object.assign(document.createElement('a'), { href, download: name });
		document.body.append(a);
		a.click();
		a.remove();
		setTimeout(() => URL.revokeObjectURL(href), 1000);
		toast.info(mt.csvToast(name, m?.n ?? 0), { durationMs: 4000 });
	}

	const sinceText = (iso: string) => dur((now - Date.parse(iso)) / 1000);
	/** "For Kai · on Stage GPU · started 2 min ago": who it's for, where, and how long. */
	function queueSub(j: (typeof jobs)[number], line: ReturnType<typeof queueLine>) {
		const who = j.forName ? t.admin.queue.forName(j.forName) : t.admin.queue.nobody;
		const since = line.running ? mt.queue.started(sinceText(j.since)) : mt.queue.waiting(sinceText(j.since));
		return [who, line.sub, since].filter(Boolean).join(SEP);
	}
</script>

{#snippet rangeField()}
	<fieldset class="field range">
		<legend class="lab">{fl.range}</legend>
		<div class="seg">
			{#each RANGES as d (d)}
				<label>
					<input
						type="radio"
						name="mf-range"
						value={d}
						checked={d === q.days}
						onchange={() => setFilter({ days: d })}
					/>
					{#if d === q.days}<Check aria-hidden="true" />{/if}{RANGE_LABEL[d]}
				</label>
			{/each}
		</div>
	</fieldset>
{/snippet}

{#snippet moreFields()}
	<div class="field">
		<label for="mf-worker">{fl.worker}</label>
		<NativeSelect
			id="mf-worker"
			disabled={noData}
			value={q.worker ?? ''}
			onchange={(e: Event) => setFilter({ worker: (e.currentTarget as HTMLSelectElement).value || null })}
		>
			<option value="">{fl.allWorkers}</option>
			{#each workerOptions as w (w.id)}<option value={w.id}>{w.label}</option>{/each}
		</NativeSelect>
	</div>
	<div class="field">
		<label for="mf-model">{fl.model}</label>
		<NativeSelect
			id="mf-model"
			disabled={noData}
			value={q.model ?? ''}
			onchange={(e: Event) => setFilter({ model: (e.currentTarget as HTMLSelectElement).value || null })}
		>
			<option value="">{fl.allModels}</option>
			{#each modelOptions as o (o.id)}<option value={o.id}>{o.label}</option>{/each}
		</NativeSelect>
	</div>
	<div class="field">
		<label for="mf-type">{fl.type}</label>
		<NativeSelect
			id="mf-type"
			disabled={noData}
			value={q.type ?? ''}
			onchange={(e: Event) =>
				setFilter({ type: ((e.currentTarget as HTMLSelectElement).value || null) as JobKind | null })}
		>
			<option value="">{fl.allJobs}</option>
			{#each JOB_KINDS as k (k)}<option value={k}>{t.admin.jobs.name[k]}</option>{/each}
		</NativeSelect>
	</div>
	<div class="field">
		<span class="lab">{fl.export}</span>
		<span class="inrow">
			<Button
				variant="secondary"
				size="mini"
				aria-describedby="mf-n"
				disabled={noData || Boolean(s.offReason)}
				disabledReason={s.offReason}
				onclick={() => void downloadCsv()}><Down aria-hidden="true" />{fl.csv}</Button
			>
			<small id="mf-n">{fl.attempts(m?.n ?? 0)}</small>
		</span>
	</div>
{/snippet}

{#snippet filterCard()}
	<FilterBar
		id="mf"
		title={fl.title}
		moreLabel={fl.more(filtersOn(q))}
		bind:moreOpen={moreOpen}
		primary={rangeField}
		more={moreFields}
	/>
{/snippet}

{#snippet overview(x: Metrics)}
	<section class="sect" aria-labelledby="ov">
		<h2 id="ov">{mt.ov.title}</h2>
		<div class="card">
			<dl class="facts">
				<div>
					<dt>{mt.ov.today}</dt>
					<dd class="big">{x.overview.madeToday}</dd>
				</div>
				<div>
					<dt>{mt.ov.week}</dt>
					<dd class="big">{x.overview.madeWeek}</dd>
				</div>
				<div>
					<dt>{mt.ov.inFilter}</dt>
					<dd class="big">{x.overview.made}</dd>
				</div>
				<div>
					<dt>{mt.ov.median}</dt>
					<dd class="big">
						{x.overview.made ? dur(x.overview.p50ReadySec) : dur(null)}<small
							>{mt.ov.p90(x.overview.made ? dur(x.overview.p90ReadySec) : dur(null))}</small
						>
					</dd>
				</div>
				<div>
					<dt>{mt.ov.ok}</dt>
					<dd class="big">
						{mt.ov.pct(x.overview.okPct)}<small>{mt.ov.okOf(x.overview.made, x.overview.songs)}</small>
					</dd>
				</div>
				<div>
					<dt>{mt.ov.failed}</dt>
					<dd class="big">
						{mt.ov.pct(x.overview.failedPct)}<small
							>{mt.ov.failedLine(x.overview.songs - x.overview.made, x.overview.failedAttempts)}</small
						>
					</dd>
				</div>
			</dl>
			{#if x.tooFew}<p class="note"><Info aria-hidden="true" />{mt.ov.tooFew}</p>{/if}
		</div>
	</section>
{/snippet}

{#snippet queueSection()}
	<section class="sect" aria-labelledby="qn">
		<h2 id="qn">{mt.queue.title}</h2>
		{#if jobs.length}
			<ul class="list">
				{#each jobs as j (j.jobId)}
					{@const line = queueLine(j, s.workerList, s.blocked)}
					<li>
						<span class="tx">
							<b>{j.title}{SEP}{t.admin.jobs.name[j.kind]}</b>
							<small>{queueSub(j, line)}</small>
							{#if line.running && j.pct != null}
								<span class="meter" role="img" aria-label={t.admin.drawer.pct(j.pct)}
									><span style:width={t.admin.drawer.pct(j.pct)}></span></span
								>
							{/if}
						</span>
						<StatusChip kind={line.chip.kind} text={line.chip.text} />
					</li>
				{/each}
			</ul>
		{:else}
			<p class="card"><StatusChip kind="ok" text={mt.queue.none} /></p>
		{/if}
	</section>
{/snippet}

{#snippet failedCard()}
	<p class="card said" role="alert">
		{mt.loadFailed}{SEP}<Button variant="quiet" size="mini" onclick={() => void load()}>{mt.retry}</Button>
	</p>
{/snippet}

{#snippet failureList(rows: FailurePage['items'], onnavigate?: () => void)}
	<FailureList
		rows={rows}
		now={now}
		queued={queued}
		asking={asking}
		offReason={s.offReason}
		onremake={(r) => void remake(r)}
		onnavigate={onnavigate}
	/>
{/snippet}

<!-- Failures (all): the phone's "Failed or retried" row and Show all both page on by `cursor`, 50 at a time (A-23 §7). -->
{#snippet allFailures(got: FailurePage, onnavigate: () => void)}
	{@render failureList(got.items, onnavigate)}
	{#if got.next}
		<Button variant="quiet" size="tap" loading={gettingMore} onclick={() => void moreFailures()}>
			{mt.fails.more}
		</Button>
	{/if}
{/snippet}

{#snippet failuresSection(cap: number)}
	<section class="sect" aria-labelledby="fails">
		<h2 id="fails" tabindex="-1">{mt.fails.title}</h2>
		{#if failsFailed}
			{@render failedCard()}
		{:else if fails}
			{@render failureList(fails.items.slice(0, cap))}
			{#if m && m.overview.failedAttempts > cap}
				<Button variant="quiet" size="tap" onclick={() => (allOpen = true)}>
					{mt.fails.showAll(m.overview.failedAttempts)}
				</Button>
			{/if}
		{/if}
	</section>
{/snippet}

{#snippet trends(list: Metrics['daily'])}
	<section class="sect" aria-labelledby="tr">
		<h2 id="tr">{mt.trend.heading}</h2>
		<div class="card"><TrendColumns days={list} /></div>
	</section>
{/snippet}

<AdminPage title={mt.title} wide songsSwitch="metrics">
	{#if !laptop.current}
		<details class="about">
			<summary>{mt.aboutSummary}</summary>
			<p class="note">{mt.about}</p>
		</details>
	{/if}

	{#if failedLoad && !m}
		<!-- A-23 §5: errors are per section; Queue reads the live store and Failures has its own fetch (#5282). -->
		<div class="body" aria-busy={busy || undefined}>
			{@render filterCard()}
			{@render failedCard()}
			{@render queueSection()}
			{@render failuresSection(laptop.current ? 12 : 5)}
		</div>
	{:else if !m}
		<div class="sect" aria-busy="true">
			<Skeleton class="h-tile w-full" />
			<Skeleton class="h-tile-rail w-full" />
		</div>
	{:else}
		<!-- A read after the first that failed (a filter change offline, the poll, the tab coming back) leaves the last
		  numbers, which are not this filter's: they stay dimmed, with the section error under the Filter card, where the
		  change was made, until a read lands (#4902). -->
		<div class="body" class:dim={busy || failedLoad} aria-busy={busy || undefined}>
			<!-- A phone puts the numbers above the Filter card. The card itself sits outside every state's branch, so a
			  change that empties the results keeps it, and focus stays on the control just changed (A-23 §6). -->
			{#if !laptop.current && !noData && !noMatch}{@render overview(m)}{/if}
			{@render filterCard()}
			{#if failedLoad}{@render failedCard()}{/if}
			{#if noData}
				<p class="card">{mt.noData}</p>
			{:else if noMatch}
				<p class="card">{mt.noMatch}</p>
			{:else if laptop.current}
				{@render overview(m)}
				<section class="sect" aria-labelledby="tg">
					<h2 id="tg">{mt.time.title}</h2>
					<TimeGoes m={m} />
				</section>
				<section class="sect" aria-labelledby="pw">
					<h2 id="pw">{mt.who.title}</h2>
					<WhoTables m={m} />
				</section>
				{@render queueSection()}
				{@render failuresSection(12)}
				{@render trends(m.daily)}
			{:else}
				<section class="sect" aria-labelledby="sk">
					<h2 id="sk">{mt.spark.title(days)}</h2>
					<div class="card sparks">
						<SparkRow
							title={mt.spark.trend}
							now={mt.spark.trendNow(last?.made ?? 0, m.overview.made)}
							kind="ok"
							series={daily.map((d) => d.made)}
							words={mt.spark.perDay(daily.map((d) => d.made).join(', '))}
							chart="trend"
							onopen={() => openChart('trend')}
						/>
						<SparkRow
							title={mt.spark.time}
							now={mt.spark.timeNow(m.overview.made ? dur(m.overview.p50ReadySec) : dur(null))}
							kind="info"
							series={daily.map((d) => d.p50ReadySec ?? 0)}
							words={mt.spark.medianDay(
								daily.map((d) => (d.p50ReadySec === null ? mt.spark.noneDay : Math.round(d.p50ReadySec))).join(', ')
							)}
							chart="time"
							onopen={() => openChart('time')}
						/>
						<SparkRow
							title={mt.spark.fails}
							now={mt.spark.failsNow(last?.failed ?? 0, m.overview.failedAttempts)}
							kind="no"
							series={daily.map((d) => d.failed)}
							words={mt.spark.perDay(daily.map((d) => d.failed).join(', '))}
							chart="fails"
							onopen={() => openChart('fails')}
						/>
						<SparkRow
							title={mt.spark.who}
							now={gpuX ? mt.spark.whoNow(gpuX) : mt.spark.whoNone}
							kind="bars"
							series={m.byWorker.map((w) => w.jobs)}
							words={mt.spark.perWorker}
							chart="who"
							onopen={() => openChart('who')}
						/>
					</div>
				</section>
				{@render queueSection()}
				{@render failuresSection(5)}
			{/if}
		</div>
	{/if}
</AdminPage>

{#if m}
	<ResponsiveSheet open={chart !== null} title={chart ? SHEET_TITLE[chart] : ''} size="tall" onclose={closeChart}>
		{#if chart === 'trend'}
			<TrendColumns days={daily} />
		{:else if chart === 'time'}
			<TimeGoes m={m} onnavigate={closeChart} />
		{:else if chart === 'who'}
			<WhoTables m={m} />
		{:else if chart === 'fails' && fails}
			{@render allFailures(fails, closeChart)}
		{/if}
	</ResponsiveSheet>
	<ResponsiveSheet bind:open={allOpen} title={mt.fails.title} size="tall">
		{#if fails}{@render allFailures(fails, () => (allOpen = false))}{/if}
	</ResponsiveSheet>
{/if}

<style>
	/* The prototype's `.page` gap (admin.css) between the blocks. */
	.body {
		display: grid;
		gap: var(--enc-space-xl);
		min-width: 0;
	}
	/* Dimmed, all but the section error: it is the one line that is current (#4902). */
	.body > :global(*) {
		transition: opacity var(--enc-motion-duration-dim);
	}
	/* The numbers are stale; the error and the filters, which still work offline (§5), stay at full opacity. */
	.body.dim > :global(:not([role='alert'], [data-filter-bar])) {
		opacity: var(--enc-opacity-muted);
	}
	/* The prototype's `.sect` and its header's 3xs inset (admin.css). */
	.sect {
		display: grid;
		gap: var(--enc-space-sm);
		min-width: 0;
	}
	.sect h2,
	.card h2 {
		margin: 0;
		font-size: var(--enc-font-size-phone-body);
	}
	.sect > h2 {
		padding-inline: var(--enc-space-3xs);
	}
	.sect h2:focus {
		outline: none;
	}
	/* The prototype's admin `.card` (admin.css). */
	.card {
		display: grid;
		gap: var(--enc-space-md);
		margin: 0;
		padding: var(--enc-space-base);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		min-width: 0;
	}
	/* The error and its Try again are one line of text, as on every other admin page; a grid gave the button a row. */
	.card.said {
		display: block;
	}
	.sparks {
		padding: 0;
		gap: 0;
	}
	/* The prototype's `summary.lnk`: the fold's summary reads as a link (#4333). */
	.about summary {
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		min-block-size: var(--enc-size-tap-min);
		color: var(--enc-color-accent-add);
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
	.note {
		display: flex;
		gap: var(--enc-space-2xs);
		align-items: flex-start;
		margin: 0;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	.note :global(svg) {
		flex: none;
		inline-size: var(--enc-size-icon-xs);
		block-size: var(--enc-size-icon-xs);
	}
	/* The prototype's facts (admin.css `.facts`) at every width: as many across as fit, so 1 at 390, 3 at 768 and
	  1024, 5 at 1280 (#4333). */
	.facts {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(var(--enc-size-tile) * 0.95)), 1fr));
		gap: var(--enc-space-md) var(--enc-space-xl);
		margin: 0;
	}
	.facts dt {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	/* The prototype's `.facts dd`: tabular figures, so a number's width doesn't change with its digits. */
	.facts dd {
		margin: 0;
		font-variant-numeric: tabular-nums;
		overflow-wrap: anywhere;
	}
	.big {
		display: grid;
		font-family: var(--enc-font-family-sign);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-title);
		font-weight: var(--enc-font-weight-bold);
	}
	/* The prototype's `.facts dd small`: the value's sign face, regular. */
	.big small {
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-regular);
		color: var(--enc-color-text-secondary);
	}
	/* The prototype's `.field` (admin.css): its label is body size, semibold. */
	.field {
		display: grid;
		gap: var(--enc-space-2xs);
		min-width: 0;
	}
	.field label,
	.field .lab {
		font-weight: var(--enc-font-weight-semibold);
	}
	/* Export: the prototype's `.inrow`, the count beside Download CSV. */
	.inrow {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
	}
	.inrow small {
		white-space: nowrap;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	/* The date range: native radios drawn as C13's segmented control (SettingsRow's look). */
	fieldset.range {
		margin: 0;
		padding: 0;
		border: 0;
	}
	.range legend {
		padding: 0;
		margin-block-end: var(--enc-space-2xs);
	}
	/* The prototype's `.seg`: equal parts across the field, so below 70em, where the range has a row of its own
	  (R4B-12), it spans that row (#4333); the bar and its parts are pills, as the admin prototype's. */
	.seg {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: minmax(0, 1fr);
		gap: var(--enc-space-3xs);
		padding: var(--enc-space-3xs);
		border-radius: var(--enc-radius-pill);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		background: var(--enc-color-surface-base);
	}
	.field .seg label {
		position: relative;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--enc-space-3xs);
		min-width: var(--enc-size-tap);
		min-height: var(--enc-size-tap);
		padding: 0 var(--enc-space-2xs);
		border-radius: var(--enc-radius-pill);
		color: var(--enc-color-text-secondary);
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-label);
		cursor: pointer;
	}
	.seg input {
		position: absolute;
		inset: 0;
		margin: 0;
		opacity: 0;
		cursor: pointer;
	}
	.seg label:has(input:checked) {
		background: var(--enc-color-accent-late);
		color: var(--enc-color-text-on-neon);
	}
	.seg label:has(input:focus-visible) {
		outline: var(--enc-border-tube-pressed) solid var(--enc-color-accent-focus);
		outline-offset: var(--enc-border-focus-offset);
	}
	.seg :global(svg) {
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
	}
	.list {
		display: grid;
		margin: 0;
		padding: 0;
		list-style: none;
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-base);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.list li {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: center;
		gap: var(--enc-space-xs) var(--enc-space-md);
		padding: var(--enc-space-sm) var(--enc-space-md);
		border-block-start: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.list li:first-child {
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
	.tx small {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	.meter {
		display: block;
		block-size: 0.375rem;
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-surface-raised);
		overflow: hidden;
	}
	.meter span {
		display: block;
		block-size: 100%;
		background: var(--enc-color-accent-add);
	}
</style>
