<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'AdminParts', title: 'Admin parts', surfaces: ['admin'] };
</script>

<script lang="ts">
	// 00-shell §6 (ENC-ADMA-004): the shared admin parts, each in every state a screen asks of it. Data follows
	// prototypes/app/shared/admin-data.js, as the admin fixtures do.
	import type { Worker } from '$lib/contract/state';
	import { t } from '$lib/copy/en-admin';
	import { Button } from '$lib/components/ui/button';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import EmptyCard from '$lib/components/enc/empty/EmptyCard.svelte';
	import AdminPage from './AdminPage.svelte';
	import StatusChip, { STATUS_KINDS } from './StatusChip.svelte';
	import DeviceBadge from './DeviceBadge.svelte';
	import ErrorLine from './ErrorLine.svelte';
	import NeedsYouRow from './NeedsYouRow.svelte';
	import WorkerRow from './WorkerRow.svelte';
	import FilterBar from './FilterBar.svelte';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import type { AdminStore } from '$lib/admin/store.svelte';
	import FilterChips from '$lib/components/enc/chips/FilterChips.svelte';
	import DetailsRow from '$lib/components/enc/disclosure/DetailsRow.svelte';
	import InfoPop from '$lib/components/enc/disclosure/InfoPop.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Disk from '$lib/components/enc/icons/Disk.svelte';
	import Key from '$lib/components/enc/icons/Key.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import AdminLinkRow from './AdminLinkRow.svelte';
	import CommandBlock from './CommandBlock.svelte';
	import ConnectionBanner from './ConnectionBanner.svelte';
	import HeadSwitch from './HeadSwitch.svelte';
	import LibraryViews from './LibraryViews.svelte';
	import ModelPicker from './ModelPicker.svelte';
	import QualitySlider from './QualitySlider.svelte';

	const NOW = Date.parse('2026-12-04T21:00:00Z');
	const iso = (minsAgo: number) => new Date(NOW - minsAgo * 60_000).toISOString();
	const all = { fetch: true, stems: true, align: true };
	const base = {
		machine: { host: 'Linux x86_64', platform: 'linux', cpus: 8, memGb: 16 },
		device: { kind: 'cpu' as const },
		lastSeen: iso(0),
		does: all,
		differs: 0,
		version: '0.1.0'
	};
	const WORKERS: { state: string; worker: Worker; differs: number; modelMissing: boolean }[] = [
		{
			state: 'working',
			differs: 2,
			modelMissing: false,
			worker: {
				...base,
				id: 'stage-gpu',
				name: 'Stage GPU',
				machine: { host: 'Linux x86_64', platform: 'linux', cpus: 16, memGb: 32 },
				device: { kind: 'gpu', gpu: 'NVIDIA RTX 3060', gpuMemGb: 12 },
				status: 'working',
				now: {
					jobId: 'j1',
					mediaId: 'm1',
					title: 'Valerie',
					signColour: 'pink',
					kind: 'stems',
					status: 'running',
					workerId: 'stage-gpu',
					stage: 'separating',
					pct: 42,
					since: iso(1),
					for: null
				}
			}
		},
		{
			state: 'idle',
			differs: 0,
			modelMissing: false,
			worker: { ...base, id: 'kitchen-laptop', name: 'Kitchen laptop', status: 'idle' }
		},
		{
			state: 'job-off',
			differs: 0,
			modelMissing: false,
			worker: { ...base, id: 'old-mini', name: 'Old mini', status: 'idle', does: { ...all, stems: false } }
		},
		{
			state: 'offline',
			differs: 0,
			modelMissing: false,
			worker: { ...base, id: 'attic-pc', name: 'Attic PC', status: 'offline', lastSeen: iso(135) }
		},
		{
			state: 'missing',
			differs: 1,
			modelMissing: true,
			worker: { ...base, id: 'study-mac', name: 'Study Mac', status: 'idle' }
		},
		{
			state: 'problem',
			differs: 0,
			modelMissing: false,
			worker: { ...base, id: 'den-box', name: 'Den box', status: 'problem', problem: 'out of disk' }
		}
	];
	const LONG =
		'RuntimeError: CUDA out of memory. Tried to allocate 1.20 GiB (GPU 0; 11.76 GiB total capacity; 9.81 GiB already allocated; 412.50 MiB free; 10.02 GiB reserved in total by PyTorch) while separating with htdemucs_ft at segment 7 of 12';
	// A-06's Needs you rows and A-15's "no worker" row, in their screens' copy (home.ts `needsRows`).
	const n = t.admin.home.needs;
	const NEEDS = [
		{ level: 'no', title: n.blocked.title(t.admin.queue.jobs.stems), line: n.blocked.line, fix: n.blocked.fix },
		{ level: 'warn', title: n.storage.title, line: n.storage.line('4.1', 2), fix: n.storage.fix },
		{ level: 'info', title: n.ask.title('Maya', 'Sound'), line: '', fix: n.ask.fix },
		{ level: 'ok', title: n.allGood.title, line: '', fix: null },
		{ level: 'off', title: t.admin.sources.noWorker, line: '', fix: null }
	] as const;
	const w = t.admin.workers;
	const j = t.admin.jobs;
	const off = t.admin.conn.disabled;
	const ok = () => Promise.resolve();
	// A-08's and A-09's stem models: the worker's catalogue, data rather than copy (as the server sends it).
	const STEMS = [
		{ value: 'htdemucs', label: 'Demucs v4' },
		{ value: 'htdemucs_ft', label: 'Demucs v4 fine-tuned' },
		{ value: 'mdx_extra', label: 'MDX extra' }
	];
	const steps = [j.quality.faster, j.quality.balanced, j.quality.better];
	const reset = { label: j.resetDefault, onreset: () => {} };
	// The admin store's connection banner, as the store would set it.
	const conn = (banner: 'offline' | 'back') => ({ banner, connection: 'reconnecting' }) as unknown as AdminStore;
	const masked = 'http://192.168.1.20:3000/admin#k=ADMIN-KEY-••••';
	const a = t.admin.account;
	const lib = t.admin.library;
	let show = $state('all');
	// A-23's step parts, as the server names and times them.
	const INSIDE = [
		{ job: 'stems', part: 'htdemucs_ft', took: '1:12' },
		{ job: 'align', part: 'whisper-base', took: '0:38' }
	] as const;
	const fl = t.admin.metrics.filter;
	const FILTER_BARS = [
		{ id: 'fb-none', count: fl.attempts(138), on: 0, open: false, more: true },
		{ id: 'fb-on', count: fl.attempts(74), on: 2, open: true, more: true },
		{ id: 'fb-alone', count: undefined, on: 0, open: false, more: false }
	];
</script>

<div class="demos">
	<section data-demo="page">
		<AdminPage
			title={w.title}
			sub={w.summary(3, 1, 1, 1, 0)}
			songsSwitch="library"
			back={{ href: '/admin', label: t.admin.shell.rows.home }}
		>
			{#snippet headExtra()}<Tag variant="warn" label={t.admin.shell.badge.toCheck(1)} />{/snippet}
			<span data-page-body></span>
		</AdminPage>
	</section>

	<section data-demo="status-chip" class="row">
		{#each STATUS_KINDS as kind (kind)}<StatusChip kind={kind} text={t.admin.parts.needsYou[kind]} />{/each}
		<StatusChip kind="info" text={t.admin.test.testing} spinner />
		<!-- A-07's test result: a passed step is the icon alone, its word read only. -->
		<span data-chip="icon-only"><StatusChip kind="ok" text={t.admin.worker.result.ready} iconOnly /></span>
	</section>

	<section data-demo="device" class="row">
		<DeviceBadge kind="gpu" />
		<DeviceBadge kind="cpu" />
	</section>

	<section data-demo="error-line" class="col">
		<ErrorLine id="err-short" text="worker-lost: no heartbeat for 60 s" />
		<ErrorLine id="err-long" text={LONG} />
	</section>

	<section data-demo="needs-you">
		<ul class="col">
			{#each NEEDS as n (n.level)}
				<NeedsYouRow level={n.level} title={n.title} line={n.line}>
					{#snippet actions()}{#if n.fix}<Button variant="secondary" size="mini">{n.fix}</Button>{/if}{/snippet}
				</NeedsYouRow>
			{/each}
		</ul>
	</section>

	<section data-demo="workers">
		<ul class="col">
			{#each WORKERS as w (w.state)}
				<WorkerRow worker={w.worker} differs={w.differs} modelMissing={w.modelMissing} href="#workers" now={NOW} />
			{/each}
			<WorkerRow worker={WORKERS[0]!.worker} differs={2} modelMissing={false} href="#workers" now={NOW} compact />
		</ul>
	</section>

	<!-- FilterBar: nothing on (folded on the phone), two on and opened, and a primary filter alone. -->
	<section data-demo="filter-bar" class="col">
		{#each FILTER_BARS as f (f.id)}
			<FilterBar
				id={f.id}
				title={fl.title}
				count={f.count}
				moreLabel={fl.more(f.on)}
				moreOpen={f.open}
				primary={primary}
				more={f.more ? more : undefined}
			/>
		{/each}
		{#snippet primary()}
			<label class="field"><span>{fl.range}</span><NativeSelect><option>{fl.d7}</option></NativeSelect></label>
		{/snippet}
		{#snippet more()}
			<label class="field"><span>{fl.worker}</span><NativeSelect><option>{fl.allWorkers}</option></NativeSelect></label>
			<label class="field"><span>{fl.model}</span><NativeSelect><option>{fl.allModels}</option></NativeSelect></label>
		{/snippet}
	</section>

	<section data-demo="empty">
		<EmptyCard title={t.admin.banned.empty} />
	</section>

	<!-- A-07's empty card and A-05's steps: the command with its Copy, and a sample with none. -->
	<section data-demo="command" class="col">
		<CommandBlock id="cmd-worker" text={w.empty.cmd} />
		<CommandBlock id="cmd-sample" text={t.admin.keyHelp.s1.sample} copy={false} />
	</section>

	<!-- The admin pages' connection banner: lost, then back. -->
	<section data-demo="conn" class="col">
		<ConnectionBanner store={conn('offline')} />
		<ConnectionBanner store={conn('back')} />
	</section>

	<!-- A-04's admin link: masked with Show and Copy; a fixed key has none; offline, it says why. -->
	<section data-demo="link-row">
		<SettingsGroup title={t.admin.access.key.title}>
			<AdminLinkRow masked={masked} fixed={false} fetchLink={async () => masked.replace('••••', '7Q2C')} />
			<AdminLinkRow masked={masked} fixed fetchLink={async () => null} />
			<AdminLinkRow masked={masked} fixed={false} fetchLink={async () => null} disabledReason={off} />
		</SettingsGroup>
	</section>

	<!-- A-08's job card header switch: on, off, asking before the last online worker stops, and offline. -->
	<section data-demo="head-switch" class="col">
		<HeadSwitch label={j.let.fetch} checked onchange={ok} />
		<HeadSwitch label={j.let.align} checked={false} onchange={ok} />
		<HeadSwitch
			label={j.let.stems}
			checked
			onchange={ok}
			confirmOff={{
				title: t.admin.worker.lastOff.title,
				body: t.admin.worker.lastOff.body('Stage GPU', t.admin.queue.jobs.stems),
				confirmLabel: t.admin.worker.lastOff.yes,
				danger: true
			}}
		/>
		<HeadSwitch label={j.let.stems} checked disabledReason={off} onchange={ok} />
	</section>

	<!-- A-08 and A-09's stem settings: the slider on a step, on no step (Custom), and offline; the picker plain, with
	     the worker missing its model, with a Slow on CPU badge and Reset, and offline. -->
	<section data-demo="quality">
		<SettingsGroup title={j.card.stems}>
			<QualitySlider
				label={j.quality.label}
				steps={steps}
				models={STEMS.map((m) => m.label)}
				value={1}
				model={STEMS[1]!.label}
				onchange={ok}
			/>
			<QualitySlider
				label={j.quality.label}
				steps={steps}
				models={STEMS.map((m) => m.label)}
				value={-1}
				model="htdemucs_6s"
				onchange={ok}
			/>
			<QualitySlider
				label={j.quality.label}
				steps={steps}
				models={STEMS.map((m) => m.label)}
				value={0}
				model={STEMS[0]!.label}
				disabledReason={off}
				onchange={ok}
			/>
		</SettingsGroup>
	</section>
	<section data-demo="model-picker">
		<SettingsGroup title={j.card.stems}>
			<ModelPicker label={j.stemModel.label} value="htdemucs" options={STEMS} onchange={ok} />
			<ModelPicker
				label={j.stemModel.label}
				helper={j.missing}
				missing
				value="mdx_extra"
				options={STEMS.map((o) => (o.value === 'mdx_extra' ? { ...o, hint: j.notOnWorker, disabled: true } : o))}
				onchange={ok}
			/>
			<ModelPicker
				label={j.stemModel.label}
				badge={j.slowCpu}
				badgeVariant="warn"
				value="htdemucs_ft"
				options={STEMS}
				reset={reset}
				onchange={ok}
			/>
			<ModelPicker label={j.stemModel.label} value="htdemucs" options={STEMS} disabledReason={off} onchange={ok} />
		</SettingsGroup>
	</section>

	<!-- A-11's chips (#5112): the view chips with an icon each (LibraryViews), and the four Show chips with no count. -->
	<section data-demo="chips" class="col">
		<LibraryViews value="songs" />
		<LibraryViews value="reports" />
		<FilterChips
			label={lib.filterLabel}
			value={show}
			options={(['all', 'problem', 'making', 'kept'] as const).map((v) => ({ value: v, label: lib.filter[v] }))}
			onchange={(v) => (show = v)}
		/>
	</section>

	<!-- The admin-only SettingsRow forms (#5111): A-15's only option, A-04's action row, A-13's and A-18's plain danger
	     rows, A-08's select with Reset and an option the worker lacks, and A-18's admin power, which asks first with
	     its bullets and footnote (C9). -->
	<section data-demo="settings-row">
		<SettingsGroup title={t.admin.sources.audio.title} radiogroup={t.admin.sources.audio.title}>
			<SettingsRow
				label={t.admin.sources.audio.yt}
				control={{ kind: 'radio', checked: true, group: 'audio', only: true, onchange: ok }}
			/>
		</SettingsGroup>
		<SettingsGroup title={a.signIn.title}>
			<SettingsRow label={t.admin.access.browser.signOut} icon={Back} control={{ kind: 'action', onselect: ok }} />
			<SettingsRow
				icon={Disk}
				label={t.admin.storage.clear.row('4.3')}
				helper={t.admin.storage.clear.help}
				control={{
					kind: 'destructive',
					plain: true,
					confirm: {
						title: t.admin.storage.clear.confirmTitle('4.3'),
						body: t.admin.storage.clear.confirmBody(12),
						confirmLabel: t.admin.storage.clear.yes,
						danger: true,
						onconfirm: ok
					}
				}}
			/>
			<SettingsRow
				icon={Key}
				label={a.signIn.reset}
				control={{
					kind: 'destructive',
					plain: true,
					confirm: {
						title: a.resetConfirm.title('Ruth'),
						body: a.resetConfirm.body,
						confirmLabel: a.resetConfirm.yes,
						danger: true,
						onconfirm: ok
					}
				}}
			/>
		</SettingsGroup>
		<SettingsGroup title={j.card.stems}>
			<SettingsRow
				label={j.stemModel.label}
				control={{
					kind: 'select',
					value: 'htdemucs_ft',
					title: j.stemModel.label,
					options: STEMS.map((o) => (o.value === 'mdx_extra' ? { ...o, hint: j.notOnWorker, disabled: true } : o)),
					reset,
					onchange: ok
				}}
			/>
		</SettingsGroup>
		<div data-row="power">
			<SettingsGroup title={a.power.group}>
				<SettingsRow
					icon={Lock}
					label={a.power.row}
					control={{
						kind: 'toggle',
						checked: false,
						onchange: ok,
						confirmOn: {
							title: a.power.title('Ruth'),
							body: a.power.body('Ruth'),
							bullets: [...a.power.grants],
							footnote: a.power.signsOut,
							confirmLabel: a.power.yes('Ruth')
						}
					}}
				/>
			</SettingsGroup>
		</div>
	</section>

	<!-- The admin's disclosure forms (#5119): A-23's Inside each step, closed and open, and the desktop's hover InfoPop
	     on A-16's picking rule. -->
	<section data-demo="disclosure" class="col">
		<p class="pop"><InfoPop label={t.admin.rules.picking.label} text={t.admin.rules.picking.help} hover /></p>
		{#each INSIDE as p, i (p.part)}
			<DetailsRow label={i ? t.admin.metrics.time.inside : t.admin.log.inside} open={i > 0}>
				<p><b>{j.name[p.job]}</b> <code>{p.part}</code> {p.took}</p>
			</DetailsRow>
		{/each}
	</section>
</div>

<style>
	.demos {
		display: grid;
		gap: var(--enc-space-2xl);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-xs);
	}
	.col {
		display: grid;
		gap: var(--enc-space-sm);
		margin: 0;
		padding: 0;
	}
	.pop {
		margin: 0;
	}
	.field {
		display: grid;
		gap: var(--enc-space-3xs);
		min-width: 0;
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-semibold);
	}
</style>
