<!-- A-08 Worker detail (#2083): one worker's head from the admin store, its job types on or off (the last online worker
  for a job asks first, R4B-02), its models, sliders, timing and steppers (saved on change, C-SET-01), Rename, Reset
  all, Forget with Undo, its machine and its last 10 jobs. -->
<script module lang="ts">
	// vite.config.ts `define`: true in dev and fixture builds only.
	declare const __ENCORE_FIXTURES__: boolean | undefined;
</script>

<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy/en-admin';
	import { SEP } from '$lib/copy/sep';
	import { overrideCount, PROFILE_JOBS, type ModelInfo, type ModelOverrides, type ProfileJob } from '$lib/contract';
	import type { AttemptRow, WorkerSettings } from '$lib/contract/admin-http';
	import type { JobType } from '$lib/contract/state';
	import { adminRequest } from '$lib/admin/api';
	import { adminStore as s } from '$lib/admin/store.svelte';
	import { agoText } from '$lib/admin/parts/ago';
	import { dur, whenText } from '$lib/admin/format';
	import {
		ASR_STEPS,
		clockOf,
		jobTypeOf,
		lastOnlineFor,
		machineLine,
		nearestStep,
		saveStep,
		slowOnCpu,
		STEM_STEPS,
		stemOptions,
		stemRank,
		stepOf,
		stepWord,
		tooBigFor
	} from '$lib/admin/worker';
	import { missingModel } from '$lib/admin/pulse';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import ModelPicker from '$lib/admin/parts/ModelPicker.svelte';
	import QualitySlider from '$lib/admin/parts/QualitySlider.svelte';
	import ErrorLine from '$lib/admin/parts/ErrorLine.svelte';
	import StatusChip, { type StatusKind } from '$lib/admin/parts/StatusChip.svelte';
	import TestSheet, { testing } from '$lib/admin/parts/TestSheet.svelte';
	import HeadSwitch from '$lib/admin/parts/HeadSwitch.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Info from '$lib/components/enc/icons/Info.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import Confirm from '$lib/components/enc/sheet/Confirm.svelte';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { toast } from '$lib/components/enc/toast/toast';
	import { tapReason } from '$lib/components/enc/disclosure/reason';
	import { ticking } from '$lib/admin/parts/clock.svelte';

	const fixturesBuilt = typeof __ENCORE_FIXTURES__ !== 'undefined' && __ENCORE_FIXTURES__;

	const w = t.admin.worker;
	const j = t.admin.jobs;
	const JOBS: readonly JobType[] = ['fetch', 'stems', 'align'];
	// ADM-SH-23's 5 s, as A-06's; Forget keeps the server's own window (#5287).
	const UNDO_MS = 5_000;

	const id = $derived(page.params.workerId ?? '');
	const here = $derived(`/admin/workers/${id}`);
	// The href is expiredSignInHref's, built from this same-origin page.
	// eslint-disable-next-line svelte/no-navigation-without-resolve
	const lost = (href: string) => void goto(href, { replaceState: true });
	const call = <T,>(path: string, init: RequestInit = {}) =>
		adminRequest<T>(path, { headers: { 'content-type': 'application/json' }, ...init }, lost, here);

	const worker = $derived(s.workers.get(id) ?? null);
	let renamedTo = $state<string | null>(null);
	const name = $derived(renamedTo ?? worker?.name ?? '');
	const offline = $derived(worker?.status === 'offline');
	// The offline line's "{ago}" and the jobs' "Today" move while the page is open (#5202).
	const clock = ticking();
	const now = $derived(clock.now);

	// A-10: `?test` is the Test sheet over this page (AR-32), so a cold load or Back opens and closes it.
	// Open while the worker drops, so the running step says it went offline (A-10 §5, #4993): a close here would keep
	// `?test` and reopen the sheet on its own once the worker is back.
	const testOpen = $derived(page.url.searchParams.has('test') && Boolean(worker));
	let testButton = $state<HTMLElement | null>(null);
	/** Test opened the sheet from this page, so the entry before `?test` is this page's (#4868). */
	let testPushed = false;
	/** Where focus goes once Back has landed. After the flush: the closing sheet first hands focus back to its opener,
	 *  which is the h1 when the sheet opened on a navigation. */
	let afterBack: (() => void) | null = null;
	afterNavigate(() => {
		const then = afterBack;
		afterBack = null;
		if (then) void tick().then(then);
	});
	async function closeTest(then: () => void = () => testButton?.focus()) {
		if (testPushed) {
			testPushed = false;
			// × and Done are Back, so a closed sheet leaves no entry: Back from A-08 then leaves A-08.
			afterBack = then;
			return history.back();
		}
		// A cold load at `?test` has no entry of this page's before it.
		await goto(resolve('/admin/workers/[workerId]', { workerId: id }), {
			replaceState: true,
			noScroll: true,
			keepFocus: true
		});
		then();
	}
	/** A-10 Change the model: the Stem model row, found by its own label. ModelPicker draws a phone `.setr` and, from
	 *  60em, a laptop `label.row` around its select, each hidden at the other's width: the one on screen takes focus. */
	function focusStemModel() {
		const row = [...document.querySelectorAll<HTMLElement>('.setr, label.row')].find(
			(r) => r.getClientRects().length > 0 && r.textContent?.includes(j.stemModel.label)
		);
		(row?.matches('label') ? row.querySelector<HTMLElement>('select') : row)?.focus();
	}

	let settings = $state<WorkerSettings | null>(null);
	let jobs = $state<AttemptRow[] | null>(null);
	let missing = $state(false);
	// 00-shell §7: a failed fetch says so in its region; a later refetch that fails keeps what was read.
	let settingsFailed = $state(false);
	let jobsFailed = $state(false);

	/** Each read is for the worker it was asked for: an answer that lands after the page moved on is dropped. */
	async function loadSettings(wid = id) {
		const st = await call<WorkerSettings>(`/api/admin/workers/${encodeURIComponent(wid)}/settings`);
		if (wid !== id) return;
		missing = !st.ok && st.code === 'not_found';
		settingsFailed = !st.ok && !missing;
		if (st.ok) settings = st.data;
	}
	async function loadJobs(wid = id) {
		const jb = await call<{ items: AttemptRow[] }>(`/api/admin/workers/${encodeURIComponent(wid)}/jobs?limit=10`);
		if (wid !== id) return;
		jobsFailed = !jb.ok;
		if (jb.ok) jobs = jb.data.items;
	}
	const load = () => Promise.all([loadSettings(), loadJobs()]);

	// #4894: SvelteKit keeps this page when only `[workerId]` changes (the box drawer's worker rows), so each worker
	// starts clean and reads its own settings and jobs (ADM-SH-19), and nothing open writes to the next one.
	$effect(() => {
		void id;
		untrack(() => {
			settings = null;
			jobs = null;
			missing = settingsFailed = jobsFailed = false;
			renamedTo = refused = null;
			renaming = forgetting = testPushed = false;
			memAsk?.answer(false);
			void load();
		});
	});

	// A-08 §11, ADM-SH-19: another admin's change reaches an open page. An `admin.worker` delta comes on every status
	// or progress tick, so only one that moves what the settings show (on/off, the override count, its profile) rereads.
	// shortcut: a swap between two overridden models keeps the count; it shows on the next visibilitychange or reload.
	const settingsKey = $derived(worker ? JSON.stringify([worker.id, worker.does, worker.differs, worker.profile]) : '');
	let seenKey = '';
	$effect(() => {
		const k = settingsKey;
		if (seenKey && k !== seenKey && untrack(() => settings)) void loadSettings();
		seenKey = k;
	});
	onMount(() => {
		const seen = () => document.visibilityState === 'visible' && void load();
		document.addEventListener('visibilitychange', seen);
		return () => document.removeEventListener('visibilitychange', seen);
	});

	// A fixture build's `?at=` / `?state=` box: the real core never saw these workers, so their settings are the fixture's
	// (the parity pairs, AT-11). Compiled out of every other build, as channel.ts's fixture import is.
	$effect(() => {
		if (!fixturesBuilt || !missing || !s.fixture || !worker || settings) return;
		const w0 = worker;
		void import('$lib/admin/fixtures').then(({ workerSettingsFixture }) => (settings = workerSettingsFixture(w0)));
	});

	// A-07's status words (§ Status words): Working is `ok`, a problem `warn`.
	const status = $derived.by((): { kind: StatusKind; text: string } | null => {
		if (!worker) return null;
		const ws = t.admin.workers.status;
		if (missingModel(worker)) return { kind: 'warn', text: ws.missing };
		if (worker.status === 'problem') return { kind: 'warn', text: ws.problem(worker.problem ?? '') };
		if (worker.status === 'offline') return { kind: 'off', text: ws.offline(agoText(worker.lastSeen, now)) };
		if (worker.status === 'working') return { kind: 'ok', text: ws.working };
		return { kind: 'ok', text: ws.idle };
	});
	// §3 sub = the machine string; cores, memory and the GPU are the Device row's and Machine's.
	const machine = $derived(worker ? machineLine(worker.machine.host) : '');
	const changed = $derived(settings ? overrideCount(settings.overrides) : 0);
	const off = $derived(s.offReason);

	// #4945: each write, and its Undo, is for the worker it was made on (`wid`): an answer that lands after the box
	// drawer opened another worker isn't drawn on that one.
	/** Turns `job` on or off; a failure throws, so the row rolls back (C-SET-01). */
	async function setDoes(job: JobType, on: boolean, undoable = true, wid = id): Promise<void> {
		const who = name;
		// Only a job of this type finishes first: one running Timing goes on when Splitting is turned off anyway.
		const busy = !!worker?.now && jobTypeOf(worker.now.kind) === job;
		const res = await call<WorkerSettings>(`/api/admin/workers/${encodeURIComponent(wid)}/settings`, {
			method: 'PUT',
			body: JSON.stringify({ does: { [job]: on } })
		});
		if (!res.ok) {
			toast.fail(undoable ? w.toast.failed : t.admin.common.undoFailed, { durationMs: 4000 });
			throw new Error(res.code);
		}
		if (wid === id) settings = res.data;
		if (!undoable) return;
		const noun = j.noun[job];
		const tail = !on && busy ? w.toast.finishesFirst : '';
		toast.action(on ? w.toast.takes(who, noun) : w.toast.noLonger(who, noun) + tail, {
			durationMs: UNDO_MS,
			label: t.admin.library.undo,
			onaction: () => void setDoes(job, !on, false, wid).catch(() => {})
		});
	}

	/** Every override as `{job}.{field}`, the keys `DELETE …/settings/{key}` takes. */
	const keysOf = (o: ModelOverrides) =>
		PROFILE_JOBS.flatMap((job) => Object.keys(o[job] ?? {}).map((f) => `${job}.${f}`));

	async function resetAll() {
		if (!settings) return;
		const wid = id;
		const who = name;
		const saved = settings.overrides;
		for (const key of keysOf(saved)) {
			const res = await call<WorkerSettings>(
				`/api/admin/workers/${encodeURIComponent(wid)}/settings/${encodeURIComponent(key)}`,
				{ method: 'DELETE' }
			);
			if (!res.ok) return void toast.fail(w.toast.failed, { durationMs: 4000 });
			if (wid === id) settings = res.data;
		}
		toast.action(w.toast.resetAll(who), {
			durationMs: UNDO_MS,
			label: t.admin.library.undo,
			onaction: async () => {
				const res = await call<WorkerSettings>(`/api/admin/workers/${encodeURIComponent(wid)}/settings`, {
					method: 'PUT',
					body: JSON.stringify(saved)
				});
				if (!res.ok) toast.fail(t.admin.common.undoFailed, { durationMs: 4000 });
				else if (wid === id) settings = res.data;
			}
		});
	}

	let renaming = $state(false);
	let draft = $state('');
	const draftOk = $derived(draft.trim().length > 0 && [...draft.trim()].length <= 24);
	const renameHelp = $derived(w.renameSheet.help(id));
	async function rename(to: string, undoable = true, wid = id) {
		const before = name;
		const res = await call<{ name: string }>(`/api/admin/workers/${encodeURIComponent(wid)}`, {
			method: 'PATCH',
			body: JSON.stringify({ name: to })
		});
		if (!res.ok) return void toast.fail(undoable ? w.toast.failed : t.admin.common.undoFailed, { durationMs: 4000 });
		if (wid === id) {
			renamedTo = res.data.name;
			renaming = false;
		}
		if (undoable)
			toast.action(w.toast.renamed(res.data.name), {
				durationMs: UNDO_MS,
				label: t.admin.library.undo,
				onaction: () => void rename(before, false, wid)
			});
	}

	let forgetting = $state(false);
	async function forget() {
		const gone = name;
		const wid = id;
		const res = await call<{ undo: string; undoMs: number }>(`/api/admin/workers/${encodeURIComponent(wid)}`, {
			method: 'DELETE'
		});
		forgetting = false;
		if (!res.ok) return void toast.fail(w.toast.failed, { durationMs: 4000 });
		const { undo, undoMs } = res.data;
		await goto(resolve('/admin/workers'), { replaceState: true });
		toast.action(w.toast.forgotten(gone), {
			durationMs: undoMs,
			label: t.admin.library.undo,
			onaction: () =>
				void call(`/api/admin/workers/${encodeURIComponent(wid)}/restore`, {
					method: 'POST',
					body: JSON.stringify({ undo })
				}).then((back) => {
					if (!back.ok) toast.fail(t.admin.common.undoFailed, { durationMs: 4000 });
				})
		});
	}

	const result: Record<AttemptRow['outcome'], StatusKind> = { ready: 'ok', failed: 'no', retried: 'warn' };
	/** Queued within the last day, as `whenText`'s "Today". */
	const isToday = (iso: string) => now - Date.parse(iso) < 86_400_000;

	// ── Part 2: the models, the slider, timing and the steppers (C-SET-01: saved on change, rolled back on a refusal) ──
	const eff = $derived(settings?.effective ?? null);
	// The live row's catalogue: a worker lists its models seconds after its hello, so the settings read at open may have
	// none yet, and an offline row has none, so its pickers show the current value alone.
	const catalogue = $derived(worker ? (worker.catalogue ?? null) : (settings?.catalogue ?? null));
	const stems = $derived(stemOptions(catalogue));
	const stemLabel = (model: string) => stems.find((o) => o.model === model)?.label ?? model;
	const isOverride = (job: ProfileJob, field: string) => field in (settings?.overrides[job] ?? {});
	/** A catalogue list as picker options: only what is on the worker is pickable; with no catalogue (offline), the current
	 *  value alone, by its name (#4319), as the save is checked against its last hello anyway. */
	const modelChoices = (list: ModelInfo[] | undefined, current: string) =>
		(list?.length
			? list
			: [{ id: current, label: t.admin.log.aligners[current] ?? current, downloaded: true, rank: 0 }]
		).map((m) => ({
			value: m.id,
			// The worker labels an aligner by its id; the copy's name is the one A-24 shows too (#5202).
			label: t.admin.log.aligners[m.id] ?? m.label,
			hint: m.downloaded ? undefined : j.notOnWorker,
			disabled: !m.downloaded
		}));

	/** PUT one group's fields; a refusal throws, so the row rolls back. `said` is the toast for the saved answer; `undo`
	 *  says a refusal as an Undo's (ADM-SH-23). */
	async function saveField(
		job: ProfileJob,
		patch: Record<string, unknown>,
		said: string,
		model?: string,
		undo = false,
		wid = id
	) {
		const who = name;
		const res = await call<WorkerSettings>(`/api/admin/workers/${encodeURIComponent(wid)}/settings`, {
			method: 'PUT',
			body: JSON.stringify({ [job]: patch })
		});
		if (!res.ok) {
			const error = 'detail' in res ? (res.detail?.error as string | undefined) : undefined;
			const why =
				res.code === 'offline_worker'
					? w.toast.wentOffline(who)
					: res.code === 'model_missing' && model
						? w.toast.loadFailed(who, model)
						: undo
							? t.admin.common.undoFailed
							: w.toast.failed;
			toast.fail(why, { durationMs: 6000 });
			if (wid === id) refused = res.code === 'model_missing' && error ? { job, error } : null;
			throw new Error(res.code);
		}
		if (wid === id) {
			settings = res.data;
			refused = null;
		}
		toast.info(said, { durationMs: 4000 });
	}
	/** A refused model load's own line from the worker, under its card until the next save there (§5, #4868). */
	let refused = $state<{ job: ProfileJob; error: string } | null>(null);
	/** A-08 §5 "Too big for the GPU": the confirm open now, and how it answers the pick waiting on it. */
	let memAsk = $state<{ need: number; have: number; answer: (yes: boolean) => void } | null>(null);
	const askMem = (need: number, have: number) =>
		new Promise<boolean>((answer) => (memAsk = { need, have, answer: (yes) => ((memAsk = null), answer(yes)) }));

	const pickStem = async (model: string) => {
		const o = stems.find((x) => x.model === model)!;
		const info = catalogue?.stems.find((m) => m.id === model);
		const big = worker ? tooBigFor(worker, info) : null;
		// Cancel throws, so the row goes back to the model it had.
		if (big && !(await askMem(big.need, big.have))) throw new Error('cancelled');
		return saveField('stems', { engine: o.engine, model: o.model }, w.toast.saved(name, o.label), o.label);
	};
	/** The sheet's "Reset to the default", when the worker overrides the field. */
	const resetIn = (job: ProfileJob, field: string, shown: (s: WorkerSettings) => string) =>
		isOverride(job, field) ? { label: j.resetDefault, onreset: () => void resetField(job, field, shown) } : undefined;
	/** A slider step on a model the worker lacks is refused, not saved (#4993): the thumb goes back. */
	const stepTo = (kind: 'stems' | 'asr', model: string, label: string, save: () => Promise<unknown>) =>
		saveStep(catalogue, kind, model, save, () => toast.fail(w.toast.notHere(label), { durationMs: 4000 }));
	const asrLabel = (id: string) => catalogue?.asr.find((m) => m.id === id)?.label ?? id;
	const asrRank = (id: string) => catalogue?.asr.find((m) => m.id === id)?.rank;
	const alignerLabel = (id: string) =>
		t.admin.log.aligners[id] ?? catalogue?.aligners.find((m) => m.id === id)?.label ?? id;

	/** One line's Reset: `DELETE …/settings/{job}.{field}`. Undo puts the whole group back, since a Reset of
	 *  `stems.model` also drops a RoFormer engine that the model alone can't be saved without. */
	async function resetField(job: ProfileJob, field: string, shown: (s: WorkerSettings) => string) {
		const wid = id;
		const before = { ...(settings?.overrides[job] as Record<string, unknown> | undefined) };
		const key = encodeURIComponent(`${job}.${field}`);
		const res = await call<WorkerSettings>(`/api/admin/workers/${encodeURIComponent(wid)}/settings/${key}`, {
			method: 'DELETE'
		});
		if (!res.ok) return void toast.fail(w.toast.failed, { durationMs: 4000 });
		if (wid === id) settings = res.data;
		toast.action(w.toast.reset(shown(res.data)), {
			durationMs: UNDO_MS,
			label: t.admin.library.undo,
			onaction: () => void saveField(job, before, w.toast.savedPlain, undefined, true, wid).catch(() => {})
		});
	}
</script>

{#snippet line(job: ProfileJob, field: string, shown: (s: WorkerSettings) => string, inRow = false)}
	<!-- In a row's words (its `foot`) it's a span, as the prototype's `.tx` line; under a row, a paragraph. -->
	{#if isOverride(job, field)}
		<svelte:element this={inRow ? 'span' : 'p'} class="line changed" class:in-row={inRow}>
			<Info aria-hidden="true" />{j.line.changed} ·
			<!-- Dimmed, a tap says why (#5202): a disabled button takes no tap. -->
			<button
				type="button"
				class="reset"
				aria-disabled={Boolean(off)}
				onclick={() => (off ? tapReason(off) : void resetField(job, field, shown))}>{j.line.reset}</button
			>
		</svelte:element>
	{/if}
{/snippet}

{#if s.ready && !worker}
	<AdminPage title={w.notFoundTitle} sub={w.notFound} back={{ href: resolve('/admin/workers'), label: w.back }}>
		<Button variant="secondary" href={resolve('/admin/workers')}>{w.backToWorkers}</Button>
	</AdminPage>
{:else if worker}
	<AdminPage title={name} sub={machine} back={{ href: resolve('/admin/workers'), label: w.back }}>
		{#snippet headExtra()}
			<!-- #4731: an unnamed worker's title is its id already. -->
			{#if name !== worker.id}<span class="mono"><Tag label={worker.id} /></span>{/if}
			<!-- Offline, the banner under the head says so, so the head has no status chip. -->
			{#if status && !offline}<StatusChip {...status} />{/if}
			<!-- A-10 §6: a test running with its sheet closed says so beside the status until it ends. -->
			{#if testing[worker.id] && !testOpen}<StatusChip kind="info" text={t.admin.test.testing} />{/if}
		{/snippet}

		{#if offline}
			<div class="banner" role="status">
				<Clock aria-hidden="true" />
				<div><b id="w-offline">{w.offline(clockOf(worker.lastSeen), agoText(worker.lastSeen, now))}</b></div>
			</div>
		{/if}
		<!-- #4134: connected, on an older wire than core's. It still gets jobs. -->
		{#if worker.outdated}
			<div class="banner" role="status">
				<Alert aria-hidden="true" />
				<div><b id="w-outdated">{w.outdated}</b></div>
			</div>
		{/if}

		<div class="actions">
			<!-- Offline, Test's reason is the banner's line (AT-08). -->
			<Button
				bind:ref={testButton}
				href={offline ? undefined : `${here}?test`}
				disabled={offline || Boolean(off)}
				disabledReason={offline ? undefined : off}
				onclick={() => (testPushed = true)}
				aria-describedby={offline ? 'w-offline' : undefined}><Check aria-hidden="true" />{w.test}</Button
			>
			<Button
				variant="secondary"
				disabled={Boolean(off)}
				disabledReason={off}
				onclick={() => ((draft = name), (renaming = true))}>{w.rename}</Button
			>
			{#if changed > 0}
				<Button variant="quiet" disabled={Boolean(off)} disabledReason={off} onclick={() => void resetAll()}
					>{w.resetAll(changed)}</Button
				>
			{/if}
			{#if offline}
				<!-- The prototype's admin `.btn-danger`: the error plate, not the phone's raised danger button. -->
				<Button
					variant="danger"
					class="forget"
					disabled={Boolean(off)}
					disabledReason={off}
					onclick={() => (forgetting = true)}>{w.forget}</Button
				>
			{/if}
		</div>

		<div class="cols">
			<div class="cards">
				{#if !settings && settingsFailed}
					<p class="failed" role="alert">
						{w.loadFailed}{SEP}<Button variant="quiet" size="mini" onclick={() => void loadSettings()}>{w.retry}</Button
						>
					</p>
				{/if}
				{#each JOBS as job (job)}
					<SettingsGroup title={j.card[job]} dimmed={settings ? !settings.does[job] : false} level={2}>
						<!-- R5-100: the job's switch is the card header's; its name keeps the full phrase. -->
						{#snippet head()}
							{#if settings}
								<HeadSwitch
									label={j.let[job]}
									checked={settings.does[job]}
									disabledReason={off}
									onchange={(v) => setDoes(job, v)}
									confirmOff={lastOnlineFor(s.workerList, id, job)
										? {
												title: w.lastOff.title,
												body: w.lastOff.body(name, t.admin.queue.jobs[job]),
												confirmLabel: w.lastOff.yes,
												danger: true
											}
										: undefined}
								/>
							{/if}
						{/snippet}
						{#if settings}
							{#if eff && job === 'fetch'}
								<SettingsRow label={j.source.label} control={{ kind: 'info', value: j.source.value }}>
									{#snippet helperLine()}<a class="src" href={resolve('/admin/sources')}>{j.source.link}</a>{/snippet}
									{#snippet foot()}{@render line('fetch', 'fetcher', () => j.source.value, true)}{/snippet}
								</SettingsRow>
								<SettingsRow
									label={j.atOnce.fetch}
									disabledReason={off}
									control={{
										kind: 'stepper',
										value: Math.max(1, eff.fetch.concurrency),
										min: 1,
										max: 4,
										onchange: (n) => saveField('fetch', { concurrency: n }, w.toast.atOnce)
									}}
								/>
								<!-- The prototype's at-once steppers draw no state line; this one says only "Changed · Reset". -->
								{#if isOverride('fetch', 'concurrency')}
									{@render line('fetch', 'concurrency', (x) => String(x.effective.fetch.concurrency))}
								{/if}
							{:else if eff && job === 'stems'}
								<QualitySlider
									label={j.quality.label}
									steps={[j.quality.faster, j.quality.balanced, j.quality.better]}
									models={STEM_STEPS.map((s) => stemLabel(s.model))}
									value={stepOf(eff.stems.model)}
									model={stemLabel(eff.stems.model)}
									nearest={nearestStep(
										STEM_STEPS.map((x) => x.model),
										eff.stems.model,
										stemRank
									)}
									disabledReason={off}
									onchange={(step) => {
										const m = STEM_STEPS[step]!.model;
										return stepTo('stems', m, stemLabel(m), () => pickStem(m));
									}}
								/>
								<!-- Model missing (00-shell's `problem`): the warn plate and its helper say so, with no badge (less text). -->
								<ModelPicker
									label={j.stemModel.label}
									helper={missingModel(worker) ? j.missing : undefined}
									badge={slowOnCpu(worker, eff.stems.model) ? j.slowCpu : undefined}
									badgeVariant="warn"
									missing={Boolean(missingModel(worker))}
									value={eff.stems.model}
									options={stems.map((o) => ({
										value: o.model,
										label: o.label,
										// The picked model the worker lacks says so too, as the prototype's selected option.
										hint:
											o.missing || (missingModel(worker) && o.model === eff.stems.model) ? j.notOnWorker : undefined,
										disabled: o.missing
									}))}
									disabledReason={off}
									reset={resetIn('stems', 'model', (x) => stemLabel(x.effective.stems.model))}
									onchange={pickStem}
								>
									{#snippet children(inRow)}{@render line(
											'stems',
											'model',
											(x) => stemLabel(x.effective.stems.model),
											inRow
										)}{/snippet}
								</ModelPicker>
								<SettingsRow
									label={j.atOnce.stems}
									disabledReason={off}
									control={{
										kind: 'stepper',
										value: Math.max(1, eff.stems.concurrency),
										min: 1,
										max: 4,
										onchange: (n) => saveField('stems', { concurrency: n }, w.toast.atOnce)
									}}
								/>
								{#if isOverride('stems', 'concurrency')}
									{@render line('stems', 'concurrency', (x) => String(x.effective.stems.concurrency))}
								{/if}
								<SettingsRow
									label={j.device.label}
									control={{
										kind: 'info',
										value:
											worker.device.kind === 'gpu'
												? j.device.gpu(worker.device.gpu ?? 'GPU')
												: j.device.cpu(worker.machine.cpus ?? 1)
									}}
								>
									<!-- Only a device set by hand names the variable; else the worker picked it (#5202). -->
									{#snippet helperLine()}{#if worker.device.fromEnv}{j.device.help}
											<code class="env">ENCORE_DEVICE</code>{:else}{j.device.picked}{/if}{/snippet}
								</SettingsRow>
							{:else if eff && job === 'align'}
								<SettingsRow
									label={j.sync.label}
									disabledReason={off}
									control={{
										kind: 'segmented',
										value: eff.align.mode,
										options: [
											{ value: 'word', label: j.sync.word },
											{ value: 'line', label: j.sync.line }
										],
										onchange: (v) => saveField('align', { mode: v }, w.toast.savedPlain)
									}}
								/>
								{@render line('align', 'mode', (x) => (x.effective.align.mode === 'word' ? j.sync.word : j.sync.line))}
								<ModelPicker
									label={j.aligner.label}
									value={eff.align.aligner}
									options={modelChoices(catalogue?.aligners, eff.align.aligner)}
									disabledReason={off}
									reset={resetIn('align', 'aligner', (x) => x.effective.align.aligner)}
									onchange={(v) =>
										saveField('align', { aligner: v }, w.toast.saved(name, alignerLabel(v)), alignerLabel(v))}
								>
									{#snippet children(inRow)}{@render line(
											'align',
											'aligner',
											(x) => x.effective.align.aligner,
											inRow
										)}{/snippet}
								</ModelPicker>
								<QualitySlider
									label={j.asrQuality}
									steps={ASR_STEPS.map((_, i) => stepWord(i, ASR_STEPS.length, j.quality))}
									models={ASR_STEPS.map(asrLabel)}
									value={ASR_STEPS.indexOf(eff.align.asrModel)}
									model={asrLabel(eff.align.asrModel)}
									nearest={nearestStep(ASR_STEPS, eff.align.asrModel, asrRank)}
									disabledReason={off}
									onchange={(step) => {
										const m = ASR_STEPS[step]!;
										return stepTo('asr', m, asrLabel(m), () =>
											saveField('align', { asrModel: m }, w.toast.saved(name, asrLabel(m)), asrLabel(m))
										);
									}}
								/>
								<ModelPicker
									label={j.asr.label}
									badge={slowOnCpu(worker, eff.align.asrModel) ? j.slowCpu : undefined}
									badgeVariant="warn"
									value={eff.align.asrModel}
									options={modelChoices(catalogue?.asr, eff.align.asrModel)}
									disabledReason={off}
									reset={resetIn('align', 'asrModel', (x) => x.effective.align.asrModel)}
									onchange={(v) => saveField('align', { asrModel: v }, w.toast.saved(name, asrLabel(v)), asrLabel(v))}
								>
									{#snippet children(inRow)}{@render line(
											'align',
											'asrModel',
											(x) => x.effective.align.asrModel,
											inRow
										)}{/snippet}
								</ModelPicker>
							{/if}
							{#if refused?.job === job}
								<div class="refused"><ErrorLine id="w-refused" text={refused.error} /></div>
							{/if}
						{:else if !missing && !settingsFailed}
							<Skeleton class="h-tap w-full" />
						{/if}
					</SettingsGroup>
				{/each}
			</div>

			<div class="side">
				<section class="card" aria-labelledby="w-machine">
					<h2 id="w-machine">{w.machine.title}</h2>
					<dl class="facts">
						<div>
							<dt>{w.machine.device}</dt>
							<dd>
								{worker.device.kind === 'gpu' ? w.machine.gpu(worker.device.gpu ?? 'GPU') : w.machine.cpuOnly}
							</dd>
						</div>
						<div>
							<dt>{w.machine.gpuMem}</dt>
							<dd>{worker.device.gpuMemGb ? w.machine.gb(worker.device.gpuMemGb) : w.machine.none}</dd>
						</div>
						<div>
							<dt>{w.machine.cpu}</dt>
							<dd>{worker.machine.cpus ? w.machine.cores(worker.machine.cpus) : w.machine.none}</dd>
						</div>
						<div>
							<dt>{w.machine.mem}</dt>
							<dd>{worker.machine.memGb ? w.machine.gb(worker.machine.memGb) : w.machine.none}</dd>
						</div>
						<div>
							<dt>{w.machine.version}</dt>
							<dd>{worker.version || w.machine.none}</dd>
						</div>
						<div>
							<dt>{w.machine.runsIn}</dt>
							<dd>
								{worker.machine.container === undefined
									? w.machine.none
									: worker.machine.container
										? w.machine[worker.machine.container]
										: w.machine.direct}
							</dd>
						</div>
					</dl>
				</section>

				<section class="sect" aria-labelledby="w-jobs">
					<h2 id="w-jobs">{w.jobs.title}</h2>
					<div class="list">
						{#if jobs === null && jobsFailed}
							<p class="item" role="alert">
								{w.loadFailed}{SEP}<Button variant="quiet" size="mini" onclick={() => void loadJobs()}>{w.retry}</Button
								>
							</p>
						{:else if jobs === null}
							{#each [0, 1, 2] as i (i)}<div class="item"><Skeleton class="h-tap-min w-full" /></div>{/each}
						{:else if jobs.length === 0}
							<p class="item dim">{w.jobs.none}</p>
						{:else}
							{#each jobs as a, i (a.id)}
								{@const today = isToday(a.enqueuedAt)}
								<!-- R5-104: today's rows sit under one "Today" header, each with its clock. -->
								{#if today && (i === 0 || !isToday(jobs[i - 1]!.enqueuedAt))}
									<p class="item note">{w.jobs.today}</p>
								{/if}
								<!-- A-08 §4: each row opens the song's log (A-24). -->
								<a class="item" href={resolve('/admin/metrics/[mediaId]', { mediaId: a.mediaId })}>
									<span class="tx">
										<b>{a.title}</b>
										<small
											>{w.jobs.line(
												j.name[a.kind],
												a.model ?? null,
												a.asrModel ?? null,
												today ? clockOf(a.enqueuedAt) : whenText(a.enqueuedAt, now)
											)}</small
										>
									</span>
									<span class="end">
										{#if a.tookSec !== null}<span>{dur(a.tookSec)}</span>{/if}
										<!-- Ready is the tick alone; the exceptions keep their word. -->
										<StatusChip kind={result[a.outcome]} text={w.result[a.outcome]} iconOnly={a.outcome === 'ready'} />
									</span>
								</a>
							{/each}
						{/if}
					</div>
				</section>
			</div>
		</div>
	</AdminPage>

	<!-- Keyed: another worker's page gets its own sheet, not the last worker's steps (#4894). -->
	{#key id}
		<TestSheet
			open={testOpen}
			workerId={id}
			name={name}
			does={worker.does}
			call={call}
			disabledReason={off}
			onclose={() => void closeTest()}
			onchangemodel={() => void closeTest(focusStemModel)}
		/>
	{/key}

	<ResponsiveSheet open={renaming} title={w.renameSheet.title(name)} onclose={() => (renaming = false)}>
		<form
			class="rename"
			onsubmit={(e) => {
				e.preventDefault();
				if (draftOk && !off) void rename(draft.trim());
			}}
		>
			<label for="w-name">{w.renameSheet.label}</label>
			<Input id="w-name" bind:value={draft} maxlength={24} required aria-describedby="w-name-help" />
			<p id="w-name-help" class="dim">{renameHelp[0]}<code>{renameHelp[1]}</code>{renameHelp[2]}</p>
			<!-- ADM-SH-21: offline, Save waits with the reason, as every other write on the page. -->
			<Button type="submit" disabled={!draftOk || Boolean(off)} disabledReason={off}>{w.renameSheet.save}</Button>
		</form>
	</ResponsiveSheet>

	<Confirm
		open={memAsk !== null}
		title={memAsk ? j.memWarn(memAsk.need, memAsk.have) : ''}
		body={j.memWarnBody}
		confirmLabel={j.useAnyway}
		offline={Boolean(off)}
		offlineReason={off}
		onconfirm={async () => memAsk?.answer(true)}
		oncancel={() => memAsk?.answer(false)}
	/>

	<Confirm
		open={forgetting}
		title={w.forgetConfirm.title(name)}
		body={w.forgetConfirm.body}
		confirmLabel={w.forgetConfirm.yes}
		danger
		offline={Boolean(off)}
		offlineReason={off}
		onconfirm={forget}
		oncancel={() => (forgetting = false)}
	/>
{/if}

<style>
	.env {
		font-family: var(--enc-font-family-mono);
	}
	/* §3: the id is a mono tag. Flex, so the mono face's line box doesn't make the title's row taller. */
	span.mono {
		display: flex;
	}
	.mono :global(.tag) {
		font-family: var(--enc-font-family-mono);
	}
	/* The prototype's `.banner.warn`: the icon, then its title. */
	.banner {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-sm) var(--enc-space-md);
		border: var(--enc-border-line) solid var(--enc-color-status-warn-fg);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-status-warn-plate);
	}
	.banner > :global(svg) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		margin-top: var(--enc-space-3xs);
		color: var(--enc-color-status-warn-fg);
	}
	.banner > div {
		display: grid;
		flex: 1 1 calc(var(--enc-size-tile) * 1.3);
		gap: var(--enc-space-3xs);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-xs);
	}
	/* The prototype's admin `.btn-danger` (admin.css): the error plate and its words. */
	.actions > :global(.forget) {
		background: var(--enc-color-status-error-plate);
		color: var(--enc-color-status-error-text);
	}
	/* Audio source's link to Sources, the prototype's bare `a` in a helper. */
	/* 00-shell §9 AT6: a 44 px target, its tap height kept off the line's, as A-09's (profile `.src`). Positioned, so
	   its padding paints (and takes taps) above the lines next to it. */
	.src {
		position: relative;
		display: inline-block;
		min-width: var(--enc-size-tap-min);
		padding-block: calc((var(--enc-size-tap-min) - 1lh) / 2);
		margin-block: calc((1lh - var(--enc-size-tap-min)) / 2);
		color: var(--enc-color-accent-add);
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}
	/* The prototype's `.note`. */
	.note {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	/* The prototype's `.grid2` of two `.sect` columns: side by side once each fits a wide phone. */
	.cols {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(var(--enc-size-phone) * 1.05)), 1fr));
		align-items: start;
		gap: var(--enc-space-xl);
	}
	.cards,
	.side {
		display: grid;
		gap: var(--enc-space-sm);
		min-width: 0;
	}
	/* Machine is a card of facts, two to a row; Last 10 jobs a heading over a list of rows (the prototype's
	   `.card`, `.facts`, `.sect`, `.list` and `.item`). */
	.card {
		display: grid;
		gap: var(--enc-space-md);
		min-width: 0;
		padding: var(--enc-space-base);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
	}
	.sect {
		display: grid;
		gap: var(--enc-space-sm);
		min-width: 0;
	}
	.sect h2 {
		padding: 0 var(--enc-space-3xs);
	}
	h2 {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-label);
		font-weight: var(--enc-font-weight-bold);
		line-height: var(--enc-font-line-height-tight);
		letter-spacing: var(--enc-font-tracking-display);
		color: var(--enc-color-text-secondary);
	}
	.facts {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(var(--enc-size-tile) * 0.95)), 1fr));
		gap: var(--enc-space-md) var(--enc-space-xl);
		margin: 0;
	}
	.facts div {
		min-width: 0;
	}
	dt {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	dd {
		margin: 0;
		font-weight: var(--enc-font-weight-bold);
		font-variant-numeric: tabular-nums;
		overflow-wrap: anywhere;
	}
	.mono,
	code {
		font-family: var(--enc-font-family-mono);
	}
	.list {
		display: grid;
		min-width: 0;
		overflow: hidden;
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
	}
	.list > * + * {
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.item {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-md);
		min-width: 0;
		min-height: var(--enc-size-row);
		margin: 0;
		padding: var(--enc-space-sm) var(--enc-space-base);
		color: var(--enc-color-text-primary);
		text-decoration: none;
	}
	a.item:hover {
		background: var(--enc-color-surface-raised);
	}
	.tx {
		display: grid;
		flex: 1 1 calc(var(--enc-size-tile) * 1.4);
		gap: var(--enc-space-3xs);
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.tx b {
		font-weight: var(--enc-font-weight-bold);
	}
	.end {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
		margin-left: auto;
	}
	small,
	.dim {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	.rename {
		display: grid;
		gap: var(--enc-space-sm);
	}
	/* Each overridable row's state: "Default" dim, or the info "Changed from default · Reset". It reads as the row's
	   last line (the prototype's `.line` inside `.setr .tx`), so no divider above it and no gap under the helper. */
	p.line {
		margin: calc(var(--enc-space-3xs) - var(--enc-space-xs)) 0 0;
		padding: 0 var(--enc-space-base) var(--enc-space-xs);
		border-top: 0;
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	/* In the row's own words (Audio source's info value centres on the three lines, as the prototype's). */
	.line.in-row {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	/* admin.css `.setr .chg`: the info icon, the words and Reset in a row. */
	.line.changed {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-2xs);
		color: var(--enc-color-status-info-fg);
	}
	.line.changed > :global(svg) {
		flex: none;
		inline-size: var(--enc-size-icon-sm);
		block-size: var(--enc-size-icon-sm);
	}
	.reset {
		min-height: var(--enc-size-tap-min);
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		font-weight: var(--enc-font-weight-semibold);
		text-decoration: underline;
		cursor: pointer;
	}
	.refused {
		padding: var(--enc-space-xs) var(--enc-space-base);
	}
	.reset[aria-disabled='true'] {
		color: var(--enc-color-text-dim);
		cursor: default;
	}
</style>
