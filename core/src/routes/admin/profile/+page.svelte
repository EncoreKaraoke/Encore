<!-- A-09 Model profile (#2085): the defaults every worker inherits, each with how many workers use it; the highest
  quality a room may ask for (D-31); and which worker gets a job. Every row saves on change with `PUT /api/admin/profile`
  and rolls back on a refusal (C-SET-01). The counts are the server's: the page re-reads them when a worker's
  `differs` changes (AR-12). -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { untrack } from 'svelte';
	import { t } from '$lib/copy/en-admin';
	import { ASR_MODELS, type ModelInfo, type ProfilePatch } from '$lib/contract';
	import type { ProfileView } from '$lib/contract/admin-http';
	import { adminRequest } from '$lib/admin/api';
	import { adminStore as s } from '$lib/admin/store.svelte';
	import { CEILINGS, noneHave, usageText } from '$lib/admin/profile';
	import { STEM_STEPS, stemOptions, stepOf } from '$lib/admin/worker';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import QualitySlider from '$lib/admin/parts/QualitySlider.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import { Alert, AlertDescription, AlertTitle } from '$lib/components/ui/alert';
	import { toast } from '$lib/ui/toast';
	import { useEncUi } from '$lib/design/ui';
	import type { PageProps } from './$types';

	useEncUi();

	let { data }: PageProps = $props();
	const p = t.admin.profile;
	const j = t.admin.jobs;
	const here = '/admin/profile';
	// The href is expiredSignInHref's, built from this same-origin page.
	// eslint-disable-next-line svelte/no-navigation-without-resolve
	const lost = (href: string) => void goto(href, { replaceState: true });
	const call = <T,>(init: RequestInit = {}) =>
		adminRequest<T>('/api/admin/profile', { headers: { 'content-type': 'application/json' }, ...init }, lost, here);

	let view = $state<ProfileView>(untrack(() => data.view));
	const prof = $derived(view.profile);
	const off = $derived(s.offReason);
	const stems = stemOptions(null);
	const stemLabel = (model: string) => stems.find((o) => o.model === model)?.label ?? model;

	/** PUT a partial patch; a refusal throws, so the row rolls back, and says so (C-SET-01). */
	async function save(patch: ProfilePatch, said: string) {
		const res = await call<{ profile: ProfileView['profile'] }>({ method: 'PUT', body: JSON.stringify(patch) });
		if (!res.ok) {
			toast.error(t.admin.worker.toast.failed, { duration: 6000 });
			throw new Error('refused');
		}
		view = { ...view, profile: res.data.profile };
		toast(said, { duration: 4000 });
	}
	const pickStem = (model: string) => {
		const o = stems.find((x) => x.model === model)!;
		return save({ stems: { engine: o.engine, model: o.model } }, p.toast.model);
	};

	// A worker's override count changed (a Reset on A-08, a new worker): the counts are the server's to re-read.
	const differs = $derived(s.workerList.map((w) => `${w.id}:${w.differs}`).join());
	let seen = untrack(() => differs);
	$effect(() => {
		if (differs === seen) return;
		seen = differs;
		void call<ProfileView>().then((res) => {
			if (res.ok) view = res.data;
		});
	});

	/** Every online worker's list as picker options, the current value first if none reported it. */
	function choices(list: 'aligners' | 'asr', current: string, fallback: readonly { id: string; label: string }[]) {
		const byId: Record<string, ModelInfo> = {};
		for (const w of s.workerList) if (w.status !== 'offline') for (const m of w.catalogue?.[list] ?? []) byId[m.id] = m;
		const reported = Object.values(byId);
		const all = reported.length ? reported : fallback;
		const opts = all.map((m) => ({ value: m.id, label: m.label }));
		return opts.some((o) => o.value === current) ? opts : [{ value: current, label: current }, ...opts];
	}
	const missing = (list: 'stems' | 'aligners' | 'asr', model: string, job: string) =>
		noneHave(s.workerList, list, model) ? p.noneHave(job) : undefined;
</script>

{#snippet usage(path: string, warn?: string)}
	{#if warn}
		<p class="line warn" role="status">{warn}</p>
	{:else}
		<p class="line">{usageText(view.usage[path])}</p>
	{/if}
{/snippet}

<AdminPage title={p.title} sub={p.sub} back={{ href: resolve('/admin/workers'), label: t.admin.worker.back }}>
	<div class="cols">
		<div class="cards">
			<SettingsGroup title={j.card.fetch}>
				<SettingsRow label={j.source.label} helper={j.source.help} control={{ kind: 'info', value: j.source.value }} />
				{@render usage('fetch.source')}
			</SettingsGroup>

			<SettingsGroup title={j.card.stems}>
				<QualitySlider
					label={j.quality.label}
					help={j.quality.help}
					steps={[j.quality.faster, j.quality.balanced, j.quality.better]}
					value={stepOf(prof.stems.model)}
					model={stemLabel(prof.stems.model)}
					disabledReason={off}
					onchange={(step) => pickStem(STEM_STEPS[step]!.model)}
				/>
				<SettingsRow
					label={j.stemModel.label}
					helper={p.everyWorker}
					disabledReason={off}
					control={{
						kind: 'select',
						title: j.stemModel.label,
						value: prof.stems.model,
						options: stems.map((o) => ({ value: o.model, label: o.label })),
						onchange: pickStem
					}}
				/>
				{@render usage('stems.model', missing('stems', prof.stems.model, t.admin.queue.jobs.stems))}
				<SettingsRow
					label={p.upgrade.label}
					helper={p.upgrade.help(stemLabel(prof.stems.upgradeModel))}
					disabledReason={off}
					control={{
						kind: 'toggle',
						checked: prof.stems.autoUpgrade,
						onchange: (v) => save({ stems: { autoUpgrade: v } }, p.toast.model)
					}}
				/>
			</SettingsGroup>

			<SettingsGroup title={j.card.align}>
				<SettingsRow
					label={j.sync.label}
					disabledReason={off}
					control={{
						kind: 'segmented',
						value: prof.align.mode,
						options: [
							{ value: 'word', label: j.sync.word },
							{ value: 'line', label: j.sync.line }
						],
						onchange: (v) => save({ align: { mode: v as 'word' | 'line' } }, p.toast.model)
					}}
				/>
				{@render usage('align.mode')}
				<SettingsRow
					label={j.aligner.label}
					helper={p.aligner}
					disabledReason={off}
					control={{
						kind: 'select',
						title: j.aligner.label,
						value: prof.align.aligner,
						options: choices('aligners', prof.align.aligner, []),
						onchange: (v) => save({ align: { aligner: v } }, p.toast.model)
					}}
				/>
				{@render usage('align.aligner', missing('aligners', prof.align.aligner, t.admin.queue.jobs.align))}
				<SettingsRow
					label={j.asr.label}
					helper={j.asr.help}
					disabledReason={off}
					control={{
						kind: 'select',
						title: j.asr.label,
						value: prof.align.asrModel,
						options: choices('asr', prof.align.asrModel, ASR_MODELS),
						onchange: (v) =>
							save({ align: { asrModel: v as ProfileView['profile']['align']['asrModel'] } }, p.toast.model)
					}}
				/>
				{@render usage('align.asrModel', missing('asr', prof.align.asrModel, t.admin.queue.jobs.align))}
			</SettingsGroup>
		</div>

		<div class="cards">
			<SettingsGroup title={p.rooms.title} radiogroup={p.rooms.label}>
				<p class="lead"><b>{p.rooms.label}</b><small>{p.rooms.help}</small></p>
				{#each CEILINGS as c (c.label)}
					<SettingsRow
						label={c.label}
						disabledReason={off}
						control={{
							kind: 'radio',
							group: 'ceiling',
							checked: prof.maxQualityRank === c.rank,
							onchange: () => save({ maxQualityRank: c.rank }, p.toast.rooms)
						}}
					/>
				{/each}
			</SettingsGroup>

			<SettingsGroup title={p.route.title}>
				<SettingsRow
					label={p.route.gpu}
					helper={p.route.gpuHelp}
					disabledReason={off}
					control={{
						kind: 'toggle',
						checked: prof.preferGpuForStems,
						onchange: (v) => save({ preferGpuForStems: v }, p.toast.saved)
					}}
				/>
				<SettingsRow
					label={p.route.cpu}
					helper={p.route.cpuHelp}
					disabledReason={off}
					control={{
						kind: 'stepper',
						value: Math.round(prof.cpuFallbackAfterSec / 60),
						min: 1,
						max: 10,
						format: p.route.min,
						decLabel: p.route.sooner,
						incLabel: p.route.later,
						onchange: (n) => save({ cpuFallbackAfterSec: n * 60 }, p.toast.saved)
					}}
				/>
			</SettingsGroup>

			<Alert>
				<AlertIcon aria-hidden="true" />
				<AlertTitle>{p.banner.title}</AlertTitle>
				<AlertDescription>
					{p.banner.before}<a href={resolve('/admin/[...rest]', { rest: 'rules' })}>{p.banner.link}</a>{p.banner.after}
				</AlertDescription>
			</Alert>
		</div>
	</div>
</AdminPage>

<style>
	.cols {
		display: grid;
		gap: var(--enc-space-lg);
	}
	.cards {
		display: grid;
		gap: var(--enc-space-lg);
		align-content: start;
		min-width: 0;
	}
	@media (width >= 80em) {
		.cols {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		}
	}
	.line {
		margin: 0;
		padding: 0 var(--enc-space-md) var(--enc-space-sm);
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	.line.warn {
		color: var(--enc-color-status-warn-fg);
	}
	.lead {
		display: grid;
		gap: var(--enc-space-3xs);
		margin: 0;
		padding: var(--enc-space-sm) var(--enc-space-md);
	}
	.lead small {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
</style>
