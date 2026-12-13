<!-- A-09 Model profile (#2085): the defaults every worker inherits, each with how many workers use it; the highest
  quality a room may ask for (D-31); and which worker gets a job. Every row saves on change with `PUT /api/admin/profile`
  and rolls back on a refusal (C-SET-01). The counts are the server's: the page re-reads them when a worker's
  `differs` changes (AR-12). -->
<script module lang="ts">
	// vite.config.ts `define`: true in dev and fixture builds only.
	declare const __ENCORE_FIXTURES__: boolean | undefined;
</script>

<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { untrack } from 'svelte';
	import { t } from '$lib/copy/en-admin';
	import { ASR_MODELS, type ModelInfo, type ProfilePatch } from '$lib/contract';
	import type { ProfileView } from '$lib/contract/admin-http';
	import { adminRequest } from '$lib/admin/api';
	import { adminStore as s } from '$lib/admin/store.svelte';
	import { CEILINGS, noneHave, usageDiffers, usageParts } from '$lib/admin/profile';
	import { ASR_STEPS, nearestStep, STEM_STEPS, stemOptions, stemRank, stepOf, stepWord } from '$lib/admin/worker';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import QualitySlider from '$lib/admin/parts/QualitySlider.svelte';
	import ModelPicker from '$lib/admin/parts/ModelPicker.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import Info from '$lib/components/enc/icons/Info.svelte';
	import Bolt from '$lib/components/enc/icons/Bolt.svelte';
	import Star from '$lib/components/enc/icons/Star.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import type { PageProps } from './$types';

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

	/** PUT a partial patch; a refusal throws, so the row rolls back, and says so (C-SET-01). A plain save toasts nothing:
	 *  the row's own Saved says it. */
	async function save(patch: ProfilePatch, said?: string) {
		const res = await call<{ profile: ProfileView['profile'] }>({ method: 'PUT', body: JSON.stringify(patch) });
		if (!res.ok) {
			toast.fail(t.admin.worker.toast.failed, { durationMs: 6000 });
			throw new Error('refused');
		}
		view = { ...view, profile: res.data.profile };
		if (said) toast.info(said, { durationMs: 4000 });
	}
	const pickStem = (model: string) => {
		const o = stems.find((x) => x.model === model)!;
		return save({ stems: { engine: o.engine, model: o.model } }, p.toast.model);
	};

	// A worker's override count changed (a Reset on A-08, a new worker): the counts are the server's to re-read.
	const differs = $derived(s.workerList.map((w) => `${w.id}:${w.differs}`).join());
	const fixturesBuilt = typeof __ENCORE_FIXTURES__ !== 'undefined' && __ENCORE_FIXTURES__;
	// A fixture box (D-32): the real core never saw its workers, so the counts are the fixture's, as A-15's sources are.
	// Compiled out of every other build.
	const fixture = () => fixturesBuilt && s.fixture;
	$effect(() => {
		if (!fixture()) return;
		const list = s.workerList;
		const paths = Object.keys(untrack(() => view.usage));
		void import('$lib/admin/fixtures').then(
			({ profileUsageFixture }) => (view = { ...view, usage: profileUsageFixture(list, paths) })
		);
	});

	let seen = untrack(() => differs);
	$effect(() => {
		if (differs === seen || fixture()) return;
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
		const label = t.admin.log.aligners[current] ?? current;
		return opts.some((o) => o.value === current) ? opts : [{ value: current, label }, ...opts];
	}
	/** The reader's name and rank from an online worker's list, else ASR_MODELS' (which has no rank). */
	const asrInfo = (id: string) =>
		s.workerList.flatMap((w) => (w.status === 'offline' ? [] : (w.catalogue?.asr ?? []))).find((m) => m.id === id);
	const asrLabel = (id: string) => asrInfo(id)?.label ?? ASR_MODELS.find((m) => m.id === id)?.label ?? id;
	const asrRank = (id: string) => asrInfo(id)?.rank;
	const saveAsr = (v: string) =>
		save({ align: { asrModel: v as ProfileView['profile']['align']['asrModel'] } }, p.toast.model);
	const missing = (list: 'stems' | 'aligners' | 'asr', model: string) =>
		noneHave(s.workerList, list, model) ? p.noneHave : undefined;
	// A-09 §5 No workers (#5287): said once, as the sub, not under every line.
	const noWorkers = $derived(Object.values(view.usage).every((u) => u.of === 0));
</script>

{#snippet usage(path: string, warn?: string, inRow = false)}
	{#if warn}
		<small class="line warn" class:in={inRow} role="status">{warn}</small>
	{:else if usageDiffers(view.usage[path])}
		{@const [count, tail, changed] = usageParts(view.usage[path])}
		<small class="line" class:in={inRow}>{count}<span class="vh">{tail}</span>{changed}</small>
	{/if}
{/snippet}

<AdminPage
	title={p.title}
	sub={noWorkers ? p.noWorkers : p.sub}
	back={{ href: resolve('/admin/workers'), label: t.admin.worker.back }}
>
	<div class="cols">
		<div class="cards">
			<SettingsGroup title={j.card.fetch}>
				<!-- Its link and its count in its text (admin.js `.setr`), so the value centres on all three. -->
				<SettingsRow label={j.source.label} control={{ kind: 'info', value: j.source.value }}>
					{#snippet helperLine()}<a class="src" href={resolve('/admin/sources')}>{j.source.link}</a>{/snippet}
					{#snippet foot()}{@render usage('fetch.source', undefined, true)}{/snippet}
				</SettingsRow>
			</SettingsGroup>

			<SettingsGroup title={j.card.stems}>
				<QualitySlider
					label={j.quality.label}
					steps={[j.quality.faster, j.quality.balanced, j.quality.better]}
					models={STEM_STEPS.map((s) => stemLabel(s.model))}
					value={stepOf(prof.stems.model)}
					model={stemLabel(prof.stems.model)}
					nearest={nearestStep(
						STEM_STEPS.map((x) => x.model),
						prof.stems.model,
						stemRank
					)}
					disabledReason={off}
					onchange={(step) => pickStem(STEM_STEPS[step]!.model)}
				/>
				<!-- A default no online worker has: the amber plate, as A-08's model missing (#4868). -->
				<ModelPicker
					label={j.stemModel.label}
					missing={Boolean(missing('stems', prof.stems.model))}
					disabledReason={off}
					value={prof.stems.model}
					options={stems.map((o) => ({ value: o.model, label: o.label }))}
					onchange={pickStem}
				>
					{#snippet children(inRow)}{@render usage('stems.model', missing('stems', prof.stems.model), inRow)}{/snippet}
				</ModelPicker>
				<SettingsRow
					icon={Star}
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
				<ModelPicker
					label={j.aligner.label}
					missing={Boolean(missing('aligners', prof.align.aligner))}
					disabledReason={off}
					value={prof.align.aligner}
					options={choices('aligners', prof.align.aligner, [])}
					onchange={(v) => save({ align: { aligner: v } }, p.toast.model)}
				>
					{#snippet children(inRow)}
						{@render usage('align.aligner', missing('aligners', prof.align.aligner), inRow)}
					{/snippet}
				</ModelPicker>
				<QualitySlider
					label={j.asrQuality}
					steps={ASR_STEPS.map((_, i) => stepWord(i, ASR_STEPS.length, j.quality))}
					models={ASR_STEPS.map(asrLabel)}
					value={ASR_STEPS.indexOf(prof.align.asrModel)}
					model={asrLabel(prof.align.asrModel)}
					nearest={nearestStep(ASR_STEPS, prof.align.asrModel, asrRank)}
					disabledReason={off}
					onchange={(step) => saveAsr(ASR_STEPS[step]!)}
				/>
				<ModelPicker
					label={j.asr.label}
					missing={Boolean(missing('asr', prof.align.asrModel))}
					disabledReason={off}
					value={prof.align.asrModel}
					options={choices('asr', prof.align.asrModel, ASR_MODELS)}
					onchange={saveAsr}
				>
					{#snippet children(inRow)}
						{@render usage('align.asrModel', missing('asr', prof.align.asrModel), inRow)}
					{/snippet}
				</ModelPicker>
			</SettingsGroup>
		</div>

		<div class="cards">
			<SettingsGroup title={p.rooms.title} radiogroup={p.rooms.label}>
				<p class="lead"><b>{p.rooms.label}</b></p>
				{#each CEILINGS as c (c.label)}
					<SettingsRow
						label={c.label}
						disabledReason={off}
						control={{
							kind: 'radio',
							group: 'ceiling',
							checked: prof.maxQualityRank === c.rank,
							onchange: () => save({ maxQualityRank: c.rank })
						}}
					/>
				{/each}
			</SettingsGroup>

			<SettingsGroup title={p.route.title}>
				<SettingsRow
					icon={Bolt}
					label={p.route.gpu}
					disabledReason={off}
					control={{
						kind: 'toggle',
						checked: prof.preferGpuForStems,
						onchange: (v) => save({ preferGpuForStems: v })
					}}
				/>
				<SettingsRow
					label={p.route.cpu}
					disabledReason={off}
					control={{
						kind: 'stepper',
						value: Math.round(prof.cpuFallbackAfterSec / 60),
						min: 1,
						max: 10,
						format: p.route.min,
						decLabel: p.route.sooner,
						incLabel: p.route.later,
						onchange: (n) => save({ cpuFallbackAfterSec: n * 60 })
					}}
				/>
			</SettingsGroup>

			<div class="banner" role="note">
				<Info aria-hidden="true" />
				<div>
					<b>{p.banner.title}</b>
					<p><a href={resolve('/admin/[...rest]', { rest: 'rules' })}>{p.banner.link}</a></p>
				</div>
			</div>
		</div>
	</div>
</AdminPage>

<style>
	/* admin.css `.grid2` and `.sect`. */
	.cols {
		display: grid;
		gap: var(--enc-space-xl);
	}
	.cards {
		display: grid;
		gap: var(--enc-space-sm);
		align-content: start;
		min-width: 0;
	}
	@media (width >= 80em) {
		.cols {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		}
	}
	/* admin.css `.setr .chg`: the count reads in the info colour, as the row's last line (tucked up past the row's
	   bottom padding, to its text's 3xs gap). */
	.line {
		display: block;
		margin: calc(var(--enc-space-3xs) - var(--enc-space-xs)) 0 0;
		padding: 0 var(--enc-space-base) var(--enc-space-xs);
		color: var(--enc-color-status-info-fg);
		font-size: var(--enc-font-size-phone-small);
		line-height: var(--enc-font-line-height-body);
	}
	/* Inside a row's own text, under its helper. */
	.line.in {
		margin: 0;
		padding: 0;
	}
	.line.warn {
		color: var(--enc-color-status-warn-fg);
	}
	/* admin.css `.banner`, the info plate (Alert has no info variant). */
	.banner {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-sm) var(--enc-space-md);
		border-radius: var(--enc-radius-row);
		border: var(--enc-border-line) solid var(--enc-color-status-info-fg);
		background: var(--enc-color-status-info-plate);
	}
	.banner > :global(svg) {
		flex: none;
		inline-size: var(--enc-size-icon-sm);
		block-size: var(--enc-size-icon-sm);
		margin-top: var(--enc-space-3xs);
		color: var(--enc-color-status-info-fg);
	}
	.banner > div {
		flex: 1 1 calc(var(--enc-size-tile) * 1.3);
		display: grid;
		gap: var(--enc-space-3xs);
	}
	.banner p {
		max-width: var(--enc-size-measure);
		margin: 0;
	}
	/* admin.css `p a` and `small a`: the add accent, its tap height kept off the line's. Positioned, so its padding
	   paints (and takes taps) above the lines and rows next to it, which would otherwise cut it to ~35 px (CLAIM 1). */
	.banner a,
	.src {
		position: relative;
		display: inline-block;
		min-width: var(--enc-size-tap-min);
		padding-block: calc((var(--enc-size-tap-min) - 1lh) / 2);
		margin-block: calc((1lh - var(--enc-size-tap-min)) / 2);
		color: var(--enc-color-accent-add);
		text-underline-offset: 0.2em;
	}
	/* A row of its card (admin.css `.setr`). */
	.lead {
		display: grid;
		align-content: center;
		gap: var(--enc-space-3xs);
		min-height: var(--enc-size-row);
		margin: 0;
		padding: var(--enc-space-xs) var(--enc-space-base);
	}
</style>
